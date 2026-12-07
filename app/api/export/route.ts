// 裁决回流知乎：把案情 + 证词 + 裁决 + 复盘合成一篇可发布的知乎体长文。
// 防编造约束：正文由模型基于给定材料改写，但「证词来源链接」一节
// 由服务端从传入的真实 URL 确定性拼装，模型无权生成链接。
import { callChatJson, extractJsonObject } from "../llm"

type CaseFile = { mode?: string; decision?: string; reason?: string; constraint?: string; options?: string[] }
type Witness = { name?: string; tag?: string; quote?: string; sourceUrl?: string; isDemo?: boolean }
type Insight = { text?: string; witness?: string }
type VerdictData = {
  verdict?: string
  coreUnknown?: string
  action?: string
  successMetric?: string
  stopCondition?: string
  deathCause?: string
  dissent?: string
}
type ClosingReport = { closing?: string; verdictCheck?: string; nextMove?: string; lesson?: string; branch?: string; note?: string }

function buildSourceSection(witnesses: Witness[]) {
  const real = witnesses.filter((witness) => witness.sourceUrl && !witness.isDemo)
  if (!real.length) return ""
  return [
    "",
    "## 证词来源",
    ...real.map((witness, index) => `${index + 1}. ${witness.name || "知乎答主"}：${witness.sourceUrl}`),
    "以上回答均可在知乎原文核对，庭审结论不代表原作者本人立场。",
  ].join("\n")
}

function buildFallback(caseFile: CaseFile, verdict: VerdictData, report: ClosingReport | null, materialSummary: string) {
  const lines = [
    `# 我用一个 AI 陪审团审了「${caseFile.decision || "一个悬而未决的决定"}」`,
    "",
    `这个决定我最依赖的理由是：${caseFile.reason || "（当时没有写下来）"}；不能碰的底线是：${caseFile.constraint || "（当时没有写下来）"}。`,
    "",
    "## 法庭怎么审它",
    materialSummary,
    "",
    "## 裁决书说了什么",
    verdict.verdict ? `- 裁决：${verdict.verdict}` : "",
    verdict.coreUnknown ? `- 唯一核心未知：${verdict.coreUnknown}` : "",
    verdict.action ? `- 7 天实验：${verdict.action}` : "",
    verdict.successMetric ? `- 通过线：${verdict.successMetric}` : "",
    verdict.stopCondition ? `- 停止线：${verdict.stopCondition}` : "",
    verdict.deathCause ? `- 最可能的死因：${verdict.deathCause}` : "",
    verdict.dissent ? `- 少数意见：${verdict.dissent}` : "",
    "",
  ].filter(Boolean)
  if (report) {
    lines.push(
      "## 14 天后，实际结果",
      `- 结案结论：${report.closing || "未记录"}`,
      report.verdictCheck ? `- 对照预测：${report.verdictCheck}` : "",
      report.nextMove ? `- 下一步：${report.nextMove}` : "",
      report.lesson ? `- 这次最值钱的经验：${report.lesson}` : "",
      "",
    )
  }
  lines.push("如果你也有一个悬而未决的决定，欢迎把它送上法庭：问定 · 决策陪审团。")
  return lines.join("\n")
}

export async function POST(req: Request) {
  let caseFile: CaseFile = {}
  let verdict: VerdictData = {}
  let witnesses: Witness[] = []
  let insights: Insight[] = []
  let report: ClosingReport | null = null
  try {
    const body = await req.json()
    caseFile = body.caseFile || {}
    verdict = body.verdict || {}
    witnesses = Array.isArray(body.witnesses) ? body.witnesses : []
    insights = Array.isArray(body.insights) ? body.insights : []
    report = body.report || null
  } catch {
    return Response.json({ error: "请求格式不正确" }, { status: 400 })
  }
  if (!caseFile.decision) return Response.json({ error: "缺少本案决定，无法生成文章" }, { status: 400 })

  const realCount = witnesses.filter((witness) => witness.sourceUrl && !witness.isDemo).length
  const demoCount = witnesses.filter((witness) => witness.isDemo).length
  const materialSummary = [
    realCount ? `本案收录了 ${realCount} 份可回到知乎原文核对的材料。` : "本案缺少可核对的知乎原文。",
    demoCount ? `其中另有 ${demoCount} 个演示席位，仅用于展示庭审流程。` : "",
  ].join("")
  const note = typeof report?.note === "string" ? report.note.trim() : ""
  const appendix = (note ? `\n\n## 我在复盘时留下的记录\n\n${note}\n` : "") + buildSourceSection(witnesses)
  const apiKey = process.env.ZHIPU_API_KEY
  if (!apiKey) {
    return Response.json({ markdown: buildFallback(caseFile, verdict, report, materialSummary) + appendix })
  }

  const system = [
    "你是「问定 · 决策陪审团」的书记员，任务是把这个案件的审理过程写成一篇可以发布到知乎的长文，作者视角是当事人本人（第一人称）。",
    "规则：",
    "1. 只使用给定材料里的事实，不添加任何材料之外的经历、数据或结论；材料没写的不编。",
    "2. 语气：知乎体、真诚、克制，像一次认真的复盘，不像广告。",
    "3. 结构：标题 → 我在纠结什么 → 法庭怎么审（同题质询、证人可拒绝作证）→ 裁决书核心（实验、通过线、停止线）→ （如提供）14 天后的实际结果 → 结尾一两句反思。",
    "4. 标题用「# 」开头，正文 800–1200 字，小节用「## 」。",
    "5. 不要输出任何链接；来源链接会由系统自动附上。",
    "输出 JSON：{\"markdown\":\"完整文章内容\"}",
  ].join("\n")
  const user = [
    `【材料性质】${materialSummary} 请在描述庭审时保留这些区别。演示席位的笔记不作为真实经历引用。`,
    `【我在纠结什么】决定：${caseFile.decision}；理由：${caseFile.reason || "未提供"}；底线：${caseFile.constraint || "未提供"}；模式：${caseFile.mode || "single"}`,
    `【裁决书】${JSON.stringify(verdict)}`,
    `【入卷笔记】${insights.slice(-10).map((insight) => `${insight.witness || "证人"}：${insight.text || ""}`).join("；") || "无"}`,
    report ? `【14 天后复盘】${JSON.stringify(report)}` : "【14 天后复盘】未复盘，文章不要提复盘结果",
  ].join("\n")

  const result = await callChatJson({ messages: [
    { role: "system", content: system },
    { role: "user", content: user },
  ], temperature: 0.4, maxTokens: 1600, timeoutMs: 45000 })
  const raw = result ? String(result.data?.choices?.[0]?.message?.content || "") : ""
  const parsed = raw ? extractJsonObject(raw) : null
  const markdown = String(parsed?.markdown || "").trim()
  const final = markdown.length > 200 ? markdown : buildFallback(caseFile, verdict, report, materialSummary)
  // 来源链接永远确定性拼装，模型无法生成
  return Response.json({ markdown: final + appendix })
}
