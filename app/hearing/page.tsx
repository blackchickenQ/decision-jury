"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import LiuKanshan from "../liu-kanshan"
import WitnessAvatar from "../witness-avatars"
import WitnessSpotlight from "../witness-spotlight"

type Mode = "single" | "compare" | "premortem"
type CaseFile = {
  mode: Mode
  decision: string
  reason: string
  constraint: string
  options: string[]
}
type Witness = {
  name: string
  tag: string
  quote: string
  content?: string
  sourceUrl?: string
  title?: string
  role?: string
  isDemo?: boolean
}
type Message = {
  role: "user" | "witness" | "guide"
  text: string
  who?: string
  witnessIndex?: number
  note?: boolean
  coverage?: "direct" | "partial"
  evidenceQuote?: string
  duplicate?: boolean
  appearOrder?: number
  thinking?: boolean
  tempId?: string
  // 「我反对」交互：反对者消息 + 证人回应消息
  objection?: boolean
  objectionReason?: ObjectionReason
  inBoundary?: boolean
}
type ObjectionReason = "环境变了" | "样本太小" | "和我情况不符"
const OBJECTION_REASONS: { id: ObjectionReason; icon: string; label: string; hint: string }[] = [
  { id: "环境变了", icon: "🌍", label: "环境变了", hint: "当时的前提，现在还成立吗？" },
  { id: "样本太小", icon: "📊", label: "样本太小", hint: "一两个案例，能推广到我吗？" },
  { id: "和我情况不符", icon: "🎯", label: "和我情况不符", hint: "我的条件和你不一样" },
]
type Insight = { text: string; witness: string; round: number; evidenceQuote?: string }
type Strategy = "证据追问" | "适用性异议" | "行动追问"
type RoundEvidenceItem = {
  witnessIndex: number
  status: "direct" | "partial" | "none" | "failed"
  quote?: string
  takeaway?: string
  duplicate?: boolean
}
type RoundEvidence = {
  round: number
  question: string
  strategy: Strategy
  items: RoundEvidenceItem[]
}
type DebateData = {
  reply?: string
  takeaway?: string
  coverage?: "direct" | "partial" | "none"
  evidenceQuote?: string
  warning?: string
}
type WitnessResult = {
  witness: Witness
  witnessIndex: number
  data?: DebateData
  error?: string
}

const MODE_NAMES: Record<Mode, string> = { single: "单案对质", compare: "二选一", premortem: "事前验尸" }
const STRATEGIES: Strategy[] = ["证据追问", "适用性异议", "行动追问"]
const EMPTY_CASE: CaseFile = { mode: "single", decision: "", reason: "", constraint: "", options: [] }
const normalizeQuote = (text: string) =>
  text.replace(/[\s，。！？；：、""''（）()【】\[\]—\-…·,.!?;:]/g, "")

function getHints(mode: Mode) {
  if (mode === "compare") {
    return [
      "这段经历更支持 A 还是 B？判断依据是什么？",
      "什么条件出现后，你会反过来支持另一个选项？",
      "我能做一个什么低成本试验来比较 A 和 B？",
    ]
  }
  if (mode === "premortem") {
    return [
      "假设一年后失败了，这段经历能指出哪种最可能的死因？",
      "失败之前，通常会出现哪些可以被观察到的早期信号？",
      "现在做哪件事，能最早排除这个死因？",
    ]
  }
  return [
    "你的经历中，哪个事实最能说明这个决定的关键风险？",
    "我的情况与你的经历有哪些差异？哪些结论不能照搬？",
    "如果要验证你的判断，我最小可以先做哪一步？",
  ]
}

export default function JuryPage() {
  const router = useRouter()
  const chatEnd = useRef<HTMLDivElement>(null)
  const [caseFile, setCaseFile] = useState<CaseFile>(EMPTY_CASE)
  const [messages, setMessages] = useState<Message[]>([])
  const [witnesses, setWitnesses] = useState<Witness[]>([])
  const [insights, setInsights] = useState<Insight[]>([])
  const [latestRound, setLatestRound] = useState<RoundEvidence | null>(null)
  const [asked, setAsked] = useState(0)
  const [input, setInput] = useState("")
  const [strategy, setStrategy] = useState<Strategy>("证据追问")
  const [loading, setLoading] = useState(true)
  const [isTyping, setIsTyping] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [warning, setWarning] = useState("")
  const [error, setError] = useState("")
  const [retryQuestion, setRetryQuestion] = useState<{ text: string; method: Strategy } | null>(null)
  const [notesOpen, setNotesOpen] = useState(false)
  // 证人发言时弹出的大幅动作立绘
  const [spotlight, setSpotlight] = useState<{ witnessIndex: number; name: string; role: string; tag: string } | null>(null)
  const [spotActive, setSpotActive] = useState(false)
  // 「我反对」弹层：针对某条证人发言发起
  const [objectionTarget, setObjectionTarget] = useState<{ messageIndex: number; witnessIndex: number; quote: string } | null>(null)
  const [objectionReason, setObjectionReason] = useState<ObjectionReason | null>(null)
  const [objectionNote, setObjectionNote] = useState("")
  const [objectionBusy, setObjectionBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    const initialize = window.setTimeout(() => {
    if (cancelled) return
    let currentCase = EMPTY_CASE
    try {
      const rawCase = localStorage.getItem("jury_case")
      if (rawCase) currentCase = { ...EMPTY_CASE, ...JSON.parse(rawCase) }
      else {
        const decision = localStorage.getItem("jury_decision") || ""
        currentCase = { ...EMPTY_CASE, decision, reason: localStorage.getItem("jury_reason") || "" }
      }
    } catch {
      router.replace("/start")
      return
    }

    if (!currentCase.decision) {
      router.replace("/start")
      return
    }
    setCaseFile(currentCase)

    try {
      const cachedWitnesses = JSON.parse(localStorage.getItem("jury_witnesses") || "[]")
      const cachedMessages = JSON.parse(localStorage.getItem("jury_messages") || "[]")
      const cachedInsights = JSON.parse(localStorage.getItem("jury_insights") || "[]")
      const cachedRound = JSON.parse(localStorage.getItem("jury_latest_round") || "null")
      if (cachedWitnesses.length && cachedMessages.length) {
        setWitnesses(cachedWitnesses)
        setMessages(cachedMessages)
        setInsights(cachedInsights)
        setLatestRound(cachedRound)
        setAsked(Number(localStorage.getItem("jury_asked") || 0))
        setWarning(localStorage.getItem("jury_warning") || "")
        setLoading(false)
        return
      }
    } catch {
      localStorage.removeItem("jury_messages")
    }

    fetch("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: currentCase.decision, caseFile: currentCase }),
    })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || "证人传唤失败")
        const fetchedWitnesses = Array.isArray(data.witnesses) ? data.witnesses : []
        if (!fetchedWitnesses.length) throw new Error("没有找到可审理的证词，请换一个更具体的决定")
        setWitnesses(fetchedWitnesses)
        setWarning(data.warning || "")
        const opening = currentCase.mode === "compare"
          ? "A、B 两个选项都已入卷。别急着选边，先问清每段经历支持什么、又在什么条件下会反转。"
          : currentCase.mode === "premortem"
            ? "现在假设这个决定已经失败。我们不安慰当事人，只找死因、早期信号和还能补救的动作。"
            : "三位证人已经到席。每个问题都会同题交给所有证人，只把相关回答整理入卷；不知道怎么问，就点我推荐的问题。"
        setMessages([{ role: "guide", text: opening }])
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "网络错误，请重试"))
      .finally(() => setLoading(false))
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(initialize)
    }
  }, [router])

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [messages, isTyping])

  useEffect(() => {
    if (loading || !caseFile.decision || !witnesses.length) return
    localStorage.setItem("jury_witnesses", JSON.stringify(witnesses))
    localStorage.setItem("jury_messages", JSON.stringify(messages.filter((message) => !message.thinking)))
    localStorage.setItem("jury_insights", JSON.stringify(insights))
    localStorage.setItem("jury_latest_round", JSON.stringify(latestRound))
    localStorage.setItem("jury_asked", String(asked))
    localStorage.setItem("jury_warning", warning)
  }, [asked, caseFile.decision, insights, latestRound, loading, messages, warning, witnesses])

  const sendQuestion = async (question: string, method: Strategy = strategy) => {
    const text = question.trim()
    if (!text || !witnesses.length || asked >= 3 || isTyping || isGenerating) return
    const nextAsked = asked + 1
    setInput("")
    setError("")
    setRetryQuestion(null)
    setMessages((previous) => [...previous, { role: "user", text: `【${method}】${text}` }])
    setIsTyping(true)

    try {
      const results: WitnessResult[] = await Promise.all(witnesses.map(async (currentWitness, witnessIndex) => {
        try {
          const response = await fetch("/api/debate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              witness: currentWitness,
              userMessage: text,
              history: messages.slice(-12),
              caseFile,
              strategy: method,
              round: Math.min(nextAsked, 3),
            }),
          })
          const data = await response.json() as DebateData & { detail?: string; error?: string }
          if (!response.ok) throw new Error(data.detail || data.error || "对质暂时失败")
          return { witness: currentWitness, witnessIndex, data }
        } catch (reason: unknown) {
          return {
            witness: currentWitness,
            witnessIndex,
            error: reason instanceof Error ? reason.message : "回应失败",
          }
        }
      }))

      const noCoverage = (reply: string) =>
        /证词(未覆盖|中?没有|里?没有|不涉及)|没有相关经历|未覆盖这个问题/.test(reply.slice(0, 40)) ||
        (reply.length <= 60 && /(没有|无法|未)(回答|覆盖|涉及|提供|找到)|经历里没有|证词中?(没有|未)|不知道/.test(reply))
      const suitable = results.filter((result) => {
        const reply = result.data?.reply?.trim() || ""
        if (!reply || result.data?.coverage === "none" || noCoverage(reply)) return false
        return !/^(这一点我的经历里没有答案|没有答案|无法回答|不知道)[。！\s]*$/.test(reply)
      }).sort((a, b) => {
        if (a.data?.coverage === b.data?.coverage) return a.witnessIndex - b.witnessIndex
        return a.data?.coverage === "direct" ? -1 : 1
      })
      const failed = results.filter((result) => result.error).length
      const newInsights: Insight[] = []
      const priorQuotes = new Set(
        messages
          .map((message) => message.evidenceQuote?.trim())
          .filter((quote): quote is string => Boolean(quote))
          .map(normalizeQuote),
      )
      const suitableIndexes = new Set(suitable.map((result) => result.witnessIndex))
      const roundEvidence: RoundEvidence = {
        round: Math.min(nextAsked, 3),
        question: text,
        strategy: method,
        items: results.map((result) => {
          if (result.error || !result.data) {
            return { witnessIndex: result.witnessIndex, status: "failed" }
          }
          const data = result.data
          if (!suitableIndexes.has(result.witnessIndex)) {
            return { witnessIndex: result.witnessIndex, status: "none", quote: data.evidenceQuote }
          }
          const quote = data.evidenceQuote?.trim()
          return {
            witnessIndex: result.witnessIndex,
            status: data.coverage === "direct" ? "direct" : "partial",
            quote,
            takeaway: data.takeaway,
            duplicate: Boolean(quote && priorQuotes.has(normalizeQuote(quote))),
          }
        }),
      }
      setLatestRound(roundEvidence)

      if (suitable.length) {
        const notCovered = Math.max(0, witnesses.length - suitable.length - failed)
        let appearOrder = 0

        for (const result of suitable) {
          const data = result.data as DebateData
          const takeaway = data.takeaway || "这条经历只能作为局部证据，仍需结合你的限制条件判断。"
          const quote = data.evidenceQuote?.trim()
          const duplicate = Boolean(quote && priorQuotes.has(normalizeQuote(quote)))
          const tempId = `thinking-${nextAsked}-${result.witnessIndex}`

          // 证人上台：弹出大幅动作立绘
          setSpotlight({
            witnessIndex: result.witnessIndex,
            name: result.witness.name,
            role: result.witness.role || "证人",
            tag: result.witness.tag || "",
          })
          setSpotActive(true)
          setMessages((previous) => [...previous, {
            role: "witness",
            text: "正在回想那段经历……",
            who: result.witness.name,
            witnessIndex: result.witnessIndex,
            thinking: true,
            tempId,
          }])

          await new Promise((resolve) => window.setTimeout(resolve, 1200))

          setMessages((previous) => previous.map((message) => message.tempId === tempId
            ? {
                role: "witness",
                text: data.reply || "",
                who: result.witness.name,
                witnessIndex: result.witnessIndex,
                coverage: data.coverage === "direct" ? "direct" : "partial",
                evidenceQuote: data.evidenceQuote,
                duplicate,
                appearOrder: appearOrder++,
              }
            : message))

          if (!duplicate) {
            newInsights.push({ text: takeaway, witness: result.witness.name, round: nextAsked, evidenceQuote: data.evidenceQuote })
            await new Promise((resolve) => window.setTimeout(resolve, 650))
            setMessages((previous) => [...previous, { role: "guide", text: `${result.witness.name}：${takeaway}`, note: true, appearOrder: appearOrder++ }])
          }

          await new Promise((resolve) => window.setTimeout(resolve, 450))
          setSpotActive(false)
        }

        setMessages((previous) => [...previous, {
          role: "guide",
          text: newInsights.length
            ? `本轮已同题核对 ${witnesses.length} 位证人，采纳 ${suitable.length} 份相关回应，其中 ${newInsights.length} 条形成新笔记${notCovered > 0 ? `，${notCovered} 位证人的经历未覆盖此问题` : ""}${failed > 0 ? `，${failed} 位回应失败` : ""}。只有新入卷证据会参与最终裁决。`
            : "本轮回应复用了已经入卷的原文，没有新增笔记；这回合已经计入进度。下一问请聚焦时间、成本、失败信号或适用边界，避免重复同一结论。",
          appearOrder: appearOrder++,
        }])
        if (newInsights.length) setInsights((previous) => [...previous, ...newInsights])
        setAsked(nextAsked)
        const modelWarning = results.map((result) => result.data?.warning).filter(Boolean)[0]
        if (modelWarning) setWarning(modelWarning)
      } else {
        const notice = failed === witnesses.length
          ? "本轮证人回应均失败，问题没有计入回合。请稍后原样重试。"
          : `${witnesses.length} 位证人的经历都没有覆盖这个问题，因此没有强行生成回答，本轮也不计入回合。可以换成更贴近证词经历的问题。`
        setMessages((previous) => [...previous, { role: "guide", text: notice }])
        if (failed) {
          setRetryQuestion({ text, method })
          setError("部分或全部证人回应失败，可以重试本轮；已经成功的回应会被保留。")
        }
      }
    } catch (reason: unknown) {
      setRetryQuestion({ text, method })
      setError(reason instanceof Error ? reason.message : "对质失败，请重试")
      setSpotActive(false)
      setMessages((previous) => [...previous, { role: "guide", text: "这次发问没有入卷，可以原样重试，或先换一个问题。" }])
    } finally {
      setIsTyping(false)
    }
  }

  const fillApplicabilityQuestion = () => {
    setStrategy("适用性异议")
    setInput("我认为这些经历未必适用于我，因为我的情况是 ")
  }

  const openObjection = (messageIndex: number, message: Message) => {
    if (isTyping || isGenerating || objectionBusy) return
    const witnessIndex = message.witnessIndex ?? 0
    setObjectionTarget({
      messageIndex,
      witnessIndex,
      quote: message.evidenceQuote || message.text,
    })
    setObjectionReason(null)
    setObjectionNote("")
  }

  const closeObjection = () => {
    if (objectionBusy) return
    setObjectionTarget(null)
    setObjectionReason(null)
    setObjectionNote("")
  }

  const submitObjection = async () => {
    if (!objectionTarget || !objectionReason || objectionBusy) return
    const target = objectionTarget
    const reason = objectionReason
    const note = objectionNote.trim()
    const witness = witnesses[target.witnessIndex]
    if (!witness) return

    setObjectionBusy(true)
    // 用户反对的气泡先入流
    setMessages((previous) => [...previous, {
      role: "user",
      text: `我反对（${reason}）${note ? `：${note}` : "。"}`,
      objection: true,
      objectionReason: reason,
    }])
    closeObjectionAllowBusy()

    try {
      const response = await fetch("/api/objection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          witness,
          reason,
          userNote: note,
          caseFile,
          history: messages.slice(-8),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || data.error || "反对回应失败")

      // 证人先「翻找当时的前提」，再给出回应
      const tempId = `objection-think-${Date.now()}`
      setSpotlight({
        witnessIndex: target.witnessIndex,
        name: witness.name,
        role: witness.role || "证人",
        tag: witness.tag || "",
      })
      setSpotActive(true)
      setMessages((previous) => [...previous, {
        role: "witness",
        text: "我在回想那段经历的前提……",
        who: witness.name,
        witnessIndex: target.witnessIndex,
        objection: true,
        thinking: true,
        tempId,
      }])
      await new Promise((resolve) => window.setTimeout(resolve, 1300))

      const covered = data.coverage !== "none"
      setMessages((previous) => previous.map((message) => message.tempId === tempId
        ? {
            role: "witness",
            text: data.reply || "这个我没法判断。",
            who: witness.name,
            witnessIndex: target.witnessIndex,
            objection: true,
            objectionReason: reason,
            inBoundary: Boolean(data.inBoundary),
            evidenceQuote: data.evidenceQuote,
            coverage: data.coverage === "direct" ? "direct" : "partial",
          }
        : message))

      await new Promise((resolve) => window.setTimeout(resolve, 900))
      setSpotActive(false)

      // 只有正面回应（有 boundary 依据）才记入案卷，不计入三回合
      if (covered && data.takeaway) {
        setInsights((previous) => [...previous, {
          text: `【${reason}·反对】${data.takeaway}`,
          witness: witness.name,
          round: asked,
          evidenceQuote: data.evidenceQuote,
        }])
      }
    } catch (reason2: unknown) {
      setError(reason2 instanceof Error ? reason2.message : "反对回应失败，请重试")
      setSpotActive(false)
      setMessages((previous) => [...previous, {
        role: "guide",
        text: "这次反对没有拿到回应，可以换个证人再试。",
      }])
    } finally {
      setObjectionBusy(false)
    }
  }

  // 关闭弹层但保留 busy（提交时立即收起弹层，等回应结束再解锁）
  const closeObjectionAllowBusy = () => {
    setObjectionTarget(null)
    setObjectionReason(null)
    setObjectionNote("")
  }

  const handleVerdict = async () => {
    if (!asked || isGenerating || isTyping) return
    setIsGenerating(true)
    setError("")
    try {
      const response = await fetch("/api/verdict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseFile, decision: caseFile.decision, messages, witnesses, insights }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "裁决生成失败")
      localStorage.setItem("jury_verdict", JSON.stringify(data))
      router.push("/verdict")
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "生成裁决失败，请重试")
      setIsGenerating(false)
    }
  }

  const hints = getHints(caseFile.mode)
  const currentRound = Math.min(asked + 1, 3)
  const guideText = asked >= 3
    ? "三回合已经完成。现在不该继续堆信息，该把证据变成行动阈值了。"
    : asked > 0
      ? `已完成 ${asked} 回合，采纳 ${insights.length} 条证据。下一回合，试着换一种质询策略。`
      : "每个问题都会询问全部证人。我会只保留相关回应，并整理成能用于裁决的笔记。"

  return (
    <main className="jury-shell jury-page-enter hearing-shell">
      {objectionTarget && (
        <div className="objection-overlay" role="dialog" aria-modal="true" aria-label="提出反对" onClick={closeObjection}>
          <div className="objection-modal" onClick={(event) => event.stopPropagation()}>
            <div className="objection-modal-top">
              <span className="objection-kicker">OBJECTION · 当庭反对</span>
              <button type="button" className="objection-close" onClick={closeObjection} disabled={objectionBusy} aria-label="关闭">×</button>
            </div>
            <h2>我反对</h2>
            <p className="objection-sub">你正在质疑 <b>{witnesses[objectionTarget.witnessIndex]?.name || "这位证人"}</b> 的证词。选择你的理由，证人会用自己经历里的适用边界来回应。</p>
            <div className="objection-quote">「{objectionTarget.quote}」</div>
            <div className="objection-reasons">
              {OBJECTION_REASONS.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`objection-reason ${objectionReason === item.id ? "selected" : ""}`}
                  onClick={() => setObjectionReason(item.id)}
                  disabled={objectionBusy}
                >
                  <span className="objection-reason-icon">{item.icon}</span>
                  <strong>{item.label}</strong>
                  <small>{item.hint}</small>
                </button>
              ))}
            </div>
            <label className="objection-note">
              <span>补充你的情况（选填，会让回应更贴合你）</span>
              <textarea
                value={objectionNote}
                onChange={(event) => setObjectionNote(event.target.value)}
                placeholder="例如：我这里没有当时的渠道红利 / 我只有一个人的时间……"
                maxLength={200}
                disabled={objectionBusy}
              />
            </label>
            <div className="objection-actions">
              <button type="button" className="objection-cancel" onClick={closeObjection} disabled={objectionBusy}>算了</button>
              <button type="button" className="objection-submit" onClick={() => void submitObjection()} disabled={!objectionReason || objectionBusy}>
                {objectionBusy ? "证人正在回想……" : "敲槌反对 →"}
              </button>
            </div>
            <p className="objection-footnote">证人只能用自己的证词回应；没有依据时会直接说「这个我没法判断」，不会编造前提，也不会替你下结论。</p>
          </div>
        </div>
      )}
      <header className="jury-header">
        <Link className="brand" href="/start"><span className="brand-mark">决</span><span>决策陪审团<small>HEARING ROOM</small></span></Link>
        <div className="hearing-status"><span className="live-dot" />{MODE_NAMES[caseFile.mode]}审理中</div>
        <Link className="text-link" href="/start">退出本案</Link>
      </header>

      <section className="case-strip">
        <div><span>本案决定</span><strong>{caseFile.decision || "正在读取案卷……"}</strong></div>
        <div className="case-reason"><span>待检验的核心理由</span><p>{caseFile.reason || "未填写"}</p></div>
        {caseFile.options?.length === 2 && <div className="case-options"><span>A</span>{caseFile.options[0]}<span>B</span>{caseFile.options[1]}</div>}
      </section>

      {warning && <div className="notice-bar"><strong>审理提示</strong>{warning}</div>}
      {error && (
        <div className="error-bar" role="alert">
          <span>{error}</span>
          <div>
            {retryQuestion && <button className="retry-button" type="button" onClick={() => void sendQuestion(retryQuestion.text, retryQuestion.method)}>重试本轮</button>}
            <button type="button" onClick={() => setError("")}>知道了</button>
          </div>
        </div>
      )}

      {loading ? (
        <section className="summoning-panel">
          <LiuKanshan pose="thinking" />
          <div><span className="file-kicker">SUMMONING WITNESSES</span><h1>刘看山正在传唤证人</h1><p>寻找与「{caseFile.decision}」相关的知乎真实经历，并把原文装订进案卷。</p><div className="loading-line"><span /></div></div>
        </section>
      ) : (
        <>
        {spotlight && (
          <WitnessSpotlight
            witnessIndex={spotlight.witnessIndex}
            name={spotlight.name}
            role={spotlight.role}
            tag={spotlight.tag}
            active={spotActive}
          />
        )}
        <div className="jury-layout hearing-layout">
          <section className="hearing-panel">
            <div className="hearing-panel-head">
              <div><span>ROUND {currentRound} / 3</span><h2>同题交叉质询 · {witnesses.length} 位证人</h2></div>
              <button type="button" onClick={fillApplicabilityQuestion} disabled={isTyping}>质疑适用性</button>
            </div>

            <div className="chat-stream">
              {messages.map((message, index) => {
                const isObjectionReply = message.role === "witness" && message.objection && !message.thinking
                const canObject = message.role === "witness" && !message.thinking && !message.objection && !isTyping && !isGenerating && !objectionBusy
                return (
                  <div
                    key={index}
                    className={`message-row ${message.role} ${message.note ? "note" : ""} ${message.objection ? "objection" : ""} ${message.appearOrder !== undefined ? "message-enter" : ""}`}
                  >
                    {message.role === "guide" && <div className="guide-avatar">{message.note ? "笔" : "刘"}</div>}
                    {message.role === "witness" && <WitnessAvatar index={message.witnessIndex ?? 0} className="chat-avatar" />}
                    <div className={`message-bubble ${message.thinking ? "thinking" : ""} ${isObjectionReply ? "objection-reply" : ""}`}>
                      {message.thinking ? (
                        <>
                          <span className="message-who">{message.who} · 正在思考</span>
                          <div className="thinking-dots"><i /><i /><i /></div>
                        </>
                      ) : (
                        <>
                          {isObjectionReply ? (
                            <span className="message-who objection-who">
                              {message.who} · 回应你的「{message.objectionReason}」
                              <em className={message.inBoundary ? "in-boundary" : "out-boundary"}>{message.inBoundary ? "有适用边界" : "无边界依据"}</em>
                            </span>
                          ) : message.role === "witness" ? (
                            <span className="message-who">{message.who} · {message.coverage === "direct" ? "直接相关" : "部分相关"}{message.duplicate ? " · 重复引用，不计新笔记" : ""}</span>
                          ) : message.objection ? (
                            <span className="message-who">你 · 当庭反对</span>
                          ) : (
                            <span className="message-who">{message.note ? "刘看山的看山笔记" : "刘看山 · 主持"}</span>
                          )}
                          <p>{message.text}</p>
                          {message.evidenceQuote && (
                            <blockquote className="evidence-quote">证词原文：「{message.evidenceQuote}」</blockquote>
                          )}
                          {message.role === "witness" && message.witnessIndex !== undefined && witnesses[message.witnessIndex]?.sourceUrl && !witnesses[message.witnessIndex]?.isDemo && (
                            <a href={witnesses[message.witnessIndex]?.sourceUrl} target="_blank" rel="noreferrer">核对这段知乎原文 ↗</a>
                          )}
                          {canObject && (
                            <button className="object-trigger" type="button" onClick={() => openObjection(index, message)}>
                              <span>⚖</span> 我反对
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
              {isTyping && (
                <div className="message-row witness"><div className="message-bubble typing"><span className="message-who">刘看山正在请 {witnesses.length} 位证人依次发言…</span><div><i /><i /><i /></div></div></div>
              )}
              <div ref={chatEnd} />
            </div>

            <div className="question-workbench">
              <div className="guide-questions"><span>刘看山推荐这样问（将询问全部证人）</span><div>{hints.map((hint, index) => <button type="button" key={hint} disabled={isTyping || asked >= 3} onClick={() => { setStrategy(STRATEGIES[index]); void sendQuestion(hint, STRATEGIES[index]) }}>{hint}</button>)}</div></div>
              <div className="strategy-tabs">{STRATEGIES.map((item) => <button type="button" key={item} className={strategy === item ? "active" : ""} onClick={() => setStrategy(item)}>{item}</button>)}</div>
              <div className="question-input">
                <input
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") void sendQuestion(input) }}
                  placeholder={asked >= 3 ? "三回合已完成，请生成行动裁决" : `以「${strategy}」向全部 ${witnesses.length} 位证人发问……`}
                  disabled={isTyping || isGenerating || asked >= 3}
                />
                <button type="button" onClick={() => void sendQuestion(input)} disabled={!input.trim() || isTyping || isGenerating || asked >= 3}>发问</button>
              </div>
              <button className="ask-for-me" type="button" disabled={isTyping || asked >= 3} onClick={() => { const index = asked % 3; setStrategy(STRATEGIES[index]); void sendQuestion(hints[index], STRATEGIES[index]) }}>不知道怎么问？让刘看山替我追问</button>
              <div className="hearing-verdict">
                <button className="verdict-cta" type="button" disabled={!asked || isGenerating || isTyping} onClick={() => void handleVerdict()}>
                  {isGenerating ? "刘看山正在合议……" : asked >= 3 ? "出具行动裁决 →" : `提前合议（已问 ${asked}/3）→`}
                </button>
                <p className="notes-footnote">建议完成三回合；证据足够时也可提前裁决。</p>
              </div>
            </div>
          </section>

        </div>

        {/* 刘看山悬浮窗：点击展开看山笔记 */}
        <button
          className={`notes-fab ${notesOpen ? "open" : ""}`}
          type="button"
          onClick={() => setNotesOpen((previous) => !previous)}
          aria-label={notesOpen ? "收起看山笔记" : "展开看山笔记"}
          aria-expanded={notesOpen}
        >
          <span className="notes-fab-mascot"><LiuKanshan pose={notesOpen ? "verdict" : "guide"} /></span>
          <span className="notes-fab-label">看山笔记</span>
          <b className="notes-fab-count">{insights.length}</b>
        </button>

        {notesOpen && (
          <aside className="notes-float-panel" aria-live="polite">
            <div className="notes-float-head">
              <div><span>ROUND NOTES</span><h2>看山笔记</h2></div>
              <button type="button" onClick={() => setNotesOpen(false)} aria-label="关闭">×</button>
            </div>
            <div className="notes-float-body">
              <div className="judge-companion"><LiuKanshan pose={asked >= 3 ? "verdict" : "guide"} /><div><span>刘看山 · 证据引导员</span><p>{guideText}</p></div></div>
              <div className="round-progress">
                {[0, 1, 2].map((index) => <div key={index} className={index < asked ? "done" : index === asked ? "current" : ""}><span>{index < asked ? "✓" : index + 1}</span><p>{["核对事实", "挑战边界", "形成行动"][index]}</p></div>)}
              </div>
              {latestRound && (
                <section className="round-evidence">
                  <div className="round-evidence-head">
                    <div><span>本轮证据对照</span><strong>第 {latestRound.round} 回合</strong></div>
                    <small>{latestRound.strategy}</small>
                  </div>
                  <p className="round-evidence-question">{latestRound.question}</p>
                  <div className="round-evidence-list">
                    {latestRound.items.map((item) => {
                      const witness = witnesses[item.witnessIndex]
                      if (!witness) return null
                      const statusLabel = item.status === "direct" ? "直接相关" : item.status === "partial" ? "部分相关" : item.status === "failed" ? "本轮失败" : "未覆盖"
                      return (
                        <article className={`round-evidence-card ${item.status}`} key={`${latestRound.round}-${item.witnessIndex}`}>
                          <div><strong>{witness.name}</strong><span>{witness.role || "经历核对"} · {statusLabel}</span></div>
                          <p>{item.quote ? `「${item.quote}」` : item.status === "none" ? "这句证词里没有能回答本问题的经历。" : "本席暂时没有拿到可用回应。"}</p>
                          <footer>{item.duplicate && <em>重复引用</em>}{witness.sourceUrl && !witness.isDemo && <a href={witness.sourceUrl} target="_blank" rel="noreferrer">原文 ↗</a>}</footer>
                        </article>
                      )
                    })}
                  </div>
                  <p className="round-evidence-note">重复引用会被标出，且不会重复进入看山笔记；三回合仍按你实际提问次数计算。</p>
                </section>
              )}
              <div className="notes-heading"><span>看山笔记</span><b>{insights.length} 条入卷</b></div>
              <div className="insight-list">
                {!insights.length && <div className="empty-notes">每一轮回答都会被压缩成一条可用于裁决的证据，不再让对话散掉。</div>}
                {insights.map((insight, index) => <div className="insight-card" key={`${insight.round}-${index}`}><span>证据 {String(index + 1).padStart(2, "0")} · {insight.witness}</span><p>{insight.text}</p></div>)}
              </div>
            </div>
          </aside>
        )}
        </>
      )}
    </main>
  )
}
