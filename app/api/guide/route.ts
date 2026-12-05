import { callChatJson } from "../llm"

type CaseFile = {
  decision?: string
  focusQuestion?: string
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
  answer: string
}

function fallbackSynthesis(question: string, caseFile: CaseFile, testimonies: Testimony[] = []): Synthesis {
  const related = testimonies.filter((item) => item.coverage !== "none" && item.reply?.trim())
  const examples = related.slice(0, 2).map((item) => `${item.name || "一位证人"}提到「${item.reply!.slice(0, 45)}」`)
  const evidenceContext = examples.length ? `我看到${examples.join("；")}。` : "当前证词没有直接谈到这件事。"
  return {
    answer: `${evidenceContext}但它们还没有直接回答「${question}」。我不想把相邻经验说成结论；以目前材料，只能先把这个答案留作未知。`,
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

    const fallback = fallbackSynthesis(question, caseFile, testimonies)
    if (!process.env.ZHIPU_API_KEY) {
      return Response.json({ synthesis: fallback, warning: "AI 合议暂不可用；这次没有生成答案，请检查模型配置后重试。" })
    }

    const systemPrompt = `你是问定 · 决策陪审团的 AI 合议席，像一位会独立思考、表达鲜活的产品搭档，和用户一起把眼前这个决定想透。不是证人的代言人，也不是把案卷改写成报告的秘书。

先在心里想清两件事：用户这一问到底要知道什么；现有证词支持你走到哪一步。然后用自然中文直接回应。可以有鲜明判断、指出隐藏前提、提出新角度、适度联想或给实用估算，不需要每次都用同一种结论。把“证词里写的”和“你据此推出来的”说清楚，但别把回答拆成固定栏目。

窄问题就答窄问题。用户问人数，先谈人数，不要绕去讲一整套用户研究；问 A 和 B，就对照 A 和 B；问个人情况，就结合他的条件。不要复述决定和证词摘要，不要为了显得周全扩写成通用清单或编号计划。可以挑战用户问题里的前提，但要说出具体理由；行动建议不是每轮必需。

不要虚构知乎作者的经历、原文、身份或数字。证词没有数据时，可以给你自己的合理估计，但明确说这是估算或起点，不是来源事实；没有负责任估算时就坦白不确定。市场热度、流量、下载量和口头兴趣不能单独证明真实付费。避免“作为 AI”、空泛免责声明和重复套话。

回答长度随问题变化：简单问题几句即可，值得推演的问题可以展开。只输出 JSON：{"answer":"自然、完整地回答用户，不使用固定栏目标题"}`

    const generated = await callChatJson({
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `【决定】${caseFile.decision || "未提供"}
【最相信的判断】${caseFile.reason || "未提供"}
【底线】${caseFile.constraint || "未提供"}
【用户最初写下的问题】${caseFile.focusQuestion || "未单独填写；以本轮问题为准"}
【当前核心未知】${caseFile.coreUnknown || "未提供"}
【现有证人摘要】${witnesses.map((witness) => `${witness.name || witness.tag || "证人"}：${witness.quote || ""}`).join("\n")}
【本轮证人或证词回答】${testimonies.map((item) => `${item.name || "证人"}（${item.role || "证词"}，${item.coverage || "none"}）：${item.reply || "未覆盖"}`).join("\n")}
【此前对质】${history.map((item) => `${item.who || "记录"}：${item.text || ""}`).join("\n")}
【用户问题】${question}`,
        },
      ],
      temperature: 0.8,
      maxTokens: 480,
      timeoutMs: 25000,
    })
    if (!generated) return Response.json({ synthesis: fallback, warning: "合议模型没有返回结果；本次如实标记为未能回答。" })

    const raw = String(generated.data.choices?.[0]?.message?.content || "").replace(/```json|```/g, "").trim()
    const start = raw.indexOf("{")
    const end = raw.lastIndexOf("}")
    if (start < 0 || end <= start) return Response.json({ synthesis: fallback, warning: "合议模型返回格式异常；本次如实标记为未能回答。" })
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
    const parsedSynthesis: Synthesis = {
      answer: toText(parsed.answer).slice(0, 1000) || fallback.answer,
    }
    const asksUserSampleSize = /(多少|几|几个|几位|几名|几人).{0,12}(用户|客户|目标对象|受访者|样本|人|位|名)|(用户|客户|目标对象|受访者|样本).{0,12}(多少|几|几个|人数|样本数)/.test(question)
    const relevantEvidence = testimonies
      .filter((item) => item.coverage !== "none")
      .map((item) => item.reply || "")
      .join("\n")
    const evidenceHasSampleSize = /(?:\d+|[一二三四五六七八九十两]+)\s*(?:到|至|-|–)?\s*(?:\d+|[一二三四五六七八九十两]+)?\s*(?:位|名|个人|人)\s*(?:目标)?(?:用户|客户|受访者|对象|样本)|(?:用户|客户|受访者|目标对象|样本)[^。；\n]{0,16}(?:\d+|[一二三四五六七八九十两]+)\s*(?:位|名|人)/.test(relevantEvidence)
    if (asksUserSampleSize && !evidenceHasSampleSize) {
      const proposedSample = parsedSynthesis.answer.match(/(?:\d+\s*(?:到|至|-|–)?\s*\d*\s*(?:位|名|个|人)\s*(?:目标)?(?:用户|客户|对象)?|(?:目标)?(?:用户|客户|对象)[^，。；\n]{0,8}\d+\s*(?:位|名|个|人))/)?.[0]
      const alreadyQualified = /(粗略|估算|经验(?:值|判断|范围)?|试访起点|不是.{0,8}(?:证词|统计|样本)|并非.{0,8}(?:证词|统计|样本))/.test(parsedSynthesis.answer)
      if (proposedSample && !alreadyQualified) {
        parsedSynthesis.answer = `${parsedSynthesis.answer}\n\n其中的「${proposedSample}」是我给的粗略试访建议，不是证词提供的数字，也不是判断是否继续的统计门槛。`
      } else if (!proposedSample && !/证词.{0,12}(没有|未|不足).{0,12}(人数|样本数|数字|阈值)/.test(parsedSynthesis.answer)) {
        parsedSynthesis.answer = `${parsedSynthesis.answer}\n\n这几条证词没有提供人数依据，我不想把一个没有出处的数字说成判断门槛。`
      }
    }
    const paymentQuestion = /(付费|付钱|支付|购买|定价|营收|收入|变现|商业化)/.test(`${question} ${caseFile.focusQuestion || ""} ${caseFile.coreUnknown || ""}`)
    const observedPayment = /(?:\d+\s*(?:位|个)?[^。；\n]{0,16}(?:实际付费|付款|购买|订阅|成交|订单)|(?:实际付费|付款|购买|订阅|成交|订单)[^。；\n]{0,16}\d+\s*(?:位|个|单|笔|元|美元)|付费用户|订阅收入|营收|月收入|真实订单|定金|预付款)/i.test(
      relevantEvidence,
    )
    const synthesis = parsedSynthesis
    if (paymentQuestion && !observedPayment) {
      const caveat = "顺带说明：这几条证词没有直接的购买、付款或订单记录，所以关于付费的部分只能算推断，不能当成已验证的意愿。"
      if (!/没有.*(?:购买|付款|订单|交易)|(?:购买|付款|订单|交易).*(?:没有|缺少|不足)/.test(synthesis.answer)) {
        synthesis.answer = `${synthesis.answer}\n\n${caveat}`
      }
    }
    return Response.json({ synthesis })
  } catch {
    const body = fallbackSynthesis(String(caseFile.focusQuestion || "当前问题"), caseFile)
    return Response.json({ synthesis: body, warning: "综合研判暂时不可用，请稍后重试。" })
  }
}
