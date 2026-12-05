// 结案报告：复盘闭环的最后一环。
// 当事人带着 14 天前裁决书的预测回来，报告实际结果（三选一 + 自由陈述），
// 刘看山以结案官身份对照预测与实际，给出维持/加码/翻案/延长观察的结论。
import { callChatJson, extractJsonObject } from "../llm"

type CaseFile = {
  mode?: string
  decision?: string
  reason?: string
  constraint?: string
  options?: string[]
}
type VerdictSnapshot = {
  verdict?: string
  coreUnknown?: string
  action?: string
  successMetric?: string
  stopCondition?: string
  ifPass?: string
  ifMixed?: string
  ifFail?: string
}
type ClosingReport = {
  closing: string
  verdictCheck: string
  nextMove: string
  lesson: string
  branch: "pass" | "mixed" | "fail"
  createdAt: string
}

const BRANCH_LABELS: Record<"pass" | "mixed" | "fail", string> = {
  pass: "达到通过线",
  mixed: "结果在中间",
  fail: "跌破停止线或未开始",
}

function buildFallback(caseFile: CaseFile, snapshot: VerdictSnapshot, branch: "pass" | "mixed" | "fail", note: string): ClosingReport {
  const predicted = branch === "pass" ? snapshot.ifPass : branch === "mixed" ? snapshot.ifMixed : snapshot.ifFail
  const closingMap: Record<"pass" | "mixed" | "fail", string> = {
    pass: "维持原判 · 小步加码",
    mixed: "延长观察 · 再来一轮",
    fail: "翻案 · 停止或转向",
  }
  return {
    closing: closingMap[branch],
    verdictCheck: `当时约定：${BRANCH_LABELS[branch]}。你报告的实际结果是「${BRANCH_LABELS[branch]}」${note ? `（${note.slice(0, 80)}）` : ""}。${predicted ? `裁决书对应预案：${predicted}` : ""}`,
    nextMove: branch === "pass"
      ? `按原裁决继续：${snapshot.action || "原实验动作"}，把投入提高一档，同时盯紧停止线「${snapshot.stopCondition || "未约定"}」。`
      : branch === "mixed"
        ? "不扩大投入，把上一轮实验改小一号再跑 7 天：只验证最不确定的一个变量，其余全部冻结。"
        : `停止当前方向。${snapshot.stopCondition ? `停止线「${snapshot.stopCondition}」相关信号已经出现。` : ""}重新回到立案页，用这一次的实际证据重新描述这个决定。`,
    lesson: branch === "fail"
      ? "这次亏损买到的信息：原判断最脆弱的一环已经被实测证伪，这比任何建议都值钱。"
      : branch === "mixed"
        ? "中间结果的含义：证据还不够下结论，但方向没有死。慢不等于错。"
        : "验证通过不等于永远正确，只等于「值得投入下一档」。继续盯停止线。",
    branch,
    createdAt: new Date().toISOString(),
  }
}

export async function POST(req: Request) {
  let caseFile: CaseFile = {}
  let snapshot: VerdictSnapshot = {}
  let branch: "pass" | "mixed" | "fail" = "mixed"
  let note = ""
  let insights: { text?: string; witness?: string }[] = []
  try {
    const body = await req.json()
    caseFile = body.caseFile || {}
    snapshot = body.verdict || {}
    note = String(body.note || "").trim().slice(0, 500)
    insights = Array.isArray(body.insights) ? body.insights : []
    if (body.branch === "pass" || body.branch === "mixed" || body.branch === "fail") branch = body.branch
  } catch {
    return Response.json({ error: "请求格式不正确" }, { status: 400 })
  }
  if (!caseFile.decision) return Response.json({ error: "缺少本案决定，无法结案" }, { status: 400 })

  const fallback = buildFallback(caseFile, snapshot, branch, note)
  const apiKey = process.env.ZHIPU_API_KEY
  if (!apiKey) {
    return Response.json({ ...fallback, warning: "模型密钥未配置，当前展示结构化结案模板。" })
  }

  const system = [
    "你是「问定 · 决策陪审团」的结案官刘看山。当事人在约 14 天前拿到一份行动裁决书，现在带着实际结果回来复盘。",
    "你的职责：对照「当时的预测」和「实际发生的结果」，诚实判断这次裁决被验证、被证伪还是证据不足，并给出下一步唯一动作。",
    "规则：",
    "1. 只依据给出的裁决书内容和当事人的自述判断，不引入外部假设；当事人的自述若与预测矛盾，直接指出矛盾，不和稀泥。",
    "2. nextMove 必须是一个 7 天内可完成的具体动作，不超过 60 字。",
    "3. lesson 用一句不超过 40 字的话总结这次决定里最值钱的经验，不许说教。",
    "4. closing 只能是这四个之一：维持原判 · 小步加码 / 延长观察 · 再来一轮 / 翻案 · 停止或转向 / 维持原判 · 继续执行。",
    "输出 JSON：{\"closing\":\"…\",\"verdictCheck\":\"不超过120字，对照预测与实际\",\"nextMove\":\"…\",\"lesson\":\"…\"}",
  ].join("\n")
  const user = [
    `【当事人的决定】${caseFile.decision}`,
    caseFile.reason ? `【当时最依赖的理由】${caseFile.reason}` : "",
    `【当时的裁决】${snapshot.verdict || "未提供"}`,
    snapshot.coreUnknown ? `【当时要验证的核心未知】${snapshot.coreUnknown}` : "",
    `【当时约定的 7 天实验】${snapshot.action || "未提供"}`,
    `【通过线】${snapshot.successMetric || "未提供"}`,
    `【停止线】${snapshot.stopCondition || "未提供"}`,
    `【当事人报告的实际结果】${BRANCH_LABELS[branch]}${note ? `，自述：${note}` : "（未提供自述）"}`,
    insights.length ? `【当时入卷的关键笔记】\n${insights.slice(-8).map((insight) => `- ${insight.witness || "证人"}：${insight.text || ""}`).join("\n")}` : "",
  ].filter(Boolean).join("\n")

  const result = await callChatJson({ messages: [
    { role: "system", content: system },
    { role: "user", content: user },
  ], temperature: 0.3, maxTokens: 700, timeoutMs: 35000 })
  const raw = result ? String(result.data?.choices?.[0]?.message?.content || "") : ""
  const parsed = raw ? extractJsonObject(raw) : null

  const validClosing = String(parsed?.closing || "")
  const report: ClosingReport = {
    closing: /维持|延长|翻案/.test(validClosing) ? validClosing : fallback.closing,
    verdictCheck: String(parsed?.verdictCheck || "").trim() || fallback.verdictCheck,
    nextMove: String(parsed?.nextMove || "").trim() || fallback.nextMove,
    lesson: String(parsed?.lesson || "").trim() || fallback.lesson,
    branch,
    createdAt: new Date().toISOString(),
  }
  return Response.json(report)
}
