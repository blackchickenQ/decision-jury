const ZHIHU_SEARCH_URL = "https://developer.zhihu.com/api/v1/content/zhihu_search"
const ROLES = ["经历核对", "风险核对", "行动核对", "边界核对", "反例核对"]

type ZhihuItem = {
  Title?: string
  ContentText?: string
  Url?: string
  AuthorName?: string
  AuthorBadgeText?: string
}
type CaseFile = {
  decision?: string
  focusQuestion?: string
  reason?: string
  constraint?: string
}

function buildDemoWitnesses(caseFile: CaseFile) {
  const decision = caseFile.decision || "这个决定"
  const focusQuestion = caseFile.focusQuestion || ""
  const reason = caseFile.reason || "目前只有主观判断"
  const constraint = caseFile.constraint || "时间、金钱和机会成本"
  return [
    {
      name: "演示证人 A",
      tag: "事实核对员",
      role: "经历核对",
      quote: `你把「${reason}」当作成立理由。质询时要先分清：它是已经发生的事实，还是尚未验证的判断？`,
      content: `本案决定是「${decision}」。${focusQuestion ? `用户最想知道「${focusQuestion}」。` : ""}当前最依赖的理由是「${reason}」。请优先围绕用户关心的问题识别可观察的事实、主观推测和仍缺少的证据。`,
      sourceUrl: "",
      title: "机制演示",
      isDemo: true,
    },
    {
      name: "演示证人 B",
      tag: "边界核对员",
      role: "风险核对",
      quote: `你设置的底线是「${constraint}」。真正要审的不是风险存不存在，而是哪种信号出现时必须停止。`,
      content: `本案决定是「${decision}」，限制条件是「${constraint}」。${focusQuestion ? `用户最想知道「${focusQuestion}」。` : ""}请围绕用户关心的问题、不可逆代价、早期风险信号和结论不适用的情况回答。`,
      sourceUrl: "",
      title: "机制演示",
      isDemo: true,
    },
    {
      name: "演示证人 C",
      tag: "实验核对员",
      role: "行动核对",
      quote: `如果暂时无法证明「${decision}」一定正确，就先设计一个低成本、能推翻它的实验，而不是继续搜集支持意见。`,
      content: `本案决定是「${decision}」。${focusQuestion ? `用户最想知道「${focusQuestion}」。` : ""}请优先设计能回答用户关心问题的短周期、低成本、可观察验证动作，并说明通过和停止的阈值。`,
      sourceUrl: "",
      title: "机制演示",
      isDemo: true,
    },
    {
      name: "演示证人 D",
      tag: "边界核对员",
      role: "边界核对",
      quote: `「${reason}」可能只在特定人群、时间或预算下成立。先写下它不成立的边界。`,
      content: `本案决定是「${decision}」。${focusQuestion ? `用户最想知道「${focusQuestion}」。` : ""}请说明这条核心理由在哪些人群、资源和时间条件下可能失效。`,
      sourceUrl: "",
      title: "机制演示 · 边界",
      isDemo: true,
    },
    {
      name: "演示证人 E",
      tag: "反例核对员",
      role: "反例核对",
      quote: `如果现有判断是「${reason}」，先主动寻找一个相反案例，看看它会怎样推翻当前结论。`,
      content: `本案决定是「${decision}」。${focusQuestion ? `用户最想知道「${focusQuestion}」。` : ""}请给出一个与当前理由相反的事实方向，并说明它何时会改变决策。`,
      sourceUrl: "",
      title: "机制演示 · 反例",
      isDemo: true,
    },
  ]
}

function formatWitnesses(items: ZhihuItem[], excludedUrls = new Set<string>(), excludedAuthors = new Set<string>()) {
  const seen = new Set<string>()
  const seenAuthors = new Set<string>()
  return items.filter((item) => {
    const key = item.Url || item.Title || ""
    if (!key || seen.has(key)) return false
    // P0-1：真实证人必须有可核对的原文链接和足够长度的正文，
    // 只有标题或一句话的条目不能入席，避免「身份与事实不符」的空壳证人
    if (!item.Url) return false
    if ((item.ContentText || "").trim().length < 60) return false
    // 同一作者的不同回答不能占多个证人席，否则「多位经历过的人」
    // 会退化成同一人的多篇摘要。没有作者信息时用原文 URL 作为唯一键。
    const authorKey = (item.AuthorName || item.AuthorBadgeText || "")
      .replace(/\s+/g, "")
      .toLowerCase()
    if (item.Url && excludedUrls.has(item.Url)) return false
    if (authorKey && excludedAuthors.has(authorKey)) return false
    const uniqueKey = authorKey ? `author:${authorKey}` : `source:${key}`
    if (seenAuthors.has(uniqueKey)) return false
    seen.add(key)
    seenAuthors.add(uniqueKey)
    return true
  }).slice(0, 5).map((item, index) => {
    const content = (item.ContentText || "").replace(/\s+/g, " ").trim().slice(0, 5000)
    const title = (item.Title || "").trim()
    const raw = content || title
    const authorName = (item.AuthorName || item.AuthorBadgeText || `知乎经历者 ${index + 1}`).trim()
    return {
      name: authorName,
      tag: authorName,
      role: ROLES[index],
      quote: raw.length > 180 ? `${raw.slice(0, 180)}……` : raw,
      content: raw,
      sourceUrl: item.Url,
      title,
      isDemo: false,
    }
  })
}

function withDemoFill(witnesses: ReturnType<typeof formatWitnesses>, caseFile: CaseFile, warning: string) {
  const demo = buildDemoWitnesses(caseFile)
  const filled = [...witnesses]
  while (filled.length < 5) {
    const next = demo[filled.length]
    filled.push({ ...next, name: `演示证人 ${String.fromCharCode(65 + filled.length)}` })
  }
  return { witnesses: filled, warning }
}

export async function POST(req: Request) {
  let caseFile: CaseFile = {}
  let allowDemoFill = true
  let excludedUrls = new Set<string>()
  let excludedAuthors = new Set<string>()
  try {
    const body = await req.json()
    caseFile = body.caseFile || { decision: body.query }
    const query = String(body.query || caseFile.decision || "").trim()
    allowDemoFill = body.allowDemoFill !== false
    excludedUrls = new Set<string>(
      Array.isArray(body.excludeUrls) ? body.excludeUrls.filter((item: unknown): item is string => typeof item === "string") : [],
    )
    excludedAuthors = new Set<string>(
      Array.isArray(body.excludeAuthors)
        ? body.excludeAuthors
            .filter((item: unknown): item is string => typeof item === "string")
            .map((item: string) => item.replace(/\s+/g, "").toLowerCase())
        : [],
    )
    const fill = (witnesses: ReturnType<typeof formatWitnesses>, warning: string) =>
      allowDemoFill ? withDemoFill(witnesses, caseFile, warning) : { witnesses, warning }
    if (!query) return Response.json({ error: "请输入要审理的决定" }, { status: 400 })

    const secret = process.env.ZHIHU_ACCESS_SECRET
    if (!secret) {
      return Response.json(fill([], "当前未配置知乎检索密钥，五位均为明确标注的演示角色，不会冒充知乎真实回答。"))
    }

    const url = new URL(ZHIHU_SEARCH_URL)
    url.searchParams.set("Query", query.slice(0, 100))
    // 多取几条原始结果，给「不同作者」去重留出空间。
    url.searchParams.set("Count", "20")
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secret}`,
        "X-Request-Timestamp": Math.floor(Date.now() / 1000).toString(),
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) {
      return Response.json(fill([], "知乎检索暂时不可用，本次切换为明确标注的机制演示，不会把演示内容当作真实证词。"))
    }

    const data = await response.json()
    const code = data.Code ?? data.code
    if (code !== undefined && code !== 0) {
      return Response.json(fill([], `知乎检索返回状态 ${code}，本次以演示角色完成流程。`))
    }
    const items: ZhihuItem[] = data.Data?.Items ?? data.data?.items ?? []
    const witnesses = formatWitnesses(items, excludedUrls, excludedAuthors)
    if (witnesses.length < 5) {
      return Response.json(fill(witnesses, `仅找到 ${witnesses.length} 条可用真实证词，空缺席位已用明确标注的演示角色补齐。`))
    }
    return Response.json({ witnesses, warning: "" })
  } catch {
    return Response.json(
      allowDemoFill
        ? withDemoFill([], caseFile, "检索网络异常，本次以演示角色完成流程；演示内容不代表真实用户经历。")
        : { witnesses: [], warning: "检索网络异常，本次未替换证人；可以稍后重试。" },
    )
  }
}
