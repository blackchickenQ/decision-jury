import { callChatJson } from "../llm"

type CaseFile = {
  mode?: "single" | "compare" | "premortem"
  decision?: string
  focusQuestion?: string
  reason?: string
  constraint?: string
  options?: string[]
  coreUnknown?: string
}
type ExperimentStep = { title: string; detail: string; metric: string }
type JsonObject = Record<string, unknown>
type WitnessInput = {
  name?: string
  tag?: string
  quote?: string
  content?: string
  sourceUrl?: string
  isDemo?: boolean
}
type EvidenceItem = {
  claim: string
  quote: string
  witness: string
  sourceUrl?: string
  isDemo?: boolean
}
type ComparisonRow = {
  dimension: string
  aScore: number | null
  aBasis: string
  aQuote?: string
  aWitness?: string
  aSourceUrl?: string
  bScore: number | null
  bBasis: string
  bQuote?: string
  bWitness?: string
  bSourceUrl?: string
}
type ExperimentPlan = {
  days: number
  sampleSize: number
  unit: string
  channel: string
  target: string
  task: string
  passCount: number
  passSignal: string
  stopCount: number
  stopRule: string
}
type DecisionBranches = {
  ifPass: string
  ifMixed: string
  ifFail: string
}

// 证据引用与原文比对用的归一化：去空白与中英文标点，避免格式差异误判
function normalizeText(s: string) {
  return s.replace(/[\s，。！？；：、""''（）()【】\[\]—\-…·,.!?;:]/g, "")
}

// 二选一玩法的固定比较维度：A/B 必须使用同一把尺，不允许各说各话
const COMPARE_DIMENSIONS = ["日常内容与职责", "成长与能力出口", "收入与实际成本", "风险与个人底线", "退出与转向路径"]

function fallbackComparison(): ComparisonRow[] {
  return COMPARE_DIMENSIONS.map((dimension) => ({
    dimension,
    aScore: null,
    aBasis: "证据不足，用同一张清单核对",
    bScore: null,
    bBasis: "证据不足，用同一张清单核对",
  }))
}

// 从看山笔记还原可追溯证据：只保留带逐字引用、且能通过原文子串校验的条目
function buildEvidenceFromInsights(insights: { text?: string; witness?: string; evidenceQuote?: string }[], witnesses: WitnessInput[]): EvidenceItem[] {
  const result: EvidenceItem[] = []
  for (const insight of insights) {
    const quote = (insight.evidenceQuote || "").trim()
    if (!quote || normalizeText(quote).length < 8) continue
    const witness = witnesses.find((item) => item.name === insight.witness)
    if (!witness) continue
    const source = witness.content || witness.quote || ""
    if (!normalizeText(source).includes(normalizeText(quote))) continue
    result.push({
      claim: insight.text || "对质中形成的判断",
      quote,
      witness: `${witness.name || "证人"} · ${witness.tag || "作者"}`,
      sourceUrl: witness.sourceUrl,
      isDemo: witness.isDemo,
    })
    if (result.length >= 6) break
  }
  return result
}

function parseJsonObject(rawContent: string): JsonObject {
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
    if (char === '"') {
      inString = true
      continue
    }
    if (char === "{") depth += 1
    if (char === "}") {
      depth -= 1
      if (depth === 0) {
        const objectText = cleaned.slice(start, index + 1).replace(/,\s*([}\]])/g, "$1")
        return JSON.parse(objectText) as JsonObject
      }
      if (depth < 0) throw new Error("Unexpected closing brace")
    }
  }
  throw new Error("Incomplete JSON object")
}

function toText(value: unknown): string {
  if (typeof value === "string") return value.trim()
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join("；")
  if (value && typeof value === "object") return Object.values(value).map(toText).filter(Boolean).join("；")
  return ""
}

type Verdict = {
  verdict: string
  summary: string
  deathCause: string
  action: string
  successMetric: string
  stopCondition: string
  reviewDate: string
  conditions: string[]
  experimentSteps: ExperimentStep[]
  dissent: string
  evidences?: EvidenceItem[]
  comparison?: ComparisonRow[]
  coreUnknown?: string
  branches?: DecisionBranches
  warning?: string
}

function buildDecisionBranches(caseFile: CaseFile, plan?: ExperimentPlan | null): DecisionBranches {
  const base = `「${caseFile.decision || "这个决定"}」`
  if (plan) {
    return {
      ifPass: `达到 ${plan.passCount}/${plan.sampleSize} 项有效信号后，再追加下一阶段投入，不直接做不可逆决定。`,
      ifMixed: `结果落在停止线与通过线之间时，保留低成本验证，继续观察而不扩大投入。`,
      ifFail: `少于 ${plan.stopCount} 项有效信号时，${plan.stopRule}。`,
    }
  }
  return {
    ifPass: `${base}达到约定通过线后，再进入下一阶段，不一次性押上全部资源。`,
    ifMixed: `${base}结果不明确时，先保留当前路径，只增加一次更小的验证。`,
    ifFail: "证据低于停止线时，暂停加码并重新界定目标用户或核心问题。",
  }
}

function fallbackVerdict(caseFile: CaseFile, insights: { text?: string }[]): Verdict {
  const decision = caseFile.decision || "这个决定"
  const reason = caseFile.reason || "核心假设尚未被验证"
  if (caseFile.mode === "compare") {
    const optionA = caseFile.options?.[0] || "选项 A"
    const optionB = caseFile.options?.[1] || "选项 B"
    const action = `用 7 天分别找 2 位经历过「${optionA}」和 2 位经历过「${optionB}」的人，用同一张清单核对日常职责、反馈机制、实际代价和两年后的能力出口，并向两边各确认 1 份可核对的岗位或路径说明。`
    const successMetric = "A、B 两边各取得至少 2 份可交叉核对的一手信息，并能用同一条个人目标解释当前取舍"
    const stopCondition = `若任何一方无法说清实际职责和考核方式，就暂不选择；若它触碰「${caseFile.constraint || "你的底线"}」，直接排除该选项`
    return {
      verdict: "先同尺比较，再在 A / B 之间选择",
      summary: `当前比较仍可能停留在标签想象。先把「${optionA}」与「${optionB}」放到同一张证据表，再决定哪边更值得。`,
      deathCause: `只比较「${optionA}」和「${optionB}」的外部标签，没有核对具体职责、直属环境与个人底线`,
      action,
      successMetric,
      stopCondition,
      reviewDate: "14 天后复盘",
      conditions: ["A、B 两边使用完全相同的问题清单", "每边至少核对 2 个独立信息来源", "按个人目标选择，不按外界标签和单一个案选择"],
      experimentSteps: [
        { title: "统一比较尺", detail: `把「${reason}」拆成职责、成长、收入、风险和退出路径五栏，不因选项不同而改变问题。`, metric: "1 张可同时填写 A、B 的空白比较表" },
        { title: "双边交叉核对", detail: action, metric: "A、B 各 2 份访谈记录和 1 份路径说明" },
        { title: "做一次反向选择", detail: `分别写下“为什么不选 A”和“为什么不选 B”，检查理由是否来自事实。${stopCondition}。`, metric: "1 条有证据支持的排除理由和 1 个当前优先项" },
      ],
      dissent: "如果出现一个明显更好的直属负责人或具体岗位内容，它可能比 A / B 的类型标签更值得优先选择。",
      comparison: fallbackComparison(),
      warning: "模型裁决暂不可用，当前使用二选一专属的比较实验模板。",
    }
  }
  if (caseFile.mode === "premortem") {
    const isStudyDecision = /(考研|备考|考试|考证)/.test(decision)
    const realityCheck = isStudyDecision
      ? "完成 1 套目标专业近年真题的限时模拟，记录各科分数，并与最近公开分数线逐项比较"
      : "完成 1 次限时现实检验，记录当前差距和最早可干预的信号"
    const action = `用 7 天做一次“失败退出演练”：${realityCheck}；列出逐周资源预算，并联系 2 位直接相关人士核实失败后的返岗或转向条件。`
    const successMetric = isStudyDecision
      ? "得到 1 份限时模考基线与目标分数差距、1 张半年资源预算表，以及至少 1 条经本人或机构确认的返岗/转向路径"
      : "得到 1 份当前差距数据、1 张逐周资源预算表，以及至少 1 条经过本人或机构确认的可执行退出路径"
    const stopCondition = `若现实检验显示差距无法在给定期限内弥补，或预算与退出路径触碰「${caseFile.constraint || "你的底线"}」，取消重注，改为低成本并行方案`
    return {
      verdict: "先排除首要死因，再决定是否重注",
      summary: `本案按“「${decision}」已经失败”倒推。眼下最重要的不是增强信心，而是验证最致命假设，并提前留下退出通道。`,
      deathCause: `最担心的结果是「${reason}」，但目前还缺少早期信号、现实差距数据和可执行的失败衔接方案`,
      action,
      successMetric,
      stopCondition,
      reviewDate: "14 天后复盘",
      conditions: ["先假设失败已经发生，不用成功愿望修改死因", "每个死因必须对应一个可观察的早期信号", "在投入前确认至少 1 条真实可行的退出路径"],
      experimentSteps: [
        { title: "还原失败时间线", detail: `写下「${decision}」从第一个坏信号到最终失败的 3 个节点，标出最早可干预的位置。`, metric: "3 个按时间排列、可被观察的失败节点" },
        { title: isStudyDecision ? "测出备考基线" : "验证首要死因", detail: action, metric: isStudyDecision ? "1 份限时模考记录、1 张半年预算表、2 份退出路径核实记录" : "1 份现实差距数据、2 份外部确认记录" },
        { title: "预留下一个复活点", detail: `把预算、期限和退出动作写死。${stopCondition}。`, metric: "1 张包含停止线和退出动作的逐周计划" },
      ],
      dissent: "事前验尸可能放大风险而低估学习收益；如果本次投入很小且即使失败也有明确收获，可以允许更宽松的通过线。",
      branches: {
        ifPass: isStudyDecision
          ? "模考差距在可用时间内可弥补、预算可覆盖且返岗路径已确认后，再安排下一阶段准备；仍不把验证结果等同于必须辞职。"
          : "现实差距、预算和至少一条退出路径都核实后，再进入下一阶段准备；仍不把验证结果等同于必须辞职或脱产。",
        ifMixed: isStudyDecision
          ? "若模考差距可弥补，但预算或返岗路径尚未确认，保留当前工作状态，先补齐未确认项。"
          : "若现实差距可弥补，但预算或退出路径尚未确认，保留当前工作状态，先补齐未确认项。",
        ifFail: isStudyDecision
          ? "若模考差距超出半年可弥补范围，或预算与返岗路径触碰底线，暂缓脱产，改为在职备考或更低成本的方案。"
          : "若差距超出可用期限，或预算与退出路径触碰底线，暂缓脱产，改用在职或更低成本的方案。",
      },
      warning: "模型裁决暂不可用，当前使用事前验尸专属的失败排查模板。",
    }
  }
  const action = `用 7 天为「${decision}」完成一次低成本真实核对：接触 3 位直接相关的人，观察他们是否已经为同类问题付出过时间、金钱或持续行动。`
  const successMetric = "至少 2 位目标对象给出可验证的实际承诺，而不只是口头鼓励"
  const stopCondition = `如果无人愿意采取实际行动，或结果触碰「${caseFile.constraint || "你的底线"}」，暂停加码并重新界定问题`
  const verdict = "有条件通过，先验证再投入"
  return {
    verdict,
    summary: insights.length
      ? `本案已形成 ${insights.length} 条看山笔记。当前证据不足以支持一次性重注，但足够支持一次有停止线的低成本试验。`
      : "当前信息不足以直接下重注，建议先把主观判断改写成可证伪的实验。",
    deathCause: `把「${reason}」直接当成已成立事实，忽略适用条件与反向证据`,
    action,
    successMetric,
    stopCondition,
    reviewDate: "14 天后复盘",
    conditions: ["验证对象与本案真正相关，而不是只问身边的朋友", "记录支持证据，也主动记录反证和沉默", "结果达到通过阈值才追加时间或金钱"],
    experimentSteps: [
      { title: "把假设写下来", detail: `将「${reason}」改写成一个包含对象、行为和期限的可观察判断。`, metric: "一句话说清：谁在什么情况下会做什么" },
      { title: "完成真实核对", detail: action, metric: "留下 3 份原始记录，至少主动寻找 1 条反证" },
      { title: "按阈值做决定", detail: `通过标准：${successMetric}。停止条件：${stopCondition}。`, metric: "达到则小步加码，未达到则停止或改写假设" },
    ],
    dissent: "这份裁决不是鼓励或反对你做决定，而是反对在没有验证阈值的情况下一次性投入全部资源。",
    warning: "模型裁决暂不可用，当前为基于案卷生成的结构化行动模板。",
  }
}

const isPaymentDecision = (caseFile: CaseFile) =>
  /(付费意愿|付费验证|真实付费|愿意付费|支付意愿|口头.{0,12}(?:购买|愿意买)|实际付款|0\s*人付款|商业化|变现)/.test(
    `${caseFile.decision || ""} ${caseFile.focusQuestion || ""} ${caseFile.reason || ""} ${caseFile.coreUnknown || ""}`,
  )

const userReportsNoPayment = (caseFile: CaseFile) =>
  /(?:(?<!\d)0\s*(?:位|名|人|笔)?\s*(?:实际)?(?:付款|付费|订单)|(?:没有人|没人|尚未|还没).{0,8}(?:付款|付费|成交|订单))/.test(
    `${caseFile.decision || ""} ${caseFile.focusQuestion || ""} ${caseFile.reason || ""}`,
  )

const paymentTarget = (caseFile: CaseFile) =>
  /海外.{0,15}(?:AI|工具)/i.test(caseFile.decision || "")
    ? "近期正在寻找类似工具的海外独立开发者"
    : "近期有同类需求且能够自行决定购买的目标客户"

const hasDirectPaymentEvidence = (messages: { evidenceQuote?: string }[]) =>
  /(?:实际|真实|完成|产生|获得|已有|记录了).{0,12}(?:付款|支付|付费用户|购买|订阅|订单|成交|定金|营收|收入|付了钱)|\d+\s*(?:位|个)?\s*(?:用户)?(?:实际)?(?:付款|支付|付费用户|购买者|订阅用户|订单|成交)|(?:付款|支付|付费用户|购买|订阅|订单|成交|定金|营收|收入|付了钱).{0,12}(?:\d+\s*(?:位|个|单|笔|元|美元)|完成|产生|达到|来自)|(?:月入|年入|月收入|营收)[^。！？\n]{0,18}\d+/i.test(
    messages.map((message) => message.evidenceQuote || "").join("\n"),
  )

function paymentEvidenceGuard(caseFile: CaseFile): Partial<Verdict> {
  const target = paymentTarget(caseFile)
  const branches: DecisionBranches = {
    ifPass: "5 位目标用户中至少 2 位完成真实购买或支付可退订金后，只扩大到下一批小样本验证；仍不据此直接休学或全职投入。",
    ifMixed: "只有 1 位完成真实付款时，继续小样本测试价格和目标人群，不扩大投入。",
    ifFail: "没有人实际付款时，暂停扩大开发投入，先复盘目标用户、产品价值和定价。",
  }
  const action = `本周安排一次低成本试验，联系 5 位${target}，用同一份原型和明确价格邀请实际购买，记录是否付款。`
  const successMetric = "5 位目标用户中，至少 2 位完成真实购买或支付可退订金。"
  const stopCondition = "7 天内 0 位完成真实付款或订金时，暂停扩大开发投入，先复盘目标用户和定价；只有 1 位时继续小样本验证，不加码。"
  return {
    verdict: "先验证真实付费，再决定是否加码",
    summary: "本案缺少当事人自己的交易记录。先验证购买或订金，再考虑增加时间与资金投入。",
    deathCause: "把活跃度、行业热度或口头兴趣当成实际付费，导致在没有交易证据时提前扩大投入。",
    action,
    successMetric,
    stopCondition,
    conditions: [
      `先接触${target}，用同一标准记录结果。`,
      "展示同一份最小原型和价格，记录每位对象是否完成购买或支付可退订金。",
      "达到 2/5 才继续小步验证；0/5 暂停加码，1/5 继续验证但不增加投入。",
    ],
    experimentSteps: [
      { title: "锁定同口径样本", detail: `列出 5 位${target}，使用同一份原型和价格说明。`, metric: "5 位目标用户名单与统一展示材料" },
      { title: "邀请真实交易", detail: "7 天内通过目标用户社群私信展示最小原型和明确价格，邀请购买或支付可退订金。", metric: "5 份接触记录及实际付款/订金结果" },
      { title: "按阈值行动", detail: "2/5 达标才进入下一批小样本验证；0/5 暂停加码；1/5 继续验证但不增加投入。", metric: "一张 2/5 判定表与对应动作" },
    ],
    dissent: "如果目标用户暂时无法直接付款，可先验证明确的可退订金或预购承诺；口头兴趣仍不能替代交易信号。",
    evidences: [],
    branches,
    warning: "付费意愿核验提示：本案缺少当事人自己的购买或付款证据。实验门槛是安排下一轮验证的工作线，不是市场结论。",
  }
}

function buildFallbackResponse(
  caseFile: CaseFile,
  insights: { text?: string }[],
  witnesses: WitnessInput[],
  messages: { evidenceQuote?: string }[],
  warning: string,
) {
  const fallback = fallbackVerdict(caseFile, insights)
  const coreUnknown = caseFile.focusQuestion || caseFile.coreUnknown || `「${caseFile.reason || "当前判断"}」是否真的会转化为可观察行动？`
  const needsPaymentGuard = isPaymentDecision(caseFile) && (userReportsNoPayment(caseFile) || !hasDirectPaymentEvidence(messages))
  const guarded = paymentEvidenceGuard(caseFile)
  return Response.json({
    ...fallback,
    ...(needsPaymentGuard ? guarded : {}),
    summary: needsPaymentGuard
      ? guarded.summary
      : caseFile.focusQuestion
        ? `关于「${caseFile.focusQuestion}」：现有材料还不足以给出可靠结论。${fallback.summary}`
        : fallback.summary,
    evidences: needsPaymentGuard ? [] : buildEvidenceFromInsights(insights, witnesses),
    coreUnknown,
    branches: needsPaymentGuard ? guarded.branches : buildDecisionBranches(caseFile),
    warning: needsPaymentGuard ? `${guarded.warning} ${warning}` : warning,
  })
}

export async function POST(req: Request) {
  let caseFile: CaseFile = {}
  let insights: { text?: string }[] = []
  let witnesses: WitnessInput[] = []
  let messages: { evidenceQuote?: string; role?: string; who?: string; text?: string }[] = []
  try {
    const body = await req.json()
    caseFile = body.caseFile || { decision: body.decision, mode: "single", options: [] }
    insights = Array.isArray(body.insights) ? body.insights : []
    witnesses = Array.isArray(body.witnesses) ? body.witnesses : []
    messages = Array.isArray(body.messages) ? body.messages : []
    const fallback = fallbackVerdict(caseFile, insights)
    const fallbackEvidence = buildEvidenceFromInsights(insights, witnesses)
    const requiresExitPathPlan = caseFile.mode === "premortem" &&
      /(辞职|离职|脱产|休学|退学|全职投入)/.test(caseFile.decision || "") &&
      (!isPaymentDecision(caseFile) || hasDirectPaymentEvidence(messages))
    if (!process.env.ZHIPU_API_KEY) {
      return buildFallbackResponse(caseFile, insights, witnesses, messages, "模型密钥未配置，当前展示结构化行动模板；接入模型后会结合对质记录细化。")
    }

    const systemPrompt = `你是问定 · 决策陪审团的主审官，刘看山负责宣读你的裁决。
你的目标不是评价用户是否勇敢，而是把对质结果变成一份低成本、可验证、有停止线的行动方案。
如果用户明确写了最想得到答案的问题，verdict 必须先给出直接、带条件的回答，summary 再解释证据支持什么、仍缺什么；证据不足时明确说“现在还不能确定”，并给出能补足答案的验证动作，不得换成泛泛建议。
只能把证词中存在的经历当事实；可以清楚标注推理。不得虚构用户已经做过的验证。
方案必须适合一个普通个人在七天内、用很低的成本完成。不要把需要团队、大额投放或上千样本才能做的事情写成最小实验。
实验动作必须是可撤回的验证动作。辞职、休学、全职投入、直接加入团队等是用户要验证的决定，不能写成最小实验。
plan 是整份行动协议的数值来源。只填写一个实验，不要在不同字段里出现互相冲突的人数、期限或阈值。
输出必须且只能是一个完整 JSON 对象，不要 markdown，不要多余解释，不要重复闭合最外层花括号：
{
  "verdict": "短而明确的裁决标题；二选一应指出当前优先验证哪个选项，事前验尸应指出首要死因",
  "summary": "80 字以内，概括哪些证据支持、哪些证据仍缺失",
  "deathCause": "最可能导致决定失败或后悔的根因，不堆砌多个名词",
  "plan": {
    "days": "整数，1–7；检验动作能持续几天",
    "sampleSize": "整数，2–20；总共准备核对多少个对象",
    "unit": "对象的单位，例如「位目标用户」「位经历者」",
    "channel": "接触渠道，例如「一对一微信访谈」「Reddit 私信」",
    "target": "对象筛选条件，必须具体，不要只写「用户」",
    "task": "在接触中具体做什么，例如展示原型、询问真实付费意愿",
    "passCount": "整数，小于等于 sampleSize；达到多少个有效对象才算通过",
    "passSignal": "什么可观察行为算有效，例如支付定金、提交预约、给出可核对承诺",
    "stopCount": "整数，小于 passCount；少于多少有效对象必须暂停",
    "stopRule": "暂停后做什么，例如停止加码、保留学业或转向低成本验证"
  },
  "branches": {
    "ifPass": "达到通过线后做什么，必须保持下一步可撤回",
    "ifMixed": "落在中间区间时做什么，不要直接重注",
    "ifFail": "低于停止线时做什么，必须具体"
  },
  "dissent": "一条少数意见：说明本裁决最可能在哪种情况下失效",
  "evidences": [
    {"claim": "本裁决的一条关键结论（根因 / 通过指标 / 少数意见等）", "quote": "支撑该结论的证词逐字原文", "witnessIndex": 0}
  ],
  "comparison": []
}
证据可追溯要求（evidences）：最多 4 条，只列真正影响结论的证据；quote 必须逐字来自对应证人的证词，优先从「已核验的逐字证据」中选取，找不到支撑原文的结论不要硬配证据；witnessIndex 从 0 开始，对应证词库顺序。`

    const verifiedEvidence = messages
      .filter((message: { evidenceQuote?: string }) => typeof message.evidenceQuote === "string" && message.evidenceQuote.trim())
      .map((message: { who?: string; evidenceQuote?: string }) => `${message.who || "证人"}：「${String(message.evidenceQuote).trim()}」`)
      .join("\n")
    const paymentDecision = isPaymentDecision(caseFile)
    const hasPaymentEvidence = !userReportsNoPayment(caseFile) && hasDirectPaymentEvidence(messages)
    const decisionCheck = Array.isArray(body.messages)
      ? (body.messages as { synthesis?: boolean; synthesisLimited?: boolean; changeCondition?: unknown }[])
        .findLast((item) => item?.synthesis && !item.synthesisLimited && typeof item.changeCondition === "string" && item.changeCondition.trim())
      : undefined
    const compareInstruction = caseFile.mode === "compare" ? `

【二选一同尺比较要求】comparison 输出恰好 5 项，维度固定为：${COMPARE_DIMENSIONS.join("、")}。每项结构：
    {"dimension": "固定维度名", "aScore": 0到5的整数或null, "aBasis": "A 的评分依据", "aQuote": "支撑 A 的逐字原文", "aWitnessIndex": 证人索引, "bScore": 0到5的整数或null, "bBasis": "B 的评分依据", "bQuote": "支撑 B 的逐字原文", "bWitnessIndex": 证人索引}
同一维度 A、B 必须使用同一 0–5 量表（0=完全不符合，5=非常符合用户目标）；没有证据支撑的维度，分数填 null，依据写「证据不足，需核对」，禁止编造分数。` : ""
    const userPrompt = `【审理模式】${caseFile.mode || "single"}
【决定】${caseFile.decision || "未提供"}
【用户最想得到的答案】${caseFile.focusQuestion || "未明确填写；请根据决定和本轮核心未知回答"}
【成立理由或最担心的失败】${caseFile.reason || "未提供"}
【底线】${caseFile.constraint || "未提供"}
【本轮唯一核心未知】${caseFile.coreUnknown || "未提供"}
【A / B 选项】${Array.isArray(caseFile.options) ? caseFile.options.join(" / ") : "无"}
【看山笔记】${insights.map((item, index) => `${index + 1}. ${item.text || ""}`).join("\n")}
其中标为“看山研判”的内容是主持人推理，不是知乎证词，不得当作原作者事实引用。
【证词库】${witnesses.map((witness, index) => `${index} 号证人 ${witness.name || "证人"}（${witness.tag || "作者"}${witness.isDemo ? "，演示角色" : "，真实知乎回答"}）：${witness.quote || ""}`).join("\n")}
【已核验的逐字证据】${verifiedEvidence || "无"}
【庭审提出的改判条件】${typeof decisionCheck?.changeCondition === "string" ? decisionCheck.changeCondition.slice(0, 220) : "待验证"}
把这个条件作为实验优先验证的假设，并依据用户的时间和底线调整。它属于推演线索，不能用作真实证词。
【对质记录】${messages.map((message: { role?: string; who?: string; text?: string }) => `${message.who || message.role}: ${message.text || ""}`).join("\n")}${compareInstruction}`

    const generated = await callChatJson({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.25,
      maxTokens: 1800,
      timeoutMs: 40000,
    })
    if (!generated) {
      return buildFallbackResponse(caseFile, insights, witnesses, messages, "模型未返回裁决，已切换到结构化行动模板。")
    }

    const data = generated.data
    const raw = String(data.choices?.[0]?.message?.content || "").replace(/```json|```/g, "").trim()
    if (!raw) {
      return buildFallbackResponse(caseFile, insights, witnesses, messages, "模型本次未返回裁决内容，已使用本案专属行动模板。")
    }
    let parsed: JsonObject
    try {
      parsed = parseJsonObject(raw)
    } catch (error) {
      console.warn("[verdict] JSON parse failed:", error instanceof Error ? error.message : String(error))
      return buildFallbackResponse(caseFile, insights, witnesses, messages, "模型裁决未通过 JSON 格式校验，已使用本案专属行动模板。")
    }
    const rawPlan = parsed.plan && typeof parsed.plan === "object"
      ? parsed.plan as Record<string, unknown>
      : {}
    let planDays = Number(rawPlan.days)
    let planSampleSize = Number(rawPlan.sampleSize)
    let planPassCount = Number(rawPlan.passCount)
    let planStopCount = Number(rawPlan.stopCount)
    const planText = {
      unit: toText(rawPlan.unit),
      channel: toText(rawPlan.channel),
      target: toText(rawPlan.target),
      task: toText(rawPlan.task),
      passSignal: toText(rawPlan.passSignal),
      stopRule: toText(rawPlan.stopRule),
    }
    if (paymentDecision && !hasPaymentEvidence) {
      planDays = 7
      planSampleSize = 5
      planPassCount = 2
      planStopCount = 1
      Object.assign(planText, {
        unit: "位目标用户",
        channel: "目标用户社群私信",
        target: paymentTarget(caseFile),
        task: "展示最小原型和明确价格，邀请购买或支付可退订金",
        passSignal: "完成真实购买或支付可退订金",
        stopRule: "暂停扩大开发投入，先复盘目标用户和定价",
      })
    }
    const irreversiblePlan = /加入(初创)?团队|开始实际工作|办理辞职|提交辞呈|办理休学|全职投入|投入全部(积蓄|存款|资金)/.test(
      `${planText.target}${planText.task}${planText.stopRule}`,
    )
    const planValid =
      Number.isInteger(planDays) && planDays >= 1 && planDays <= 7 &&
      Number.isInteger(planSampleSize) && planSampleSize >= 2 && planSampleSize <= 20 &&
      Number.isInteger(planPassCount) && planPassCount >= 1 && planPassCount <= planSampleSize &&
      Number.isInteger(planStopCount) && planStopCount >= 1 && planStopCount < planPassCount &&
      Object.values(planText).every((item) => item.length >= 2 && item.length <= 80) &&
      !irreversiblePlan
    const safePlan: ExperimentPlan | null = planValid ? {
      days: planDays,
      sampleSize: planSampleSize,
      ...planText,
      passCount: planPassCount,
      stopCount: planStopCount,
    } : null
    // 人数、期限和阈值只从同一份 plan 生成，避免不同字段各自回退后拼成三个实验。
    const coherentAction = safePlan
      ? `用 ${safePlan.days} 天，通过${safePlan.channel}接触 ${safePlan.sampleSize} ${safePlan.unit}（${safePlan.target}），完成「${safePlan.task}」。`
      : fallback.action
    const coherentMetric = safePlan
      ? `在 ${safePlan.sampleSize} ${safePlan.unit}中，至少有 ${safePlan.passCount} 个对象满足「${safePlan.passSignal}」。`
      : fallback.successMetric
    const coherentStop = safePlan
      ? `${safePlan.days} 天内，若满足有效信号的对象少于 ${safePlan.stopCount} ${safePlan.unit}，就${safePlan.stopRule}。`
      : fallback.stopCondition
    const coherentSteps: ExperimentStep[] = safePlan ? [
      {
        title: "锁定同口径样本",
        detail: `把「${safePlan.target}」写成可筛选名单，所有对象使用同一套问题和同一份记录模板。`,
        metric: `${safePlan.sampleSize} 个候选对象与 1 张统一记录表`,
      },
      {
        title: `在 ${safePlan.days} 天内完成接触`,
        detail: `通过${safePlan.channel}完成「${safePlan.task}」，不把口头鼓励当作有效信号。`,
        metric: `${safePlan.sampleSize} 份包含对象、时间和原始反馈的记录`,
      },
      {
        title: "按同一阈值做决定",
        detail: `有效信号达到 ${safePlan.passCount} 项才追加投入；少于 ${safePlan.stopCount} 项就${safePlan.stopRule}。`,
        metric: `一张 ${safePlan.passCount}/${safePlan.sampleSize} 的判定表和下一步决定`,
      },
    ] : fallback.experimentSteps
    const coherentConditions = safePlan ? [
      `只使用符合「${safePlan.target}」的对象，不用身边人的鼓励替代真实行为。`,
      `每位对象都保留原始记录：谁、何时、做了什么，以及是否出现「${safePlan.passSignal}」。`,
      `达到 ${safePlan.passCount} 项有效信号才追加投入；少于 ${safePlan.stopCount} 项立即执行停止线。`,
    ] : fallback.conditions
    const defaultBranches = buildDecisionBranches(caseFile, safePlan)
    const branches: DecisionBranches = paymentDecision && !hasPaymentEvidence
      ? {
          ifPass: "5 位目标用户中至少 2 位完成真实购买或支付可退订金后，只扩大到下一批小样本验证；仍不据此直接休学或全职投入。",
          ifMixed: "只有 1 位完成真实付款时，继续小样本测试价格和目标人群，不扩大投入。",
          ifFail: "没有人实际付款时，暂停扩大开发投入，先复盘目标用户、产品价值和定价。",
        }
      : requiresExitPathPlan
        ? fallback.branches || defaultBranches
        : defaultBranches
    // ===== 证据依据：模型给出的引用必须逐字存在于对应证人的原文，否则丢弃该条 =====
    const rawEvidences = Array.isArray(parsed.evidences) ? parsed.evidences.slice(0, 4) : []
    const evidences: EvidenceItem[] = []
    for (const item of rawEvidences) {
      const entry = item && typeof item === "object" ? item as Record<string, unknown> : {}
      const quote = toText(entry.quote).trim()
      const witnessIndex = Number(entry.witnessIndex)
      const witness = Number.isInteger(witnessIndex) ? witnesses[witnessIndex] : undefined
      if (!witness || normalizeText(quote).length < 8) continue
      const source = witness.content || witness.quote || ""
      if (!normalizeText(source).includes(normalizeText(quote))) continue
      evidences.push({
        claim: toText(entry.claim) || "裁决依据",
        quote,
        witness: `${witness.name || "证人"} · ${witness.tag || "作者"}`,
        sourceUrl: witness.sourceUrl,
        isDemo: witness.isDemo,
      })
    }
    // ===== 二选一同尺比较：维度固定、分数限定 0–5，无证据必须为 null =====
    const parseScore = (value: unknown): number | null => {
      const score = Number(value)
      return Number.isFinite(score) && score >= 0 && score <= 5 ? Math.round(score) : null
    }
    const rawComparison = Array.isArray(parsed.comparison) ? parsed.comparison : []
    const comparisonByDimension = new Map<string, Record<string, unknown>>()
    for (const item of rawComparison) {
      if (!item || typeof item !== "object") continue
      const row = item as Record<string, unknown>
      const dimension = toText(row.dimension)
      if (COMPARE_DIMENSIONS.includes(dimension) && !comparisonByDimension.has(dimension)) {
        comparisonByDimension.set(dimension, row)
      }
    }
    const validateCitation = (quoteValue: unknown, indexValue: unknown) => {
      const quote = toText(quoteValue).trim()
      const witnessIndex = Number(indexValue)
      const witness = Number.isInteger(witnessIndex) ? witnesses[witnessIndex] : undefined
      if (!witness || witness.isDemo || !witness.sourceUrl || normalizeText(quote).length < 8) return null
      const source = witness.content || witness.quote || ""
      if (!normalizeText(source).includes(normalizeText(quote))) return null
      return { quote, witness: witness.name || "知乎答主", sourceUrl: witness.sourceUrl }
    }
    const comparison: ComparisonRow[] = COMPARE_DIMENSIONS.map((dimension) => {
      const row = comparisonByDimension.get(dimension)
      const aCitation = row ? validateCitation(row.aQuote, row.aWitnessIndex) : null
      const bCitation = row ? validateCitation(row.bQuote, row.bWitnessIndex) : null
      return {
        dimension,
        aScore: aCitation && row ? parseScore(row.aScore) : null,
        aBasis: aCitation && row ? toText(row.aBasis) || "依据所引经历作出比较" : "没有可核对的原文，待补充证据",
        aQuote: aCitation?.quote,
        aWitness: aCitation?.witness,
        aSourceUrl: aCitation?.sourceUrl,
        bScore: bCitation && row ? parseScore(row.bScore) : null,
        bBasis: bCitation && row ? toText(row.bBasis) || "依据所引经历作出比较" : "没有可核对的原文，待补充证据",
        bQuote: bCitation?.quote,
        bWitness: bCitation?.witness,
        bSourceUrl: bCitation?.sourceUrl,
      }
    })
    return Response.json({
      verdict: paymentDecision && !hasPaymentEvidence
        ? "先验证真实付费，再决定是否加码"
        : requiresExitPathPlan
          ? "先验清失败退出路径，再决定是否脱产"
          : toText(parsed.verdict) || fallback.verdict,
      summary: paymentDecision && !hasPaymentEvidence
        ? "现有证词提供了市场与活跃度线索，但没有可核对的真实交易记录。先验证购买或订金，再考虑增加时间与资金投入。"
        : requiresExitPathPlan
          ? "本案涉及辞职或脱产等高成本决定。先用现实差距、资源预算和经核实的退出路径做失败演练，再讨论是否进入下一步。"
          : toText(parsed.summary) || fallback.summary,
      deathCause: paymentDecision && !hasPaymentEvidence
        ? "把活跃度、行业热度或口头兴趣当成实际付费，导致在没有交易证据时提前扩大投入。"
        : requiresExitPathPlan
          ? fallback.deathCause
          : toText(parsed.deathCause) || fallback.deathCause,
      action: requiresExitPathPlan ? fallback.action : coherentAction,
      successMetric: requiresExitPathPlan ? fallback.successMetric : coherentMetric,
      stopCondition: requiresExitPathPlan ? fallback.stopCondition : coherentStop,
      reviewDate: fallback.reviewDate,
      conditions: requiresExitPathPlan ? fallback.conditions : coherentConditions,
      experimentSteps: requiresExitPathPlan ? fallback.experimentSteps : coherentSteps,
      dissent: paymentDecision && !hasPaymentEvidence
        ? "如果目标用户暂时无法直接付款，可先验证可退订金或明确的预购承诺；口头兴趣不能替代交易信号。"
        : requiresExitPathPlan
          ? fallback.dissent
          : toText(parsed.dissent) || fallback.dissent,
      coreUnknown: caseFile.focusQuestion || caseFile.coreUnknown || `「${caseFile.reason || "当前判断"}」是否真的会转化为可观察行动？`,
      branches,
      evidences: paymentDecision && !hasPaymentEvidence
        ? []
        : evidences.length ? evidences : fallbackEvidence,
      warning: paymentDecision && !hasPaymentEvidence
        ? "付费意愿核验提示：本案目前没有可核对的实际购买或付款证据。下面的知乎笔记仅作背景线索；请先完成真实交易验证，不要仅据此休学或全职投入。"
        : requiresExitPathPlan
          ? "高成本决定保护：本案先核对现实差距、资源预算和可执行的退出路径；该模板不构成辞职或脱产建议。"
          : undefined,
      comparison: caseFile.mode === "compare" ? comparison : undefined,
    })
  } catch {
    return buildFallbackResponse(caseFile, insights, witnesses, messages, "裁决服务暂时异常，已保留完整行动模板。")
  }
}
