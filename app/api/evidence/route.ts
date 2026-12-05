// 当事人证物：读取当前知乎 OAuth 用户授权的近期公开收藏，
// 判断其中与本案相关的内容对当事人立场的支持/反对倾向，
// 输出确认偏误检测结果。OAuth Token 只保存在服务端内存，
// 不会返回浏览器，也不会静默降级成开发者账号的数据。
import {
  fetchAuthorizedZhihuCollections,
  getAuthorizedZhihuToken,
  getZhihuOAuthSession,
  setZhihuOAuthError,
  ZhihuOAuthFlowError,
} from "../../lib/zhihu-oauth"
import { callChatJson, extractJsonObject } from "../llm"

type CaseFile = { mode?: string; decision?: string; reason?: string; constraint?: string }
type CollectionItem = {
  title: string
  url: string
  excerpt: string
}

// 收藏接口的字段命名没有正式文档保证，做多字段名兜底
function normalizeItems(raw: unknown): CollectionItem[] {
  if (!Array.isArray(raw)) return []
  return raw.map((entry) => {
    const item = (entry || {}) as Record<string, unknown>
    const title = String(item.Title || item.title || item.QuestionTitle || item.question_title || "").trim()
    const url = String(item.Url || item.url || item.ContentUrl || item.content_url || item.Link || "").trim()
    const excerpt = String(
      item.Summary || item.summary || item.Excerpt || item.excerpt || item.ContentText || item.content_text
        || item.Content || item.content || item.AnswerText || "",
    ).replace(/\s+/g, " ").trim()
    return { title, url, excerpt }
  }).filter((item) => item.title || item.excerpt)
}

export async function POST(req: Request) {
  let caseFile: CaseFile = {}
  try {
    const body = await req.json()
    caseFile = body.caseFile || {}
  } catch {
    return Response.json({ error: "请求格式不正确" }, { status: 400 })
  }
  const decision = String(caseFile.decision || "").trim()
  if (!decision) return Response.json({ error: "缺少本案决定，无法提交证物" }, { status: 400 })

  const session = await getZhihuOAuthSession()
  const oauthToken = getAuthorizedZhihuToken(session)
  if (!session || !oauthToken) {
    return Response.json({
      error: session?.error?.message || "请先连接知乎账号，才能读取你自己的收藏证物。",
      oauthRequired: true,
      authorizationUrl: "/api/zhihu/oauth/start",
    }, { status: 401 })
  }

  let items: CollectionItem[] = []
  try {
    items = normalizeItems(await fetchAuthorizedZhihuCollections(oauthToken))
  } catch (error) {
    if (error instanceof ZhihuOAuthFlowError) {
      if (error.code === "AUTHORIZATION_REQUIRED" || error.code === "TOKEN_EXPIRED") {
        session.token = null
        session.expiresAt = null
        setZhihuOAuthError(session, error.code, error.message)
      }
      return Response.json({
        error: error.message,
        oauthRequired: error.status === 401,
        authorizationUrl: error.status === 401 ? "/api/zhihu/oauth/start" : undefined,
      }, { status: error.status })
    }
    return Response.json({ error: "读取收藏证物时发生未知错误，请稍后再试" }, { status: 502 })
  }

  if (!items.length) {
    return Response.json({
      items: [],
      biasSummary: "你授权的知乎账号当前没有可读取的近期公开收藏。先在知乎收藏几篇与这个决定相关的回答，再来提交证物。",
      relevantCount: 0,
      sourceNote: "已读取当前授权知乎用户的近期公开收藏。",
    })
  }

  // 先做一轮本地关键词粗筛，控制送入模型的长度
  const keywords = [decision, caseFile.reason || ""]
    .join(" ")
    .replace(/[，。！？；：、""''（）\s]/g, " ")
    .split(" ")
    .filter((word) => word.length >= 2)
    .slice(0, 12)
  const lowerKeywords = new Set(keywords.map((word) => word.toLowerCase()))
  const prescreened = items.map((item, index) => {
    const haystack = `${item.title} ${item.excerpt}`.toLowerCase()
    let hits = 0
    lowerKeywords.forEach((keyword) => {
      if (haystack.includes(keyword)) hits += 1
    })
    return { index, item, hits }
  })
  const candidates = prescreened
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 12)
    .map(({ index, item }) => ({
      index,
      title: item.title.slice(0, 80),
      excerpt: item.excerpt.slice(0, 200),
    }))

  const stanceMap = new Map<number, { stance: "支持" | "反对" | "中立"; reason: string }>()
  if (candidates.length) {
    const system = [
      "你是法庭的证物审查员。当事人提交了自己收藏的知乎内容作为证物。",
      "对每一条，判断：1) relevant：与当事人的决定是否相关（bool）；2) stance：若相关，该内容整体上支持还是反对当事人想做的这个决定（支持/反对/中立）；3) reason：不超过 30 字的判断依据。",
      "只依据给出的标题和摘要判断，不臆测原文内容。输出 JSON：{\"results\":[{\"index\":0,\"relevant\":true,\"stance\":\"支持\",\"reason\":\"\"}]}",
    ].join("\n")
    const user = [
      `【当事人的决定】${decision}`,
      caseFile.reason ? `【当事人最依赖的理由】${caseFile.reason}` : "",
      "【当事人提交的收藏证物】",
      ...candidates.map((candidate) => `#${candidate.index}《${candidate.title}》${candidate.excerpt}`),
    ].filter(Boolean).join("\n")
    const result = await callChatJson({ messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ], temperature: 0, maxTokens: 900, timeoutMs: 30000 })
    const raw = result ? String(result.data?.choices?.[0]?.message?.content || "") : ""
    const parsed = extractJsonObject(raw)
    const results = Array.isArray(parsed?.results) ? parsed?.results : null
    const candidateIndices = new Set(candidates.map(({ index }) => index))
    const reviewed = new Set<number>()
    if (results) {
      for (const entry of results) {
        if (!entry || typeof entry !== "object") continue
        const record = entry as Record<string, unknown>
        const { index, relevant, stance, reason } = record
        if (typeof index !== "number" || !candidateIndices.has(index) || reviewed.has(index)) continue
        if (relevant === false) {
          reviewed.add(index)
        } else if (relevant === true && (stance === "反对" || stance === "支持" || stance === "中立")) {
          reviewed.add(index)
          stanceMap.set(index, { stance, reason: String(reason || "").slice(0, 40) })
        }
      }
    }
    if (reviewed.size !== candidates.length) {
      return Response.json({ error: "已读取近期收藏，但 AI 暂未完成相关性审查，请稍后重试。" }, { status: 502 })
    }
  }

  const relevant = candidates
    .map((candidate) => ({ ...candidate, judged: stanceMap.get(candidate.index) }))
    .filter((candidate) => candidate.judged)
  const support = relevant.filter((candidate) => candidate.judged!.stance === "支持").length
  const oppose = relevant.filter((candidate) => candidate.judged!.stance === "反对").length
  const neutral = relevant.length - support - oppose

  let biasSummary = ""
  if (!relevant.length) {
    biasSummary = `已核对 ${candidates.length} 条近期收藏，没有找到与「${decision.slice(0, 30)}」直接相关的内容。当事人收藏的信息未能进入本案证据。`
  } else if (support >= 1 && oppose === 0 && relevant.length >= 3) {
    biasSummary = `已核对 ${relevant.length} 条相关收藏：支持当事人立场的 ${support} 条，反对的 ${oppose} 条，中性 ${neutral} 条。⚠ 这是一个确认偏误信号：当事人收藏的内容几乎全部站在自己原本倾向的一边，反方观点可能从未被认真考虑过。`
  } else if (oppose >= 1 && support === 0 && relevant.length >= 3) {
    biasSummary = `已核对 ${relevant.length} 条相关收藏：反对 ${oppose} 条，支持 ${support} 条，中性 ${neutral} 条。当事人收藏以风险与反例为主，庭审时应同样警惕「只收集恐惧」的反向偏差。`
  } else {
    biasSummary = `已核对 ${relevant.length} 条相关收藏：支持 ${support} 条，反对 ${oppose} 条，中性 ${neutral} 条。收藏的信息结构基本平衡，已作为当事人证物入卷。`
  }

  return Response.json({
    items: relevant.map((candidate) => ({
      title: candidate.title,
      url: items[candidate.index]?.url || "",
      stance: candidate.judged!.stance,
      reason: candidate.judged!.reason,
    })),
    biasSummary,
    relevantCount: relevant.length,
    sourceNote: "已读取当前授权知乎用户的近期公开收藏；令牌仅保存在本站后端内存。",
  })
}
