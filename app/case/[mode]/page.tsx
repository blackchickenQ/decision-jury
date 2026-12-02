"use client"

import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { Suspense, useState } from "react"
import LiuKanshan from "../../liu-kanshan"
import { MODES, PRESETS, isValidMode, type Mode } from "../shared"

function CaseQuestionInner() {
  const params = useParams()
  const router = useRouter()
  const rawMode = params?.mode
  const mode: Mode = isValidMode(rawMode) ? rawMode : "single"
  const activeMode = MODES.find((item) => item.id === mode) ?? MODES[0]

  const [decision, setDecision] = useState("")
  const [reason, setReason] = useState("")
  const [constraint, setConstraint] = useState("")
  const [options, setOptions] = useState(["", ""])
  const [error, setError] = useState("")

  const modePresets = PRESETS.filter((preset) => preset.mode === mode)

  const fillPreset = (preset: (typeof PRESETS)[number]) => {
    setDecision(preset.decision)
    setReason(preset.reason)
    setConstraint(preset.constraint)
    setOptions(preset.options ?? ["", ""])
    setError("")
  }

  const openCase = () => {
    const caseFile = {
      mode,
      decision: decision.trim(),
      reason: reason.trim(),
      constraint: constraint.trim(),
      options: mode === "compare" ? options.map((item) => item.trim()) : [],
      createdAt: new Date().toISOString(),
    }
    localStorage.setItem("jury_case", JSON.stringify(caseFile))
    localStorage.setItem("jury_decision", caseFile.decision)
    localStorage.setItem("jury_reason", caseFile.reason)
    localStorage.removeItem("jury_verdict")
    localStorage.removeItem("jury_insights")
    localStorage.removeItem("jury_messages")
    localStorage.removeItem("jury_witnesses")
    localStorage.removeItem("jury_latest_round")
    localStorage.removeItem("jury_warning")
    localStorage.setItem("jury_asked", "0")
    router.push("/jury")
  }

  const handleSubmit = () => {
    if (!decision.trim()) {
      setError("先写下你正在犹豫的决定，或者点一个示例快速填入。")
      return
    }
    if (!reason.trim()) {
      setError(mode === "premortem" ? "再补一条你最怕失败毁在哪里，陪审团才知道该质疑什么。" : "再补一条你最依赖的成立理由，陪审团才知道该质疑什么。")
      return
    }
    if (mode === "compare" && (!options[0].trim() || !options[1].trim())) {
      setError("二选一需要写清楚 A、B 两个选项。")
      return
    }
    openCase()
  }

  return (
    <main className="home-shell">
      <header className="site-header">
        <Link className="brand" href="/start" aria-label="决策陪审团首页">
          <span className="brand-mark">决</span>
          <span>决策陪审团<small>DECISION JURY</small></span>
        </Link>
        <div className="header-meta"><span>知乎黑客松 S3</span><span>数字伙伴实验室</span></div>
      </header>

      <section className="home-hero question-hero">
        <div className="hero-story">
          <div className="eyebrow"><span />第二步 / 填写问题</div>
          <h1>把你的决定<br />交给证人席。<br /><em>{activeMode.name}</em></h1>
          <p className="hero-lead">{activeMode.description}。填完下面的问题，刘看山就会传唤三位证人开始对质。</p>
          <div className="companion-note">
            <LiuKanshan pose="guide" />
            <div><strong>刘看山 · 证据引导员</strong><p>写得越具体，证人的反驳就越准。没想好可以直接点右侧示例。</p></div>
          </div>
          <Link className="question-back" href="/case">← 返回，换一种审理方式</Link>
        </div>

        <div className="case-intake-wrap">
          <div className="case-intake">
            <div className="file-heading">
              <div><span className="file-kicker">NEW CASE / 新建案件</span><h2>今天，要审什么决定？</h2></div>
              <span className="file-number">№ 001</span>
            </div>

            <div className="mode-tag"><span>{activeMode.index}</span> 当前模式：{activeMode.name}</div>

            <label className="field-label" htmlFor="decision"><span>1</span>{activeMode.question}</label>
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

            <label className="field-label" htmlFor="reason"><span>2</span>{mode === "premortem" ? "如果失败，你最怕它毁在哪里？" : "你最依赖的成立理由是什么？"}<small>这是本次质询的靶子</small></label>
            <textarea
              id="reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={mode === "premortem" ? "例如：最怕既没考上，又失去职业连续性" : "例如：海外用户愿意付费，我也有独立开发能力"}
              rows={2}
            />

            <label className="field-label" htmlFor="constraint"><span>3</span>你的底线或限制是什么？<small>选填，但很重要</small></label>
            <input
              id="constraint"
              value={constraint}
              onChange={(event) => setConstraint(event.target.value)}
              placeholder="例如：最多投入一年和 5 万元，不能接受无法复学"
            />

            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="primary-cta" type="button" onClick={handleSubmit}><span>让刘看山开庭</span><b>→</b></button>
            <p className="intake-footnote">预计 3–5 分钟 · 证词保留原文链接 · 你可以随时提出异议</p>
          </div>

          {modePresets.length > 0 && (
            <div className="preset-row">
              <span>没想好怎么写？试一个</span>
              <div>{modePresets.map((preset) => <button key={preset.label} type="button" onClick={() => fillPreset(preset)}>{preset.label}</button>)}</div>
            </div>
          )}
        </div>
      </section>

      <footer className="site-footer"><span>决策陪审团 · 让经验接受追问，让选择回到你手中</span><span>公开回答重构角色，不冒充原作者，不构成专业建议</span></footer>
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
