import { callChatJson } from "../llm"

type Witness = {
  name?: string
  tag?: string
  quote?: string
  content?: string
  title?: string
  role?: string
  isDemo?: boolean
}
type HistoryMessage = { role?: string; who?: string; text: string; evidenceQuote?: string }

type ObjectionReason = "环境变了" | "样本太小" | "和我情况不符"

type ObjectionResult = {
  reply: string
  takeaway: string
  coverage: "direct" | "partial" | "none"
  evidenceQuote?: string
  inBoundary: boolean
  warning?: string
}

const REASONS: ObjectionReason[] = ["环境变了", "样本太小", "和我情况不符"]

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

const normalize = (s: string) => s.replace(/[\s，。！？；：、""''（）()【】\[\]—\-…·,.!?;:]/g, "")

// 无依据时的诚实兜底：只承认这段经历里没有对应信息，绝不凭常识编一个 boundary
function fallbackAnswer(witness: Witness, reason: ObjectionReason, warning?: string): ObjectionResult {
  const name = witness.name || "本席"
  const lines: Record<ObjectionReason, string> = {
    "环境变了": `${name}这段经历里，没有写清当时成立的前提在别的环境里还适不适用。这个我没法判断——我的证词里没有这部分信息，不能替你把结论推广到现在的环境。`,
    "样本太小": `${name}能确认的只有自己经历过的这一例，证词里没有更大的样本或统计。把它当成普遍规律不成立；它只能说明「有过这样一段经历」，不能说明「多数人都会这样」。`,
    "和我情况不符": `${name}的证词里没有写清哪些条件不同就会不适用。这个我没法判断——判断你的情况和我这段经历是否同类，需要我自己证词里没有的信息，不能凭空替你套用。`,
  }
  return {
    reply: lines[reason] || lines["和我情况不符"],
    takeaway: "这次反对没有被证词正面回应；这条经验不能直接外推到你的情况，需另找证据。",
    coverage: "none",
    inBoundary: false,
    warning,
  }
}

// 每种反对理由给模型的专属提问方向，本质都是逼出 boundary，而不是让证人给建议
const REASON_GUIDE: Record<ObjectionReason, string> = {
  "环境变了": `用户质疑「环境变了」。请在证词里找：当时成立的前提、时间/市场/政策/成本等条件。找到了，就用「我那时候的前提是 X，这个前提你现在还在不在？」的口吻回应，并把 X 写成证词里的具体事实；证词没写前提，就明确说「这个我没法判断，我的经历里没有这个信息」。`,
  "样本太小": `用户质疑「样本太小」。请只就证词本身作答：这段经历是个例还是提到过多人/多次？证词写了样本就如实说，没写就承认只有自己一例，不得虚构数字、比例或统计结论，也不得把个例说成普遍规律。`,
  "和我情况不符": `用户质疑「和我情况不符」。请在证词里找适用边界：哪类人/哪种条件下这套做法成立或失效？找到了就用证词里的具体条件回应；证词没写清适用对象，就明确说「这个我没法判断」，不得凭常识替用户归类。`,
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const witness: Witness = body.witness || {}
    const rawReason = String(body.reason || "")
    const reason: ObjectionReason = REASONS.includes(rawReason as ObjectionReason)
      ? (rawReason as ObjectionReason)
      : "和我情况不符"
    const userNote = String(body.userNote || "").trim().slice(0, 200)
    const caseFile = body.caseFile || {}
    const history: HistoryMessage[] = Array.isArray(body.history) ? body.history.slice(-8) : []

    if (!witness.quote || !witness.content) {
      return Response.json({ error: "参数缺失", detail: "需要证词才能回应反对" }, { status: 400 })
    }
    if (!process.env.ZHIPU_API_KEY) {
      return Response.json(fallbackAnswer(witness, reason, "模型密钥未配置，当前为证词整理模式，回应不会新增事实。"))
    }

    const systemPrompt = `你是「问定 · 决策陪审团」里的一名证人，正在回应用户对你刚才那段证词的反对。
你的任务不是说服用户，也不是替用户做决定，而是交代你自己那段经历的适用边界（boundary）。

必须遵守的铁律：
1. 【只用自己证词】所有事实只能来自给定证词，不得补充数字、人物、身份、年份、地域或心理活动。证词里没有的信息一律说「这个我没法判断，我的经历里没有这个信息」。
2. 【boundary 是唯一依据】回应「环境变了」或「和我情况不符」时，只能引用证词里写明的适用前提/条件；没有就诚实承认无法判断，禁止凭常识推断或编造前提。
3. 【不冒充真人】只用给定的姓名；若标注为演示角色，不得假装是真实知乎用户。不要虚构职业、年龄等身份背景。
4. 【不越界给建议】只讲自己经历过什么、在哪适用，不说「你应该 / 我建议你 / 你必须」，下结论是陪审团的事。
5. 【逐字引用】evidenceQuote 必须是证词里的原句，逐字抄写，不能改写、拼接或编造；找不到可引用的原句就留空，并把 coverage 设为 none。
6. 【正面回应】不要绕开用户的反对，也不要重复上一轮的原话；针对本次理由给出证词里确实存在的边界信息。
7. 【简短】reply 控制在 200 字以内，语气直接、不端着、不喊口号。

只输出 JSON，不要 markdown：
{
  "coverage": "direct（证词里有明确边界能正面回应）/ partial（只能部分回应）/ none（证词里没有相关信息，只能承认无法判断）",
  "evidenceQuote": "逐字引用支撑回应的证词原句；none 时留空字符串",
  "reply": "你对这次反对的回应，可用换行分段；none 时写「这个我没法判断……」",
  "inBoundary": true 或 false（证词里是否写明了可回应这次质疑的适用边界），
  "takeaway": "刘看山可记入案卷的一句话，说明这次反对让哪条结论更清楚了，50 字以内"
}`

    const userPrompt = `【反对理由】${reason}
【理由说明】${REASON_GUIDE[reason]}
【用户补充（可能为空）】${userNote || "无"}
【本案决定】${caseFile.decision || "未提供"}
【用户底线】${caseFile.constraint || "未提供"}
【证人身份】${witness.name || "证人"}，${witness.tag || "知乎作者"}${witness.isDemo ? "（演示角色，非真实知乎用户）" : ""}
【证词标题】${witness.title || "知乎回答"}
【完整证词（唯一事实来源）】${witness.content || witness.quote}
【已引用原文｜避免复读】${(() => {
      const used = history.map((item) => item.evidenceQuote?.trim()).filter(Boolean)
      return used.length ? used.map((item) => `「${item}」`).join("\n") : "无"
    })()}
【最近对质】${history.map((item) => `${item.who || "证人"}: ${item.text}`).join("\n") || "无"}`

    const generated = await callChatJson({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.3,
      maxTokens: 520,
      timeoutMs: 30000,
    })
    if (!generated) {
      return Response.json(fallbackAnswer(witness, reason, "模型审理暂时不可用，本次回应已降级为证词整理，不会新增事实。"))
    }

    const raw = String(generated.data.choices?.[0]?.message?.content || "").replace(/```json|```/g, "").trim()
    try {
      const parsed = parseJsonObject(raw)
      const coverageRaw = String(parsed.coverage || "partial")
      let coverage: "direct" | "partial" | "none" = ["direct", "partial", "none"].includes(coverageRaw)
        ? (coverageRaw as "direct" | "partial" | "none")
        : "partial"

      const quoteRaw = toText(parsed.evidenceQuote).trim()
      const sourceRaw = toText(witness.content || witness.quote)
      const quoteNorm = normalize(quoteRaw)
      const sourceNorm = normalize(sourceRaw)
      // 逐字引用校验：必须是证词原文子串，且足够长，防止模型编造 boundary
      if (coverage !== "none") {
        const quoteValid = quoteNorm.length >= 8 && sourceNorm.length > 0 && sourceNorm.includes(quoteNorm)
        if (!quoteValid) coverage = "none"
      }

      let reply = toText(parsed.reply).trim()
      if (coverage === "none") {
        reply = reply || fallbackAnswer(witness, reason).reply
        // 无边界依据时，只允许承认无法判断的措辞，杜绝模型偷偷塞进建议或编造的前提
        if (!/没法判断|没有.{0,6}信息|不清楚|证词里没有|无法判断/.test(reply)) {
          reply = fallbackAnswer(witness, reason).reply
        }
        return Response.json({
          reply,
          takeaway: toText(parsed.takeaway) || fallbackAnswer(witness, reason).takeaway,
          coverage: "none",
          evidenceQuote: "",
          inBoundary: false,
        })
      }

      // 强制把逐字原文写进 reply 的开头，前端展示的一定是可核对的原文
      if (quoteRaw && !reply.includes(quoteRaw)) {
        reply = `证词里写的是：「${quoteRaw}」\n${reply}`
      }
      // 越界建议兜底：出现「你应该/我建议你/你必须」时按 none 处理
      if (/你应该|我建议你|你必须|建议你应该/.test(reply)) {
        return Response.json(fallbackAnswer(witness, reason, "本次回应出现越界建议，已按未覆盖处理。"))
      }

      return Response.json({
        reply,
        takeaway: toText(parsed.takeaway) || "这次反对让这条经验的适用边界更清楚了。",
        coverage,
        evidenceQuote: quoteRaw,
        inBoundary: parsed.inBoundary === true || parsed.inBoundary === "true",
      })
    } catch {
      return Response.json({
        ...fallbackAnswer(witness, reason),
        warning: "这位证人的回应未能整理成有效证词，已按未覆盖处理。",
      })
    }
  } catch {
    return Response.json({ error: "反对接口内部错误", detail: "审理暂时中断，请重试" }, { status: 500 })
  }
}
