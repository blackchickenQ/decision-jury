"use client"

import BrandIcon from "../../brand-icon"

import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { Suspense, useState, startTransition } from "react"
import LiuKanshan from "../../liu-kanshan"
import { MODES, PRESETS, isValidMode, type Mode } from "../shared"
import { clearJuryResults, markJuryStateVersion } from "../../jury-state"

function CaseQuestionInner() {
  const params = useParams()
  const router = useRouter()
  const rawMode = params?.mode
  const mode: Mode = isValidMode(rawMode) ? rawMode : "single"
  const activeMode = MODES.find((item) => item.id === mode) ?? MODES[0]

  const [decision, setDecision] = useState("")
  const [focusQuestion, setFocusQuestion] = useState("")
  const [reason, setReason] = useState("")
  const [constraint, setConstraint] = useState("")
  const [options, setOptions] = useState(["", ""])
  const [error, setError] = useState("")

  const modePresets = PRESETS.filter((preset) => preset.mode === mode)

  const fillPreset = (preset: (typeof PRESETS)[number]) => {
    setDecision(preset.decision)
    setFocusQuestion(preset.focusQuestion ?? "")
    setReason(preset.reason)
    setConstraint(preset.constraint)
    setOptions(preset.options ?? ["", ""])
    setError("")
  }

  const openCase = () => {
    const caseFile = {
      mode,
      decision: decision.trim(),
      focusQuestion: focusQuestion.trim(),
      reason: reason.trim(),
      constraint: constraint.trim(),
      options: mode === "compare" ? options.map((item) => item.trim()) : [],
      createdAt: new Date().toISOString(),
    }
    localStorage.setItem("jury_case", JSON.stringify(caseFile))
    localStorage.setItem("jury_decision", caseFile.decision)
    localStorage.setItem("jury_reason", caseFile.reason)
    clearJuryResults()
    markJuryStateVersion()
    startTransition(() => {
      router.push(`/jury?case=${Date.now()}`)
    })
  }

  const handleSubmit = () => {
    if (!decision.trim()) {
      setError("先写下你正在犹豫的决定，或者点一个示例快速填入。")
      return
    }
    if (mode === "compare" && (!options[0].trim() || !options[1].trim())) {
      setError("二选一需要写清楚 A、B 两个选项。")
      return
    }
    openCase()
  }

  return (
    <main className="home-shell question-shell">
      <header className="site-header">
        <Link className="brand" href="/start" transitionTypes={["nav-back"]} aria-label="问定 · 决策陪审团首页">
          <BrandIcon />
          <span>问定 · 决策陪审团<small>DECISION JURY</small></span>
        </Link>
        <div className="header-meta"><span>知乎黑客松 S3</span><span>数字伙伴实验室</span></div>
      </header>

      <div className="question-dark-zone">
      <section className="home-hero question-hero">
        <div className="hero-story">
          <div className="eyebrow"><span />第二步 / 填写问题</div>
          <h1>把你的决定<br />交给证人席。<br /><em>{activeMode.name}</em></h1>
          <p className="hero-lead">{activeMode.description}。先写下你要做的选择；也可以告诉刘看山你最想知道什么，他会优先围绕这个问题找证据、给答案。</p>
          <div className="companion-note">
            <LiuKanshan pose="guide" />
            <div><strong>刘看山 · 证据引导员</strong><p>写得越具体，证人的反驳就越准。没想好可以直接点右侧示例。</p></div>
          </div>
          <Link className="question-back" href="/case" replace transitionTypes={["nav-back"]}>← 返回，换一种审理方式</Link>
        </div>

        <div className="case-intake-wrap">
          <div className="case-intake">
            <div className="file-heading">
            <div><span className="file-kicker">NEW CASE / 新建案件</span><h2>先写下你正在纠结的事</h2></div>
              <span className="file-number">№ 001</span>
            </div>

            <div className="mode-tag"><span>{activeMode.index}</span> 当前模式：{activeMode.name}</div>

            <label className="field-label" htmlFor="decision"><span>1</span>{activeMode.question}<small>必填</small></label>
            <textarea
              id="decision"
              value={decision}
              onChange={(event) => setDecision(event.target.value)}
              placeholder={mode === "premortem" ? "例如：我准备辞职，脱产半年备考" : "例如：我想休学一年，全职做一款出海 AI 工具"}
              rows={3}
            />

            {mode === "compare" && (
              <div className="option-grid">
                <label><span className="option-tag">A</span><input value={options[0]} onChange={(event) => setOptions([event.target.value, options[1]])} placeholder="第一个选项" /></label>
                <label><span className="option-tag">B</span><input value={options[1]} onChange={(event) => setOptions([options[0], event.target.value])} placeholder="第二个选项" /></label>
              </div>
            )}

            <label className="field-label" htmlFor="focus-question"><span>2</span>你最想先弄清楚什么？<small>选填，优先回答</small></label>
            <textarea
              id="focus-question"
              value={focusQuestion}
              onChange={(event) => setFocusQuestion(event.target.value)}
              placeholder={mode === "compare" ? "例如：大厂和初创，哪条路更适合我现在的目标？" : "例如：我该先验证多少真实付费用户，再决定要不要休学？"}
              rows={2}
              maxLength={120}
            />
            <p className="field-hint">写了就会优先回答；留空时，刘看山会根据你的决定帮你找关键问题。</p>

            <label className="field-label" htmlFor="reason"><span>3</span>{mode === "premortem" ? "你最担心哪里出问题？" : "你为什么倾向这么选？"}<small>选填，帮助理解你的想法</small></label>
            <textarea
              id="reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={mode === "premortem" ? "例如：最怕既没考上，又失去职业连续性" : "例如：我觉得海外用户更愿意为这类工具付费"}
              rows={2}
            />

            <label className="field-label" htmlFor="constraint"><span>4</span>你的底线或限制是什么？<small>选填</small></label>
            <input
              id="constraint"
              value={constraint}
              onChange={(event) => setConstraint(event.target.value)}
              placeholder="例如：最多投入一年和 5 万元，不能接受无法复学"
            />

            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="primary-cta" type="button" onClick={handleSubmit}><span>让刘看山开庭</span><b>→</b></button>
            <p className="intake-footnote">只写决定也能开始 · 想问的问题会优先进入审理 · 预计 3–5 分钟</p>
          </div>

          {modePresets.length > 0 && (
            <div className="preset-row">
              <span>没想好怎么写？试一个</span>
              <div>{modePresets.map((preset) => <button key={preset.label} type="button" onClick={() => fillPreset(preset)}>{preset.label}</button>)}</div>
            </div>
          )}
        </div>
      </section>
      </div>

      <footer className="site-footer"><span>问定 · 决策陪审团 · 让经验接受追问，让选择回到你手中</span><span>公开回答重构角色，不冒充原作者，不构成专业建议</span></footer>
    </main>
  )
}

export default function CaseQuestionPage() {
  return (
    <Suspense fallback={<main className="home-shell"><div className="case-loading">正在准备庭审…</div></main>}>
      <CaseQuestionInner />
    </Suspense>
  )
}
