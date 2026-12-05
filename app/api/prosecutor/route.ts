// 反方检察官：由知乎直答（zhida）驱动的第六席。
// 作用是在合议前，基于知乎全网内容给出针对当事人立场的最强反方意见，
// 并附一个 7 天内可执行的检验动作。它不冒充证人，不引用不存在的数据。
const ZHIHU_CHAT_URL = "https://developer.zhihu.com/v1/chat/completions"
const ZHIHU_MODEL = "zhida-fast-1p5"

type CaseFile = {
  mode?: string
  decision?: string
  reason?: string
  constraint?: string
  options?: string[]
  coreUnknown?: string
}
type Insight = { text?: string; witness?: string; round?: number }

function buildPrompt(caseFile: CaseFile, insights: Insight[]) {
  const modeNames: Record<string, string> = { single: "单案对质", compare: "二选一", premortem: "事前验尸" }
  const noteLines = insights
    .slice(-10)
    .map((insight, index) => `${index + 1}. ${insight.witness || "证人"}：${insight.text || ""}`)
    .join("\n")
  return [
    "你是「问定 · 决策陪审团」庭审中的反方检察官，由知乎直答支持。当事人正在纠结一个决定，法庭已经听取了若干真实经历证词。",
    "你的职责只有一个：站在当事人的对立面，给出目前最强的一条反方意见，帮助法庭对冲确认偏误。",
    "要求：",
    "1. 反方意见必须直接针对当事人最依赖的理由，说清楚「这个理由在什么情况下不成立」，不超过 160 字。",
    "2. 给出一个 7 天内、低成本、可观察的检验动作，用来验证反方意见，不超过 80 字。",
    "3. 不编造数据、不虚构案例、不引用具体数字来源；不确定的地方直接写「这一点需要当事人自行核实」。",
    "4. 语气克制、像检察官陈述，不喊口号，不说教。",
    "输出格式（严格遵守，两段，每段以指定前缀开头）：",
    "反方意见：……",
    "检验动作：……",
    "",
    `【审理模式】${modeNames[caseFile.mode || "single"] || "单案对质"}`,
    `【当事人的决定】${caseFile.decision || "未提供"}`,
    `【当事人最依赖的理由】${caseFile.reason || "未提供"}`,
    `【当事人设定的底线】${caseFile.constraint || "未提供"}`,
    caseFile.options?.length === 2 ? `【二选一选项】A：${caseFile.options[0]}；B：${caseFile.options[1]}` : "",
    caseFile.coreUnknown ? `【本案唯一核心未知】${caseFile.coreUnknown}` : "",
    noteLines ? `【已入卷的证人笔记】\n${noteLines}` : "【已入卷的证人笔记】暂无",
  ].filter(Boolean).join("\n")
}

function parseReply(content: string) {
  const text = String(content || "").trim()
  const counterMatch = text.match(/反方意见[:：]([\s\S]*?)(?=检验动作[:：]|$)/)
  const probeMatch = text.match(/检验动作[:：]([\s\S]*)$/)
  const counter = (counterMatch?.[1] || "").trim()
  const probe = (probeMatch?.[1] || "").trim()
  // 模型没按格式输出时整段当反方意见，不丢内容
  return { counter: counter || text, probe: probe || "" }
}

export async function POST(req: Request) {
  let caseFile: CaseFile = {}
  let insights: Insight[] = []
  try {
    const body = await req.json()
    caseFile = body.caseFile || {}
    insights = Array.isArray(body.insights) ? body.insights : []
  } catch {
    return Response.json({ error: "请求格式不正确" }, { status: 400 })
  }
  if (!caseFile.decision) return Response.json({ error: "缺少本案决定，无法传唤反方检察官" }, { status: 400 })

  const secret = process.env.ZHIHU_ACCESS_SECRET
  if (!secret) {
    return Response.json({ error: "未配置知乎直答密钥，反方检察官本次无法出庭" }, { status: 503 })
  }

  try {
    const response = await fetch(ZHIHU_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
        "X-Request-Timestamp": Math.floor(Date.now() / 1000).toString(),
      },
      body: JSON.stringify({
        model: ZHIHU_MODEL,
        messages: [{ role: "user", content: buildPrompt(caseFile, insights) }],
        stream: false,
        temperature: 0.4,
        max_tokens: 700,
      }),
      signal: AbortSignal.timeout(40000),
    })
    if (!response.ok) {
      return Response.json({ error: "知乎直答暂时不可用，反方检察官本次无法出庭" }, { status: 502 })
    }
    const data = await response.json()
    const content = data?.choices?.[0]?.message?.content
    if (!content) {
      return Response.json({ error: "知乎直答没有返回内容，反方检察官本次无法出庭" }, { status: 502 })
    }
    const { counter, probe } = parseReply(content)
    if (!counter) {
      return Response.json({ error: "反方检察官的意见未能生成，请稍后再试" }, { status: 502 })
    }
    return Response.json({ counter, probe, source: "zhihu-direct" })
  } catch {
    return Response.json({ error: "传唤反方检察官的网络请求失败，请稍后再试" }, { status: 502 })
  }
}
