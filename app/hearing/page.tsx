"use client"

import Link from "next/link"
import { Suspense, startTransition, useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import LiuKanshan from "../liu-kanshan"
import WitnessAvatar from "../witness-avatars"
import WitnessSpotlight from "../witness-spotlight"
import RoleAvatar from "../role-avatar"
import { clearJuryResults, ensureJuryStateVersion } from "../jury-state"
import Onboarding from "../onboarding"
import { motionDelay, motionScrollBehavior } from "../motion"

type Mode = "single" | "compare" | "premortem"
type CaseFile = {
  mode: Mode
  decision: string
  focusQuestion?: string
  reason: string
  constraint: string
  options: string[]
  coreUnknown?: string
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
  focusQuestion?: boolean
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
  synthesis?: boolean
  // 知乎直答反方检察官的发言
  prosecutor?: boolean
  // 当事人收藏证物的审查结论
  evidence?: boolean
}
type ObjectionReason = "环境变了" | "样本太小" | "和我情况不符"
const OBJECTION_REASONS: { id: ObjectionReason; icon: string; label: string; hint: string }[] = [
  { id: "环境变了", icon: "🌍", label: "环境变了", hint: "当时的前提，现在还成立吗？" },
  { id: "样本太小", icon: "📊", label: "样本太小", hint: "一两个案例，能推广到我吗？" },
  { id: "和我情况不符", icon: "🎯", label: "和我情况不符", hint: "我的条件和你不一样" },
]
type Insight = { text: string; witness: string; round: number; evidenceQuote?: string; kind?: "evidence" | "synthesis" }
type Strategy = "证据追问" | "适用性异议" | "行动追问"
type SynthesisData = {
  answer: string
}
type Focus = { coreUnknown: string; why: string; ignore: string[] }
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
  strategy: Strategy | "综合研判"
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
type ZhihuOAuthStatus = {
  configured: boolean
  callbackConfigured: boolean
  loginAvailable: boolean
  authorized: boolean
  expiresAt: string | null
  stateVerified: boolean | null
  error: { code: string; message: string } | null
}

const MODE_NAMES: Record<Mode, string> = { single: "单案对质", compare: "二选一", premortem: "事前验尸" }
const STRATEGIES: Strategy[] = ["证据追问", "适用性异议", "行动追问"]
const EMPTY_CASE: CaseFile = { mode: "single", decision: "", reason: "", constraint: "", options: [] }
const normalizeQuote = (text: string) =>
  text.replace(/[\s，。！？；：、""''（）()【】\[\]—\-…·,.!?;:]/g, "")
const formatSynthesis = (synthesis: SynthesisData) => synthesis.answer.trim()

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

function HearingPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const caseToken = searchParams.get("case") || ""
  const chatEnd = useRef<HTMLDivElement>(null)
  const requestController = useRef<AbortController | null>(null)
  const tempSequence = useRef(0)
  const [caseFile, setCaseFile] = useState<CaseFile>(EMPTY_CASE)
  const [messages, setMessages] = useState<Message[]>([])
  const [witnesses, setWitnesses] = useState<Witness[]>([])
  const [insights, setInsights] = useState<Insight[]>([])
  const [focus, setFocus] = useState<Focus | null>(null)
  const [latestRound, setLatestRound] = useState<RoundEvidence | null>(null)
  const [asked, setAsked] = useState(0)
  const [input, setInput] = useState("")
  const [strategy, setStrategy] = useState<Strategy>("证据追问")
  const [loading, setLoading] = useState(true)
  const [isTyping, setIsTyping] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [warning, setWarning] = useState("")
  const [error, setError] = useState("")
  const [searchHint, setSearchHint] = useState("")
  const [isSearchingWitnesses, setIsSearchingWitnesses] = useState(false)
  const [excludedWitnessUrls, setExcludedWitnessUrls] = useState<string[]>([])
  const [excludedWitnessAuthors, setExcludedWitnessAuthors] = useState<string[]>([])
  const [retryQuestion, setRetryQuestion] = useState<{ text: string; method: Strategy } | null>(null)
  const [notesOpen, setNotesOpen] = useState(false)
  const [notesClosing, setNotesClosing] = useState(false)
  // 证人发言时弹出的大幅动作立绘
  const [spotlight, setSpotlight] = useState<{ witnessIndex: number; name: string; role: string; tag: string } | null>(null)
  const [spotActive, setSpotActive] = useState(false)
  // 「我反对」弹层：针对某条证人发言发起
  const [objectionTarget, setObjectionTarget] = useState<{ messageIndex: number; witnessIndex: number; quote: string } | null>(null)
  const [objectionReason, setObjectionReason] = useState<ObjectionReason | null>(null)
  const [objectionNote, setObjectionNote] = useState("")
  const [objectionBusy, setObjectionBusy] = useState(false)
  // 知乎直答反方检察官
  const [prosecutorBusy, setProsecutorBusy] = useState(false)
  // 当事人收藏证物
  const [evidenceBusy, setEvidenceBusy] = useState(false)
  const [zhihuOAuthStatus, setZhihuOAuthStatus] = useState<ZhihuOAuthStatus | null>(null)
  const [oauthBusy, setOauthBusy] = useState(false)
  const evidenceAutoStarted = useRef(false)

  const notesFabRef = useRef<HTMLButtonElement>(null)
  const notesPanelRef = useRef<HTMLElement>(null)
  const notesCloseTimer = useRef<number | null>(null)
  const oauthResult = searchParams.get("oauth")
  const shouldAutoSubmitEvidence = oauthResult === "success" && searchParams.get("evidence") === "1"
  const oauthSessionLost = oauthResult === "success" && zhihuOAuthStatus?.authorized === false
  const oauthErrorMessage = oauthResult === "error"
    ? zhihuOAuthStatus?.error?.message || "知乎账号连接未完成，请重新尝试。"
    : oauthSessionLost ? "知乎授权已返回，但未能恢复连接，请重新授权后再提交收藏。" : ""

  useEffect(() => () => {
    if (notesCloseTimer.current) window.clearTimeout(notesCloseTimer.current)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const loadOAuthStatus = async () => {
      try {
        const response = await fetch("/api/zhihu/oauth/status", {
          cache: "no-store",
          signal: controller.signal,
        })
        if (!response.ok) return
        const data = await response.json() as ZhihuOAuthStatus
        if (!controller.signal.aborted) setZhihuOAuthStatus(data)
      } catch {
        // OAuth 状态失败不阻断正常庭审；点击证物时会再次尝试授权。
      }
    }
    void loadOAuthStatus()
    return () => controller.abort()
  }, [])

  const openNotes = () => {
    if (notesCloseTimer.current) {
      window.clearTimeout(notesCloseTimer.current)
      notesCloseTimer.current = null
    }
    setNotesClosing(false)
    setNotesOpen(true)
  }

  const closeNotes = () => {
    if (!notesOpen || notesClosing) return
    setNotesClosing(true)
    notesCloseTimer.current = window.setTimeout(() => {
      setNotesOpen(false)
      setNotesClosing(false)
      notesCloseTimer.current = null
      notesFabRef.current?.focus()
    }, 180)
  }

  const toggleNotes = () => {
    if (notesOpen) closeNotes()
    else openNotes()
  }

  useEffect(() => {
    if (!notesOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeNotes()
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (notesPanelRef.current?.contains(target) || notesFabRef.current?.contains(target)) return
      closeNotes()
    }
    document.addEventListener("keydown", handleKeyDown)
    document.addEventListener("mousedown", handlePointerDown)
    return () => {
      document.removeEventListener("keydown", handleKeyDown)
      document.removeEventListener("mousedown", handlePointerDown)
    }
    // closeNotes 只依赖 notesOpen/notesClosing 状态机，且在打开期间保持稳定语义。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notesOpen, notesClosing])

  useEffect(() => {
    let cancelled = false
    const initialize = window.setTimeout(() => {
    if (cancelled) return
    setLoading(true)
    setWitnesses([])
    setMessages([])
    setInsights([])
    setFocus(null)
    setLatestRound(null)
    setAsked(0)
    setError("")
    setWarning("")
    setIsTyping(false)
    setIsGenerating(false)
    setSearchHint("")
    setRetryQuestion(null)
    setExcludedWitnessUrls([])
    setExcludedWitnessAuthors([])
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
    ensureJuryStateVersion()

    try {
      const cachedWitnesses = JSON.parse(localStorage.getItem("jury_witnesses") || "[]")
      const cachedMessages = JSON.parse(localStorage.getItem("jury_messages") || "[]")
      const cachedInsights = JSON.parse(localStorage.getItem("jury_insights") || "[]")
      const cachedRound = JSON.parse(localStorage.getItem("jury_latest_round") || "null")
      const cachedFocus = JSON.parse(localStorage.getItem("jury_focus") || "null")
      const cachedExcludedUrls = JSON.parse(localStorage.getItem("jury_excluded_urls") || "[]")
      const cachedExcludedAuthors = JSON.parse(localStorage.getItem("jury_excluded_authors") || "[]")
      setExcludedWitnessUrls(Array.isArray(cachedExcludedUrls) ? cachedExcludedUrls : [])
      setExcludedWitnessAuthors(Array.isArray(cachedExcludedAuthors) ? cachedExcludedAuthors : [])
      if (cachedWitnesses.length && cachedMessages.length) {
        setWitnesses(cachedWitnesses)
        setMessages(cachedMessages)
        setInsights(cachedInsights)
        setFocus(cachedFocus)
        setLatestRound(cachedRound)
        setAsked(Number(localStorage.getItem("jury_asked") || 0))
        setWarning(localStorage.getItem("jury_warning") || "")
        setLoading(false)
        return
      }
    } catch {
      localStorage.removeItem("jury_messages")
    }

    const loadHearing = async () => {
      const requestOptions = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: currentCase.focusQuestion
            ? `${currentCase.decision.slice(0, 50)} ${currentCase.focusQuestion.slice(0, 50)}`.trim().slice(0, 100)
            : `${currentCase.decision} ${currentCase.reason}`.slice(0, 100),
          caseFile: currentCase,
        }),
      }
      const [searchResponse, focusResponse] = await Promise.all([
        fetch("/api/search", requestOptions),
        fetch("/api/focus", requestOptions),
      ])
      const data = await searchResponse.json()
      if (!searchResponse.ok) throw new Error(data.error || "证人传唤失败")
      const fetchedWitnesses = Array.isArray(data.witnesses) ? data.witnesses : []
      if (!fetchedWitnesses.length) throw new Error("没有找到可审理的证词，请换一个更具体的决定")
      const focusData = await focusResponse.json().catch(() => ({}))
      const resolvedFocus: Focus = focusData.focus || {
        coreUnknown: `「${currentCase.reason}」是否真的会转化为可观察的行动或付费？`,
        why: "先验证决定所依赖的关键判断，而不是继续收集泛泛的行业信息。",
        ignore: ["长期市场天花板", "没有行为证据的行业预测"],
      }
      setWitnesses(fetchedWitnesses)
      setFocus(resolvedFocus)
      setWarning([data.warning, focusData.warning].filter(Boolean).join(" "))
      setMessages([{
        role: "guide",
        text: currentCase.focusQuestion
          ? `你写的问题会先原样交给全部证人：${currentCase.focusQuestion}。点击上方「直接问这个问题并查看 AI 回答」，刘看山会汇总证词；之后再追问适用边界和下一步行动。`
          : `这次只审一个问题：${resolvedFocus.coreUnknown}。先完成找风险、拆边界、做实验三步；提问不设上限，之后仍可继续追问。`,
      }])
    }

    void loadHearing()
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "网络错误，请重试"))
      .finally(() => setLoading(false))
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(initialize)
      requestController.current?.abort()
      requestController.current = null
    }
  }, [caseToken, router])

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: motionScrollBehavior(), block: "nearest" })
  }, [messages, isTyping])

  useEffect(() => {
    if (loading || !caseFile.decision || !witnesses.length) return
    localStorage.setItem("jury_witnesses", JSON.stringify(witnesses))
    localStorage.setItem("jury_messages", JSON.stringify(messages.filter((message) => !message.thinking)))
    localStorage.setItem("jury_insights", JSON.stringify(insights))
    localStorage.setItem("jury_focus", JSON.stringify(focus))
    localStorage.setItem("jury_latest_round", JSON.stringify(latestRound))
    localStorage.setItem("jury_excluded_urls", JSON.stringify(excludedWitnessUrls))
    localStorage.setItem("jury_excluded_authors", JSON.stringify(excludedWitnessAuthors))
    localStorage.setItem("jury_asked", String(asked))
    localStorage.setItem("jury_warning", warning)
  }, [asked, caseFile.decision, excludedWitnessAuthors, excludedWitnessUrls, focus, insights, latestRound, loading, messages, warning, witnesses])

  const replaceWitnesses = async () => {
    if (isSearchingWitnesses) return
    requestController.current?.abort()
    requestController.current = null
    setIsTyping(false)
    setIsGenerating(false)
    const nextUrls = [...new Set([
      ...excludedWitnessUrls,
      ...witnesses.map((witness) => witness.sourceUrl || "").filter(Boolean),
    ])]
    const nextAuthors = [...new Set([
      ...excludedWitnessAuthors,
      ...witnesses.map((witness) => witness.tag).filter(Boolean),
    ])]
    setIsSearchingWitnesses(true)
    setError("")
    try {
      const query = `${caseFile.decision.slice(0, 45)} ${caseFile.focusQuestion?.slice(0, 35) || caseFile.reason.slice(0, 35)} ${searchHint.trim()}`.trim().slice(0, 100)
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          caseFile,
          excludeUrls: nextUrls,
          excludeAuthors: nextAuthors,
          allowDemoFill: false,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "暂时无法换一批证人")
      const nextWitnesses = Array.isArray(data.witnesses) ? data.witnesses : []
      if (nextWitnesses.length < 3) {
        setError(data.warning || "没有找到更多不同的作者。可以换一个更具体的经历关键词再试。")
        return
      }
      setExcludedWitnessUrls(nextUrls)
      setExcludedWitnessAuthors(nextAuthors)
      setWitnesses(nextWitnesses)
      setMessages([{
        role: "guide",
        text: `已换上一批新证人。本轮仍然只审：${focus?.coreUnknown || caseFile.reason}`,
      }])
      setInsights([])
      setLatestRound(null)
      setAsked(0)
      setSearchHint("")
      setWarning("")
      localStorage.removeItem("jury_verdict")
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "换证人失败，请稍后重试")
    } finally {
      setIsSearchingWitnesses(false)
    }
  }

  const requestSynthesis = async (
    text: string,
    signal?: AbortSignal,
    testimonies: { name: string; role?: string; reply: string; coverage: string; takeaway?: string }[] = [],
  ): Promise<SynthesisData | null> => {
    try {
      const response = await fetch("/api/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: text,
          caseFile: { ...caseFile, coreUnknown: focus?.coreUnknown || "" },
          witnesses,
          testimonies,
          history: messages.slice(-8),
        }),
        signal,
      })
      const data = await response.json()
      if (!response.ok || !data.synthesis) return null
      if (data.warning) setWarning(String(data.warning))
      return data.synthesis as SynthesisData
    } catch {
      return null
    }
  }

  const hasUsefulCoverage = (result: WitnessResult) => {
    const reply = result.data?.reply?.trim() || ""
    if (!reply || result.data?.coverage === "none") return false
    const noCoverage =
      /证词(未覆盖|中?没有|里?没有|不涉及)|没有相关经历|未覆盖这个问题/.test(reply.slice(0, 40)) ||
      (reply.length <= 60 && /(没有|无法|未)(回答|覆盖|涉及|提供|找到)|经历里没有|证词中?(没有|未)|不知道/.test(reply))
    return !noCoverage && !/^(这一点我的经历里没有答案|没有答案|无法回答|不知道)[。！\s]*$/.test(reply)
  }

  const sendQuestion = async (question: string, method: Strategy = strategy, isFocusQuestion = false) => {
    const text = question.trim()
    if (!text) return setError("先写一个具体问题。")
    if (!witnesses.length) return setError("证人尚未就位，请稍后重试。")
    if (isTyping || isGenerating) return setError("上一条回答仍在生成，请稍等或点击取消。")
    requestController.current?.abort()
    const controller = new AbortController()
    requestController.current = controller
    const nextAsked = asked + 1
    setInput("")
    setError("")
    setRetryQuestion(null)
    setMessages((previous) => [...previous, {
      role: "user",
      text: isFocusQuestion ? text : `【${method}】${text}`,
      focusQuestion: isFocusQuestion,
    }])
    setIsTyping(true)

    try {
      let results: WitnessResult[] = await Promise.all(witnesses.map(async (currentWitness, witnessIndex) => {
        try {
          const response = await fetch("/api/debate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              witness: currentWitness,
              userMessage: text,
              history: messages.slice(-12),
              caseFile: { ...caseFile, coreUnknown: focus?.coreUnknown || "" },
              strategy: method,
              round: nextAsked,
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
      if (controller.signal.aborted) return

      let expandedWitnessCount = 0
      if (!results.some(hasUsefulCoverage)) {
        const currentUrls = witnesses.map((witness) => witness.sourceUrl || "").filter(Boolean)
        const currentAuthors = witnesses.map((witness) => witness.tag).filter(Boolean)
        const expansion = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            query: `${caseFile.decision.slice(0, 45)} ${caseFile.focusQuestion?.slice(0, 30) || text}`.slice(0, 100),
            caseFile,
            excludeUrls: [...new Set([...excludedWitnessUrls, ...currentUrls])],
            excludeAuthors: [...new Set([...excludedWitnessAuthors, ...currentAuthors])],
            allowDemoFill: false,
          }),
        })
        const expansionData = await expansion.json().catch(() => ({}))
        const newWitnesses: Witness[] = expansion.ok && Array.isArray(expansionData.witnesses)
          ? expansionData.witnesses.slice(0, 3)
          : []
        if (newWitnesses.length) {
          const offset = witnesses.length
          const extraResults: WitnessResult[] = await Promise.all(newWitnesses.map(async (currentWitness, index) => {
            try {
              const response = await fetch("/api/debate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: controller.signal,
                body: JSON.stringify({
                  witness: currentWitness,
                  userMessage: text,
                  history: messages.slice(-12),
                  caseFile: { ...caseFile, coreUnknown: focus?.coreUnknown || "" },
                  strategy: method,
                  round: nextAsked,
                }),
              })
              const data = await response.json() as DebateData & { detail?: string; error?: string }
              if (!response.ok) throw new Error(data.detail || data.error || "增补证人对质失败")
              return { witness: currentWitness, witnessIndex: offset + index, data }
            } catch (reason: unknown) {
              return {
                witness: currentWitness,
                witnessIndex: offset + index,
                error: reason instanceof Error ? reason.message : "增补证人回应失败",
              }
            }
          }))
          if (controller.signal.aborted) return
          results = [...results, ...extraResults]
          expandedWitnessCount = newWitnesses.length
          setWitnesses((previous) => [...previous, ...newWitnesses])
          setExcludedWitnessUrls((previous) => [...new Set([...previous, ...currentUrls])])
          setExcludedWitnessAuthors((previous) => [...new Set([...previous, ...currentAuthors])])
          setMessages((previous) => [...previous, {
            role: "guide",
            text: `现有证人都没有覆盖这个问题，已自动增补 ${newWitnesses.length} 位不同作者继续追问。`,
          }])
        }
      }

      const suitable = results.filter(hasUsefulCoverage).sort((a, b) => {
        if (a.data?.coverage === b.data?.coverage) return a.witnessIndex - b.witnessIndex
        return a.data?.coverage === "direct" ? -1 : 1
      })
      const failed = results.filter((result) => result.error).length
      const synthesisPromise = requestSynthesis(
        text,
        controller.signal,
        results.map((result) => ({
          name: result.witness.name,
          role: result.witness.role,
          reply: result.data?.reply || result.error || "",
          coverage: result.data?.coverage || "none",
          takeaway: result.data?.takeaway,
        })),
      )
      const newInsights: Insight[] = []
      const priorQuotes = new Set(
        messages
          .map((message) => message.evidenceQuote?.trim())
          .filter((quote): quote is string => Boolean(quote))
          .map(normalizeQuote),
      )
      const suitableIndexes = new Set(suitable.map((result) => result.witnessIndex))
      const roundEvidence: RoundEvidence = {
        round: nextAsked,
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
        const totalWitnessCount = results.length
        const notCovered = Math.max(0, totalWitnessCount - suitable.length - failed)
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

          await motionDelay(520)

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
          }

          await motionDelay(140)
          setSpotActive(false)
        }

        const synthesis = await synthesisPromise
        if (controller.signal.aborted) return
        setMessages((previous) => [...previous, {
          role: "guide",
          text: newInsights.length
            ? `本轮已同题核对 ${totalWitnessCount} 位证人${expandedWitnessCount ? `（自动增补 ${expandedWitnessCount} 位）` : ""}，采纳 ${suitable.length} 份相关回应，其中 ${newInsights.length} 条形成新笔记${notCovered > 0 ? `，${notCovered} 位证人的经历未覆盖此问题` : ""}${failed > 0 ? `，${failed} 位回应失败` : ""}。只有新入卷证据会参与最终裁决。`
            : "本轮回应复用了已经入卷的原文，没有新增笔记；这回合已经计入进度。下一问请聚焦时间、成本、失败信号或适用边界，避免重复同一结论。",
          appearOrder: appearOrder++,
        }])
        if (synthesis) {
          setMessages((previous) => [...previous, {
            role: "guide",
            synthesis: true,
            who: "刘看山合议席",
            text: formatSynthesis(synthesis),
            appearOrder: appearOrder++,
          }])
          newInsights.push({
            text: synthesis.answer,
            witness: "刘看山合议席",
            round: nextAsked,
            kind: "synthesis",
          })
        }
        if (newInsights.length) setInsights((previous) => [...previous, ...newInsights])
        setAsked(nextAsked)
        const modelWarning = results.map((result) => result.data?.warning).filter(Boolean)[0]
        if (modelWarning) setWarning(modelWarning)
      } else {
        const synthesis = await synthesisPromise
        if (controller.signal.aborted) return
        const notice = failed === results.length
          ? "本轮证人接口暂时失败，已改由合议席基于现有案卷作答。"
          : `${results.length} 位证人都没有覆盖这个问题，已尝试自动增补搜索，下面由陪审团合议直接回答。`
        setMessages((previous) => [
          ...previous,
          { role: "guide", text: notice },
          ...(synthesis ? [{
            role: "guide" as const,
            synthesis: true,
            who: "刘看山合议席",
            text: formatSynthesis(synthesis),
          }] : []),
        ])
        if (synthesis) {
          setInsights((previous) => [...previous, {
            text: synthesis.answer,
            witness: "刘看山合议席",
            round: nextAsked,
            kind: "synthesis",
          }])
          setAsked(nextAsked)
        } else {
          setError("证人都没有覆盖这个问题，合议也暂时不可用，请稍后重试或换一个关键词。")
        }
        if (failed) {
          setRetryQuestion({ text, method })
          setError("部分证人回应失败；合议席已补做回答，也可以重试获取证词。")
        }
      }
    } catch (reason: unknown) {
      if (controller.signal.aborted) return
      setRetryQuestion({ text, method })
      setError(reason instanceof Error ? reason.message : "对质失败，请重试")
      setSpotActive(false)
      setMessages((previous) => [...previous, { role: "guide", text: "这次发问没有入卷，可以原样重试，或先换一个问题。" }])
    } finally {
      if (requestController.current === controller) {
        requestController.current = null
        setIsTyping(false)
      }
    }
  }

  const askGuide = async (question: string) => {
    const text = question.trim()
    if (!text) return setError("先写一个具体问题。")
    if (isTyping || isGenerating) return setError("上一条回答仍在生成，请稍等或点击取消。")
    requestController.current?.abort()
    const controller = new AbortController()
    requestController.current = controller
    const nextAsked = asked + 1
    setInput("")
    setError("")
    setMessages((previous) => [...previous, { role: "user", text: `【综合研判】${text}` }])
    setIsTyping(true)
    try {
      const synthesis = await requestSynthesis(text, controller.signal)
      if (!synthesis) throw new Error("合议席暂时不可用，请稍后重试")
      setLatestRound({
        round: nextAsked,
        question: text,
        strategy: "综合研判",
        items: witnesses.map((_, witnessIndex) => ({ witnessIndex, status: "none" })),
      })
      setMessages((previous) => [...previous, {
        role: "guide",
        synthesis: true,
        who: "刘看山合议席",
        text: formatSynthesis(synthesis),
      }])
      setInsights((previous) => [...previous, {
        text: synthesis.answer,
        witness: "刘看山合议席",
        round: nextAsked,
        kind: "synthesis",
      }])
      setAsked(nextAsked)
    } catch (reason: unknown) {
      if (controller.signal.aborted) return
      setError(reason instanceof Error ? reason.message : "合议失败，请稍后重试")
    } finally {
      if (requestController.current === controller) {
        requestController.current = null
        setIsTyping(false)
      }
    }
  }

  // 传唤反方检察官：知乎直答出最强反方意见，对冲确认偏误，不计入三回合
  const summonProsecutor = async () => {
    if (prosecutorBusy || evidenceBusy || isTyping || isGenerating) return
    setProsecutorBusy(true)
    setError("")
    setMessages((previous) => [...previous, { role: "guide", text: "已向知乎直答申请反方检察官出庭，正在起草反方意见……" }])
    try {
      const response = await fetch("/api/prosecutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseFile: { ...caseFile, coreUnknown: focus?.coreUnknown || "" },
          insights,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "反方检察官暂时无法出庭")
      setMessages((previous) => [...previous, {
        role: "guide",
        prosecutor: true,
        who: "反方检察官",
        text: `【反方意见】${data.counter}${data.probe ? `\n【检验动作】${data.probe}` : ""}`,
      }])
      setInsights((previous) => [...previous, {
        text: `反方意见：${String(data.counter).slice(0, 120)}`,
        witness: "反方检察官 · 知乎直答",
        round: asked,
        kind: "synthesis",
      }])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "反方检察官暂时无法出庭，请稍后再试")
    } finally {
      setProsecutorBusy(false)
    }
  }

  const startZhihuOAuth = () => {
    if (oauthBusy) return
    if (zhihuOAuthStatus && !zhihuOAuthStatus.configured) {
      setError(zhihuOAuthStatus.callbackConfigured
        ? "知乎 OAuth 的 App ID 或 App Key 尚未配置完整。"
        : "知乎 OAuth 回调尚未配置为公网 HTTPS 地址，请先完成部署配置。")
      return
    }
    if (zhihuOAuthStatus && !zhihuOAuthStatus.loginAvailable) {
      setError("本地页面只能预览。请在公网 HTTPS Demo 中连接知乎账号。")
      return
    }
    const params = new URLSearchParams(searchParams.toString())
    params.delete("oauth")
    params.delete("evidence")
    const query = params.toString()
    const returnTo = `${window.location.pathname}${query ? `?${query}` : ""}`
    setOauthBusy(true)
    // 服务端 OAuth 入口会继续跳转到知乎，必须离开 React 路由执行完整页面导航。
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/api/zhihu/oauth/start?returnTo=${encodeURIComponent(returnTo)}`)
  }

  const disconnectZhihu = async () => {
    if (oauthBusy || evidenceBusy) return
    setOauthBusy(true)
    try {
      const response = await fetch("/api/zhihu/oauth/logout", { method: "POST" })
      if (!response.ok) throw new Error("断开知乎连接失败，请稍后重试")
      setZhihuOAuthStatus((previous) => previous ? {
        ...previous,
        authorized: false,
        expiresAt: null,
        stateVerified: null,
        error: null,
      } : previous)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "断开知乎连接失败")
    } finally {
      setOauthBusy(false)
    }
  }

  // 提交当事人收藏证物：仅读取当前 OAuth 用户授权的近期公开收藏，不计入三回合
  const submitEvidence = async () => {
    if (evidenceBusy || prosecutorBusy || isTyping || isGenerating) return
    if (!zhihuOAuthStatus?.authorized) {
      startZhihuOAuth()
      return
    }
    setEvidenceBusy(true)
    setError("")
    setMessages((previous) => [...previous, {
      role: "guide",
      text: "正在读取你授权的近期公开收藏，并逐条核对与本案相关的立场……",
    }])
    try {
      const response = await fetch("/api/evidence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseFile }),
      })
      const data = await response.json().catch(() => ({}))
      if (response.status === 401 && data.oauthRequired) {
        setZhihuOAuthStatus((previous) => previous ? {
          ...previous,
          authorized: false,
          expiresAt: null,
          error: { code: "TOKEN_EXPIRED", message: String(data.error || "知乎登录已失效，请重新连接") },
        } : previous)
        setEvidenceBusy(false)
        setError(`${data.error || "知乎登录已失效"} 请重新连接知乎后再试。`)
        return
      }
      if (!response.ok) throw new Error(data.error || "证物核对暂时失败")
      const detail = Array.isArray(data.items) && data.items.length
        ? `\n【相关证物】${data.items.map((item: { title?: string; stance?: string }) => `《${String(item.title).slice(0, 30)}》（${item.stance}）`).join("；")}`
        : ""
      setMessages((previous) => [...previous, {
        role: "guide",
        evidence: true,
        who: "证物审查",
        text: `${data.biasSummary}${detail}`,
      }])
      if (data.relevantCount > 0) {
        setInsights((previous) => [...previous, {
          text: `【证物】${String(data.biasSummary).slice(0, 160)}`,
          witness: "证物审查员 · 当事人收藏",
          round: asked,
          kind: "synthesis",
        }])
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "证物核对暂时失败，请稍后再试")
    } finally {
      setEvidenceBusy(false)
    }
  }

  useEffect(() => {
    if (!shouldAutoSubmitEvidence || evidenceAutoStarted.current) return
    if (loading || !caseFile.decision || !zhihuOAuthStatus?.authorized) return
    if (evidenceBusy || prosecutorBusy || isTyping || isGenerating) return
    const params = new URLSearchParams(searchParams.toString())
    params.delete("oauth")
    params.delete("evidence")
    const query = params.toString()
    const timer = window.setTimeout(() => {
      evidenceAutoStarted.current = true
      void submitEvidence()
      router.replace(`${window.location.pathname}${query ? `?${query}` : ""}`)
    }, 0)
    return () => window.clearTimeout(timer)
    // 授权回到庭审页后只自动执行一次；后续提交由用户主动触发。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldAutoSubmitEvidence, loading, caseFile.decision, zhihuOAuthStatus?.authorized, evidenceBusy, prosecutorBusy, isTyping, isGenerating])

  const cancelCurrentRequest = () => {
    requestController.current?.abort()
    requestController.current = null
    setIsTyping(false)
    setError("本轮生成已取消，可以重新发问。")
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
      const tempId = `objection-think-${++tempSequence.current}`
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
      await motionDelay(520)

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

      await motionDelay(180)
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
        body: JSON.stringify({
          caseFile: { ...caseFile, coreUnknown: focus?.coreUnknown || "" },
          decision: caseFile.decision,
          messages,
          witnesses,
          insights,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "裁决生成失败")
      localStorage.setItem("jury_verdict", JSON.stringify(data))
      startTransition(() => {
        router.push(`/verdict?case=${Date.now()}`)
      })
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "生成裁决失败，请重试")
      setIsGenerating(false)
    }
  }

  const changeDecision = () => {
    clearJuryResults()
    startTransition(() => {
      router.replace("/case")
    })
  }

  const hints = getHints(caseFile.mode)
  const currentRound = asked + 1
  const taskIndex = asked % 3
  const taskLabels = ["找死因", "拆边界", "做实验"]
  const guideText = asked >= 3
    ? `核心三问已完成，已入卷 ${insights.length} 条记录。你仍可以继续追问，新证据会持续入卷；随时可以生成实验卡。`
    : asked > 0
      ? `已完成 ${asked} 个问题，当前入卷 ${insights.length} 条记录。下一问建议聚焦「${taskLabels[taskIndex]}」。`
      : "每个问题都会询问全部证人。我会只保留相关回应，并整理成能用于裁决的笔记。"

  return (
    <main className="jury-shell jury-page-enter hearing-shell">
      <Onboarding />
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
        <Link className="brand" href="/start" transitionTypes={["nav-back"]}><span className="brand-mark">问</span><span>问定 · 决策陪审团<small>HEARING ROOM</small></span></Link>
        <div className="hearing-status"><span className="live-dot" />{MODE_NAMES[caseFile.mode]}审理中</div>
        <button className="text-link exit-link" type="button" onClick={changeDecision}>修改决定</button>
      </header>

      <section className="case-strip">
        <div><span>本案决定</span><strong>{caseFile.decision || "正在读取案卷……"}</strong></div>
        {caseFile.reason && <div className="case-reason"><span>你目前的想法</span><p>{caseFile.reason}</p></div>}
        {caseFile.options?.length === 2 && <div className="case-options"><span>A</span>{caseFile.options[0]}<span>B</span>{caseFile.options[1]}</div>}
      </section>

      {!loading && focus && (
        <section className="focus-panel">
          <div>
            <span>{caseFile.focusQuestion ? "你最想先弄清楚的问题" : "本轮只审一个问题"}</span>
            <h2>{focus.coreUnknown}</h2>
            <p>{focus.why}</p>
            {caseFile.focusQuestion && (
              <button
                className="focus-ask-button"
                type="button"
                disabled={isTyping || isGenerating || isSearchingWitnesses}
                onClick={() => void sendQuestion(caseFile.focusQuestion || focus.coreUnknown, "证据追问", true)}
              >
                直接问这个问题并查看 AI 回答 →
              </button>
            )}
            {caseFile.focusQuestion && <small className="focus-ask-note">原问题会交给全部证人；答复会标出证词原文和证据不足之处。</small>}
          </div>
          <details>
            <summary>本轮暂不讨论</summary>
            <ul>{focus.ignore.map((item) => <li key={item}>{item}</li>)}</ul>
          </details>
        </section>
      )}

      {warning && <div className="notice-bar"><strong>审理提示</strong>{warning}</div>}
      {(error || oauthErrorMessage) && (
        <div className="error-bar" role="alert">
          <span>{error || oauthErrorMessage}</span>
          <div>
            {retryQuestion && !oauthErrorMessage && <button className="retry-button" type="button" onClick={() => void sendQuestion(retryQuestion.text, retryQuestion.method)}>重试本轮</button>}
            <button
              type="button"
              onClick={() => {
                setError("")
                if (oauthErrorMessage) {
                  const params = new URLSearchParams(searchParams.toString())
                  params.delete("oauth")
                  params.delete("evidence")
                  const query = params.toString()
                  router.replace(`${window.location.pathname}${query ? `?${query}` : ""}`)
                }
              }}
            >
              知道了
            </button>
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
          <aside className="hearing-witness-rail" aria-label="出庭证人">
            <div className="hearing-witness-heading">
              <span>WITNESS RECORD</span>
              <h2>证人席</h2>
              <p>{witnesses.length} 位证人 · 同题作答</p>
            </div>
            <div className="hearing-witness-list">
              {witnesses.map((witness, index) => (
                <article className="hearing-witness-slip" key={`${witness.name}-${index}`}>
                  <WitnessAvatar index={index} />
                  <div>
                    <span>证词 {String(index + 1).padStart(2, "0")}</span>
                    <strong>{witness.name}</strong>
                    <p>{witness.role || "经历核对"}</p>
                  </div>
                </article>
              ))}
            </div>
          </aside>
          <section className="hearing-panel">
            <div className="hearing-panel-head">
              <div><span>第 {currentRound} 问{asked >= 3 ? " · 核心三问已完成，可继续追问" : ""}</span><h2>{witnesses.length} 位证人共同回答，合议席给出结论</h2></div>
              <button type="button" onClick={fillApplicabilityQuestion} disabled={isTyping}>质疑适用性</button>
            </div>
            <details className="witness-refine hearing-witness-refine">
              <summary>这些经历不是我想要的？换一批</summary>
              <p>补充更想看的经历类型，例如“失败”“成本”“获客”或“转行”。</p>
              <div>
                <input
                  value={searchHint}
                  onChange={(event) => setSearchHint(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") void replaceWitnesses() }}
                  placeholder="例如：真正亏过钱的人"
                  disabled={isSearchingWitnesses}
                />
                <button type="button" disabled={isSearchingWitnesses} onClick={() => void replaceWitnesses()}>
                  {isSearchingWitnesses ? "寻找中…" : "换一批"}
                </button>
              </div>
            </details>

            <div className="chat-stream">
              {messages.filter((message) => !message.note).map((message, index) => {
                const isObjectionReply = message.role === "witness" && message.objection && !message.thinking
                const canObject = message.role === "witness" && !message.thinking && !message.objection && !isTyping && !isGenerating && !objectionBusy
                const collapsedWitness = message.role === "witness" && !message.objection && (message.coverage === "partial" || message.duplicate)
                const bubble = (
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
                          ) : message.role === "user" ? (
                            <span className="message-who user-question-who">你 · {message.focusQuestion ? "你最想知道的问题" : "本轮追问"}</span>
                          ) : message.objection ? (
                            <span className="message-who">你 · 当庭反对</span>
                          ) : message.prosecutor ? (
                            <span className="message-who prosecutor-who">反方检察官 · 知乎直答 · 不代表证人立场</span>
                          ) : message.evidence ? (
                            <span className="message-who evidence-who">证物审查 · 当事人收藏</span>
                          ) : message.synthesis ? (
                            <span className="message-who">AI 合议席 · 回答你的问题（推理，不代表知乎作者）</span>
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
                )
                if (collapsedWitness) {
                  return (
                    <details key={index} className="message-row witness reasoning-fold">
                      <summary>
                        <span>{message.who} · 部分相关</span>
                        <small>{message.duplicate ? "重复引用 · 查看" : "查看证词与推理"}</small>
                      </summary>
                      <div className="reasoning-body">
                        <WitnessAvatar index={message.witnessIndex ?? 0} className="chat-avatar" />
                        {bubble}
                      </div>
                    </details>
                  )
                }
                return (
                  <div
                    key={index}
                    className={`message-row ${message.role} ${message.note ? "note" : ""} ${message.objection ? "objection" : ""} ${message.synthesis ? "synthesis" : ""} ${message.appearOrder !== undefined ? "message-enter" : ""}`}
                  >
                    {message.role === "guide" && (
                      <RoleAvatar
                        kind={message.synthesis ? "synthesis" : message.prosecutor ? "prosecutor" : message.evidence ? "evidence" : message.note ? "note" : "guide"}
                        className="guide-avatar"
                      />
                    )}
                    {message.role === "witness" && <WitnessAvatar index={message.witnessIndex ?? 0} className="chat-avatar" />}
                    {bubble}
                  </div>
                )
              })}
              {isTyping && (
                <div className="message-row witness"><div className="message-bubble typing"><span className="message-who">刘看山正在请 {witnesses.length} 位证人依次发言…</span><div><i /><i /><i /></div></div></div>
              )}
              <div ref={chatEnd} />
            </div>

            <div className="question-workbench">
              <div className="round-task-card">
                <div><span>本轮任务 · {taskLabels[taskIndex]}（第 {currentRound} 问）</span><p>{witnesses.length} 位证人同题作答，答完后合议席直接给出结论。提问不设上限，核心三问之后仍可继续追问。</p></div>
                <button type="button" disabled={isTyping || isGenerating || isSearchingWitnesses} onClick={() => { setStrategy(STRATEGIES[taskIndex]); void sendQuestion(hints[taskIndex], STRATEGIES[taskIndex]) }}>
                  {STRATEGIES[taskIndex]}
                </button>
                <strong>{hints[taskIndex]}</strong>
              </div>
              <div className="court-actions">
                <div className={`oauth-evidence-status ${zhihuOAuthStatus?.authorized ? "connected" : ""}`}>
                  <i aria-hidden="true" />
                  <span>
                    {oauthBusy
                      ? "正在核对知乎连接状态……"
                      : zhihuOAuthStatus?.authorized
                        ? zhihuOAuthStatus.stateVerified === false
                          ? "已连接知乎 · 平台未返回 state，本次仅适合黑客松联调"
                          : "已连接知乎账号 · 仅读取近期公开收藏"
                        : zhihuOAuthStatus && !zhihuOAuthStatus.configured
                          ? "OAuth 配置尚未完成"
                          : zhihuOAuthStatus?.loginAvailable
                            ? "尚未连接知乎 · 授权后可读取你自己的收藏"
                            : "在公网 HTTPS Demo 中连接知乎"}
                  </span>
                  {zhihuOAuthStatus?.authorized && (
                    <button
                      className="oauth-disconnect"
                      type="button"
                      disabled={oauthBusy || evidenceBusy}
                      onClick={() => void disconnectZhihu()}
                    >
                      断开
                    </button>
                  )}
                </div>
                <button type="button" onClick={() => void summonProsecutor()} disabled={prosecutorBusy || evidenceBusy || isTyping || isGenerating}>
                  {prosecutorBusy ? "反方检察官起草中…" : "⚖ 传唤反方检察官"}
                </button>
                <button
                  type="button"
                  onClick={() => void submitEvidence()}
                  disabled={prosecutorBusy || evidenceBusy || oauthBusy || isTyping || isGenerating}
                >
                  {evidenceBusy
                    ? "正在读取你授权的收藏…"
                    : oauthBusy
                      ? "正在前往知乎授权…"
                      : zhihuOAuthStatus?.authorized
                        ? "📦 提交我的收藏证物"
                        : "连接知乎并提交收藏证物"}
                </button>
                <small>收藏证物只读取你授权的近期公开收藏；OAuth 凭证仅保存在本站后端内存，不计入提问轮次。</small>
              </div>
              <div className="question-input">
                <textarea
                  rows={1}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault()
                      void sendQuestion(input, strategy)
                    }
                  }}
                  placeholder="也可以换成你自己的具体问题……提问不设上限"
                  disabled={isTyping || isGenerating || isSearchingWitnesses}
                  aria-label="向证人提问"
                />
                <div className="question-input-actions">
                  <button className="witness-answer-button" type="button" onClick={() => void sendQuestion(input, strategy)} disabled={!input.trim() || isTyping || isGenerating || isSearchingWitnesses}>问证人</button>
                  <button className="guide-answer-button" type="button" onClick={() => void askGuide(input)} disabled={!input.trim() || isTyping || isGenerating || isSearchingWitnesses}>问看山</button>
                </div>
              </div>
              <p className="answer-channel-note">每轮证人回答后都会自动生成合议；“问看山”可直接追问证词之外的判断。</p>
              {isTyping && <button className="cancel-request workbench-cancel" type="button" onClick={cancelCurrentRequest}>取消本轮生成</button>}
              <div className="hearing-verdict">
                <button className="verdict-cta" type="button" disabled={!asked || isGenerating || isTyping} onClick={() => void handleVerdict()}>
                  {isGenerating ? "刘看山正在合议……" : `生成 7 天实验卡（已问 ${asked} 问）→`}
                </button>
                <p className="notes-footnote">建议先完成核心三问；之后可继续追问，也可以随时生成实验卡。</p>
              </div>
            </div>
          </section>

        </div>

        {/* 刘看山悬浮窗：点击展开看山笔记 */}
        <button
          ref={notesFabRef}
          className={`notes-fab ${notesOpen ? "open" : ""}`}
          type="button"
          onClick={toggleNotes}
          aria-label={notesOpen ? "收起看山笔记" : "展开看山笔记"}
          aria-expanded={notesOpen}
          aria-controls="notes-float-panel"
        >
          <span className="notes-fab-mascot"><LiuKanshan pose={notesOpen ? "verdict" : "guide"} /></span>
          <span className="notes-fab-label">看山笔记</span>
          <b className="notes-fab-count">{insights.length}</b>
        </button>

        {notesOpen && (
          <aside
            id="notes-float-panel"
            ref={notesPanelRef}
            className={`notes-float-panel ${notesClosing ? "closing" : ""}`}
            aria-live="polite"
            aria-label="看山笔记"
          >
            <div className="notes-float-head">
              <div><span>ROUND NOTES</span><h2>看山笔记</h2></div>
              <button type="button" onClick={closeNotes} aria-label="关闭">×</button>
            </div>
            <div className="notes-float-body">
              <div className="judge-companion"><LiuKanshan pose={asked >= 3 ? "verdict" : "guide"} /><div><span>刘看山 · 证据引导员</span><p>{guideText}</p></div></div>
              <div className="round-progress">
                {[0, 1, 2].map((index) => <div key={index} className={index < Math.min(asked, 3) ? "done" : ""}><span>{index < Math.min(asked, 3) ? "✓" : index + 1}</span><p>{["找死因", "拆边界", "做实验"][index]}</p></div>)}
              </div>
              {asked > 3 && <p className="round-progress-extra">核心三问之外已追问 {asked - 3} 问，证据持续入卷，不设上限。</p>}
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
                  <p className="round-evidence-note">重复引用会被标出，且不会重复进入看山笔记；提问不设上限，回合按实际提问数计算。</p>
                </section>
              )}
              <div className="notes-heading"><span>看山笔记</span><b>{insights.length} 条入卷</b></div>
              <div className="insight-list">
                {!insights.length && <div className="empty-notes">每一轮回答都会被压缩成一条可用于裁决的证据，不再让对话散掉。</div>}
                {insights.map((insight, index) => <div className={`insight-card ${insight.kind === "synthesis" ? "synthesis-note" : ""}`} key={`${insight.round}-${index}`}><span>{insight.kind === "synthesis" ? "合议" : "事实"} {String(index + 1).padStart(2, "0")} · {insight.witness}</span><p>{insight.text}</p></div>)}
              </div>
            </div>
          </aside>
        )}
        </>
      )}
    </main>
  )
}

export default function HearingPage() {
  return (
    <Suspense fallback={<main className="jury-shell"><section className="summoning-panel"><div><h1>正在打开询问室…</h1></div></section></main>}>
      <HearingPageContent />
    </Suspense>
  )
}
