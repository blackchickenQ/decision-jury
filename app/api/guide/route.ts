import { callChatJson } from "../llm"

type CaseFile = {
  decision?: string
  reason?: string
  constraint?: string
  coreUnknown?: string
}

type WitnessInput = {
  name?: string
  tag?: string
  quote?: string
}

type HistoryMessage = {
  who?: string
  text?: string
}

type Testimony = {
  name?: string
  role?: string
  reply?: string
  coverage?: string
  takeaway?: string
}

type Synthesis = {
  stance: "支持" | "反对" | "先验证"
  answer: string
  basis: string[]
  uncertainty: string
  followup: string
}

function fallbackSynthesis(question: string, caseFile: CaseFile): Synthesis {
  return {
    stance: "先验证",
    answer: `针对「${question}」，更稳妥的倾向是先把不可逆决定推后，用小规模现实反馈验证「${caseFile.coreUnknown || caseFile.reason || "当前核心判断"}」。`,
    basis: [],
    uncertainty: "这个判断缺少直接对应的知乎证词，可能遗漏你的行业、资源和时间窗口差异。",
    followup: "7 天内，通过 1 个渠道联系 5 位目标对象，完成 1 次真实询问，并记录实际选择或付费信号。",
  }
}

function toText(value: unknown): string {
  if (typeof value === "string") return value.trim()
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join("；")
  if (value && typeof value === "object") return Object.values(value).map(toText).filter(Boolean).join("；")
  return ""
}

export async function POST(req: Request) {
  let caseFile: CaseFile = {}
  try {
    const body = await req.json()
    caseFile = body.caseFile || {}
    const question = String(body.question || "").trim()
    const witnesses: WitnessInput[] = Array.isArray(body.witnesses) ? body.witnesses : []
    const testimonies: Testimony[] = Array.isArray(body.testimonies) ? body.testimonies : []
    const history: HistoryMessage[] = Array.isArray(body.history) ? body.history.slice(-8) : []
    if (!question) return Response.json({ error: "缺少问题" }, { status: 400 })

    const fallback = fallbackSynthesis(question, caseFile)
    if (!process.env.ZHIPU_API_KEY) {
      return Response.json({ synthesis: fallback, warning: "模型暂不可用，当前展示有限推理模板。" })
    }

    const systemPrompt = `你是「决策陪审团」的合议席，由刘看山代为宣读。证人或证词已经作答，你负责综合它们，直接回答用户的问题。

必须遵守：
1. 你的回答不是知乎作者的经历，不得伪造证词、原作者经历、引用或具体案例数字。
2. 优先综合已有证词中的共识、分歧和适用边界；证词没有覆盖时，可以给有限决策推理，但必须承认证据缺口。
3. 必须给出明确倾向：支持、反对或先验证。禁止“这取决于你”“请自行判断”“请继续追问”这类空话。
4. 回答要短。answer 100 字以内，basis 最多 3 条且每条 30 字以内，uncertainty 50 字以内，followup 70 字以内。
5. followup 必须包含“7 天内、1 个渠道、3–10 位对象、记录 1 项实际行为或付费信号”，并且失败了也可撤回。
6. 不冒充真人，不提供医疗、法律、金融等专业结论。

只输出 JSON：
{
  "stance": "支持 / 反对 / 先验证",
  "answer": "直接回答用户问题，必须有明确倾向",
  "basis": ["用了哪位证人的哪条经历，简述即可"],
  "uncertainty": "这个回答最可能错在哪里，一句话",
  "followup": "一个 7 天内可执行的具体下一步"
}`

    const generated = await callChatJson({
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `【决定】${caseFile.decision || "未提供"}
【最相信的判断】${caseFile.reason || "未提供"}
【底线】${caseFile.constraint || "未提供"}
【当前核心未知】${caseFile.coreUnknown || "未提供"}
【现有证人摘要】${witnesses.map((witness) => `${witness.name || witness.tag || "证人"}：${witness.quote || ""}`).join("\n")}
【本轮证人或证词回答】${testimonies.map((item) => `${item.name || "证人"}（${item.role || "证词"}，${item.coverage || "none"}）：${item.reply || "未覆盖"}`).join("\n")}
【此前对质】${history.map((item) => `${item.who || "记录"}：${item.text || ""}`).join("\n")}
【用户问题】${question}`,
        },
      ],
      temperature: 0.25,
      maxTokens: 520,
      timeoutMs: 25000,
    })
    if (!generated) return Response.json({ synthesis: fallback })

    const raw = String(generated.data.choices?.[0]?.message?.content || "").replace(/```json|```/g, "").trim()
    const start = raw.indexOf("{")
    const end = raw.lastIndexOf("}")
    if (start < 0 || end <= start) return Response.json({ synthesis: fallback })
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
    const parsedBasis = Array.isArray(parsed.basis)
      ? parsed.basis.map(toText).filter(Boolean).slice(0, 3)
      : []
    const parsedSynthesis: Synthesis = {
      stance: ["支持", "反对", "先验证"].includes(String(parsed.stance))
        ? parsed.stance as Synthesis["stance"]
        : fallback.stance,
      answer: toText(parsed.answer).slice(0, 200) || fallback.answer,
      basis: parsedBasis,
      uncertainty: toText(parsed.uncertainty).slice(0, 120) || fallback.uncertainty,
      followup: toText(parsed.followup).slice(0, 160) || fallback.followup,
    }
    const actionable = /\d+\s*天/.test(parsedSynthesis.followup) &&
      /\d+\s*(位|名|个|人|次)/.test(parsedSynthesis.followup)
    const synthesis = actionable ? parsedSynthesis : { ...parsedSynthesis, followup: fallback.followup }
    return Response.json({ synthesis })
  } catch {
    const body = fallbackSynthesis("这个问题", caseFile)
    return Response.json({ synthesis: body, warning: "综合研判暂时不可用，请稍后重试。" })
  }
}
