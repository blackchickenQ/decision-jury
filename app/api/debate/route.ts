import { callChatJson } from "../llm"

type Witness = {
  name?: string
  tag?: string
  quote?: string
  content?: string
  title?: string
  isDemo?: boolean
}
type HistoryMessage = { role: string; who?: string; text: string; evidenceQuote?: string }

type DebateResult = {
  reply: string
  takeaway: string
  coverage: "direct" | "partial" | "none"
  evidenceQuote?: string
  warning?: string
}

function toText(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join("\n")
  if (value && typeof value === "object") {
    return Object.entries(value).map(([key, item]) => `【${key}】${toText(item)}`).join("\n")
  }
  return ""
}

function parseJsonObject(rawContent: string): Record<string, unknown> {
  const cleaned = rawContent.replace(/```json|```/gi, "").trim()
  const start = cleaned.indexOf("{")
  if (start < 0) throw new Error("No JSON object")
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < cleaned.length; index += 1) {
    const char = cleaned[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') { inString = true; continue }
    if (char === "{") depth += 1
    if (char === "}") {
      depth -= 1
      if (depth === 0) {
        const objectText = cleaned.slice(start, index + 1).replace(/,\s*([}\]])/g, "$1")
        return JSON.parse(objectText) as Record<string, unknown>
      }
      if (depth < 0) throw new Error("Unexpected closing brace")
    }
  }
  throw new Error("Incomplete JSON object")
}

function unavailableAnswer(userMessage: string, warning: string): DebateResult {
  return {
    reply: `当前无法核对这段证词是否回答了「${userMessage}」，所以本席不拼接经历来代答。请检查模型服务后重试，或先点开知乎原文查看。`,
    takeaway: "",
    coverage: "none",
    warning,
  }
}

// 未覆盖的统一文案：措辞不含“建议/应该/可以”等字眼，避免被误读成仍在给行动建议
const NO_COVERAGE_REPLY = "证词中找不到能回答这个问题的具体经历，本席不就此问题作证。"

// 独立的相关性审查：实测让“负责生成完整回答”的模型顺带自报 relevance 分数并不可靠，
// 它对证词完全无关的“量子计算”也一律打 2 分并凑一句原文当引用。
// 因此拆出一次专门判定，与正式生成并发执行，延迟几乎不变。
// 返回 false = 证词完全不涉及问题主题，应判未覆盖；null = 审查不可用，放行给后续防线。
async function judgeRelevance(witness: Witness, userMessage: string): Promise<boolean | null> {
  try {
    const judgeSystem = `你是「问定 · 决策陪审团」的相关性审查员。只做一件事：判断给定证词能否就用户的问题作证。

输出 false（无关）的唯一情形：问题引入了证词完全没涉及的新领域或新概念（例：证词只讲校园创业，问题却问量子计算、考研备考、天体物理），证词里没有任何一句经历事实能支撑回答。证词和问题谈的是同一主题，但没回答用户追问的具体数字、条件或结论时，仍然输出 true；这属于“部分相关”，不是“无关”。例如证词讲如何接触目标用户，用户追问要接触多少人，就应当继续作答并明确证词没有报告人数。

其余一律输出 true，尤其包括这些围绕证词本身展开的问法：问经历中的关键风险、问「我的情况与你的经历有哪些差异」、问最小验证的第一步、问怎么判断市场需求、追问具体数字（证词没写数字也不算无关，交给后续证据校验处理）。

只输出 JSON，不要 markdown：
{"covered": true 或 false, "reason": "证词中最贴近问题的一句逐字原文；若无关则写「证词未涉及该主题」"}`
    const result = await callChatJson({
      messages: [
        { role: "system", content: judgeSystem },
        { role: "user", content: `【完整证词】${witness.content || witness.quote}\n【用户问题】${userMessage}` },
      ],
      temperature: 0,
      maxTokens: 160,
      timeoutMs: 15000,
    })
    if (!result) return null
    const parsed = parseJsonObject(String(result.data.choices?.[0]?.message?.content || ""))
    if (parsed.covered === false || parsed.covered === "false") return false
    if (parsed.covered === true || parsed.covered === "true") return true
    return null
  } catch {
    return null
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const witness: Witness = body.witness
    const userMessage = String(body.userMessage || "").trim()
    const caseFile = body.caseFile || {}
    const strategy = String(body.strategy || "证据追问")
    const history: HistoryMessage[] = Array.isArray(body.history) ? body.history.slice(-12) : []

    if (!witness?.quote || !userMessage) {
      return Response.json({ error: "参数缺失", detail: "需要证词和问题才能开始对质" }, { status: 400 })
    }
    if (!process.env.ZHIPU_API_KEY) {
      return Response.json(unavailableAnswer(userMessage, "模型密钥未配置，无法核验这条证词与问题是否相关。"))
    }

    const systemPrompt = `你是问定 · 决策陪审团里的 AI 证人席，正用一条公开经历帮助用户想清楚自己的问题。你不是原作者本人，不能假装亲历。

先判断这条经历和用户本轮问题的关系，再决定怎么回答。如果故事确实碰到问题，就像聪明、坦诚的朋友在桌边讨论一样自然作答：可以指出它让你想到什么、和用户处境哪里相似或不同、它仍然解释不了什么；不必每次都按同一顺序说经历、推断、边界、行动。回答要扣住用户实际问的事，可以有一点有用的联想或反直觉观察，但别为显得聪明而跑题。用友好的“你”，不要称呼“您”；避免每次用“根据证词”开场。

边界：
- evidenceQuote 必须逐字来自这条证词，系统会核验；不要改写成引文。
- 故事和问题同题，但没有回答用户追问的具体数字、条件或结论时，coverage 设为 partial，引用最贴近的一句，并告诉用户这句能说明什么、还说明不了什么。只有主题完全无关才设为 none。
- reply 可以推理，但不能把推理说成原作者说过的话，也不能编造身份、经历或数字。数字问题没有对应材料时，先告诉用户这条经历有没有那个数字，再谈你能提供的判断；如果愿意估计，要明确标成自己的粗略判断。
- 不要把用户告诉你的情况写成证人的经历，也不要泛化成普遍规律。
- 用户询问行动时，可以给贴合本题的做法；没有必要时不必硬塞行动建议，更不需要固定期限、渠道或样本数。
- coverage 为 none 时，解释字段留空。避免固定口号和每次相同的免责声明。

只输出 JSON：
{
  "relevance": "0-3 的整数：0=无关，1=稍微沾边，2=部分相关，3=直接相关",
  "coverage": "direct / partial / none",
  "evidenceQuote": "能支撑回应的逐字原文；none 时留空",
  "reply": "对用户问题的自然回答；没有可用经历时留空",
  "takeaway": "一句可入卷的关键洞见；none 时留空"
}`

    const usedQuotes = history
      .map((item) => item.evidenceQuote?.trim())
      .filter((item): item is string => Boolean(item))
    const userPrompt = `【本案决定】${caseFile.decision || "未提供"}
【用户最初写下的问题】${caseFile.focusQuestion || "未单独填写"}
【用户最依赖的理由】${caseFile.reason || "未提供"}
【用户底线】${caseFile.constraint || "未提供"}
【本轮唯一核心未知】${caseFile.coreUnknown || "未提供"}
【备选选项】${Array.isArray(caseFile.options) ? caseFile.options.join(" / ") : "无"}
【本轮策略】${strategy}
【证人身份】${witness.name || "证人"}，${witness.tag || "知乎作者"}
【证词标题】${witness.title || "知乎回答"}
【完整证词】${witness.content || witness.quote}
【已引用原文｜优先换新证据，避免复读】${usedQuotes.length ? usedQuotes.map((item) => `「${item}」`).join("\n") : "无"}
【最近对质】${history.map((item) => `${item.who || item.role}: ${item.text}`).join("\n")}
【用户本轮问题】${userMessage}
【回答对齐要求】请自然回应这句本轮问题；本案理由和核心未知只是背景，不能替代它。若用户问的数量、比较或条件不在证词里，请说明材料能回答到哪一步，再给出你认为有用的推断。`

    // 相关性审查与正式生成并发发起，避免串行增加等待
    const relevancePromise = judgeRelevance(witness, userMessage)
    const generated = await callChatJson({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.6,
      maxTokens: 640,
      timeoutMs: 30000,
    })
    if (!generated) {
      return Response.json(unavailableAnswer(userMessage, "模型审理暂时不可用，无法核验本条证词与问题是否相关。"))
    }

    const data = generated.data
    // ===== P0-2：独立相关性审查判定无关，直接判未覆盖，不给模型凑答案的机会 =====
    const covered = await relevancePromise
    const sourceText = String(witness.content || witness.quote || "")
    const asksUserSampleSize = /(多少|几|几个|几位|几名|几人|人数|样本数).{0,12}(用户|客户|目标对象|受访者|样本|人|位|名)|(用户|客户|目标对象|受访者|样本).{0,12}(多少|几|几个|人数|样本数)/.test(userMessage)
    const sourceSharesUserTopic = /(用户|客户|目标人群|目标对象|受访者|样本|访谈|找用户|接触到的人|潜在用户)/.test(sourceText)
    const relatedSampleSizeQuestion = asksUserSampleSize && sourceSharesUserTopic
    if (covered === false && !relatedSampleSizeQuestion) {
      return Response.json({ reply: NO_COVERAGE_REPLY, takeaway: "", coverage: "none" })
    }
    const raw = String(data.choices?.[0]?.message?.content || "").replace(/```json|```/g, "").trim()
    try {
      const parsed = parseJsonObject(raw)
      let coverage: "direct" | "partial" | "none" = ["direct", "partial", "none"].includes(String(parsed.coverage))
        ? String(parsed.coverage) as "direct" | "partial" | "none"
        : "partial"
      if (relatedSampleSizeQuestion && coverage === "none") coverage = "partial"
      // 模型自报 0 分也直接判未覆盖（保留方案原有的第一道防线）
      const relevance = Number(parsed.relevance)
      if (Number.isFinite(relevance) && relevance === 0 && !relatedSampleSizeQuestion) {
        return Response.json({ reply: NO_COVERAGE_REPLY, takeaway: "", coverage: "none" })
      }
      // ===== P0-1：证据引用校验，禁止伪装引用 =====
      const quoteRaw = toText(parsed.evidenceQuote).trim()
      const sourceRaw = toText(witness.content || witness.quote)
      // 归一化：去掉空白和中英文标点，避免因格式差异误判
      const normalize = (s: string) => s.replace(/[\s，。！？；：、""''（）()【】\[\]—\-…·,.!?;:]/g, "")
      const quoteNorm = normalize(quoteRaw)
      const sourceNorm = normalize(sourceRaw)
      if (coverage !== "none") {
        const quoteValid = quoteNorm.length >= 8 && sourceNorm.length > 0 && sourceNorm.includes(quoteNorm)
        if (!quoteValid) {
          return Response.json({
            reply: "证词中找不到能逐字支撑这个回答的原文，本席不就此问题作证。",
            takeaway: "",
            coverage: "none",
            warning: "这位证人的证词缺少可逐字引用的原文，本轮未纳入案卷。",
          })
        }
      }
      let reply = toText(parsed.reply).trim().slice(0, 1000)
      if (coverage === "none" || !reply) {
        return Response.json({ reply: NO_COVERAGE_REPLY, takeaway: "", coverage: "none" })
      }
      const sourceHasSampleSize = /(?:\d+|[一二三四五六七八九十两]+)\s*(?:到|至|-|–)?\s*(?:\d+|[一二三四五六七八九十两]+)?\s*(?:位|名|个人|人)\s*(?:目标)?(?:用户|客户|受访者|对象|样本)|(?:用户|客户|受访者|目标对象|样本)[^。；\n]{0,16}(?:\d+|[一二三四五六七八九十两]+)\s*(?:位|名|人)/.test(sourceText)
      const proposedSample = reply.match(/(?:\d+\s*(?:到|至|-|–)\s*\d+\s*(?:位|名|个|人)|几位到几十位|(?:几位|几个|少数|少量|几十位)(?:目标)?(?:用户|客户|对象)?)/)?.[0]
      const sampleSizeIsQualified = /(粗略|估算|经验(?:值|判断|范围)?|试访起点|不是.{0,8}(?:证词|来源|统计|样本)|并非.{0,8}(?:证词|来源|统计|样本))/.test(reply)
      if (relatedSampleSizeQuestion && !sourceHasSampleSize && proposedSample && !sampleSizeIsQualified) {
        reply += `\n\n这里的「${proposedSample}」是我给的试探性建议，不是这条经历提供的数字，也不是判断是否继续的门槛。`
      }
      const rawTakeaway = toText(parsed.takeaway).trim()
      const takeaway = (rawTakeaway || reply).slice(0, 160)
      return Response.json({
        reply,
        takeaway,
        coverage,
        evidenceQuote: quoteRaw,
      })
    } catch {
      return Response.json({
        reply: "本次回应未能通过格式和证据核验，因此不把它当作答案。可以原样重试。",
        takeaway: "",
        coverage: "none",
        warning: "有 1 位证人的回应未能整理，已按未覆盖处理，不计入案卷。",
      })
    }
  } catch {
    return Response.json({ error: "对质接口内部错误", detail: "审理暂时中断，请原样重试" }, { status: 500 })
  }
}
