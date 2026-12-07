"use client"

import BrandIcon from "../brand-icon"
import ZhihuAccount from "./zhihu-account"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react"
import { getDueReview, formatDate, type ReviewRecord } from "../review"
import Onboarding from "../onboarding"
import LiuKanshan from "../liu-kanshan"
import { CourtDrawing } from "../court-art"
import { createJuryCase, juryCaseHref } from "../jury-state"
import WitnessAvatar from "../witness-avatars"

const DEMO_CASE = {
  mode: "single" as const,
  decision: "我想休学一年，全职做一款面向海外用户的 AI 工具",
  focusQuestion: "我能否先拿到真实付费，再决定要不要休学？",
  reason: "海外用户付费意愿更高，我也有独立开发能力",
  constraint: "最多能承受一年时间和 5 万元投入，不能接受无法复学",
  options: [] as string[],
  createdAt: new Date().toISOString(),
}

const PREVIEW_WITNESSES = [
  { index: 2, role: "经历核对" },
  { index: 1, role: "风险核对" },
  { index: 0, role: "反例核对" },
]

export default function StartPage() {
  const router = useRouter()
  const [entering, startTransition] = useTransition()
  const [question, setQuestion] = useState("")
  const [constraint, setConstraint] = useState("")
  const conditions = useRef<HTMLDetailsElement>(null)
  const [error, setError] = useState("")
  const [dueReview, setDueReview] = useState<ReviewRecord | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDueReview(getDueReview())
      try {
        const raw = sessionStorage.getItem("jury_home_oauth_draft")
        if (!raw) return
        sessionStorage.removeItem("jury_home_oauth_draft")
        const draft = JSON.parse(raw)
        if (typeof draft.question === "string") setQuestion(draft.question)
        if (typeof draft.constraint === "string") {
          setConstraint(draft.constraint)
          if (draft.constraint && conditions.current) conditions.current.open = true
        }
      } catch { /* The form also works without session storage. */ }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  const goClosing = () => {
    if (!dueReview) return
    startTransition(() => {
      router.push(`/closing?id=${dueReview.id}`)
    })
  }

  const openCase = (caseFile: typeof DEMO_CASE) => {
    if (entering) return
    let caseId: string
    try {
      caseId = createJuryCase(caseFile)
    } catch {
      setError("浏览器暂时无法保存案卷，请检查是否允许站点存储。")
      return
    }
    try { sessionStorage.removeItem("jury_home_oauth_draft") } catch { /* Optional draft. */ }
    startTransition(() => {
      router.push(juryCaseHref("/jury", caseId), { transitionTypes: ["nav-forward"] })
    })
  }

  const startDemo = () => openCase(DEMO_CASE)
  const submitQuestion = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = question.trim()
    if (!text) return setError("先写下你想弄清楚的问题。")
    openCase({ ...DEMO_CASE, decision: text, focusQuestion: text, reason: "", constraint: constraint.trim() })
  }

  return (
    <main className={`decision-entry ${entering ? "court-opening" : ""}`}>
      {entering && <div className="court-page-turn" aria-hidden="true"><span>立案</span></div>}
      {dueReview && (
        <div className="review-modal-backdrop" role="dialog" aria-modal="true" aria-label="14 天复盘提醒">
          <div className="review-modal">
            <div className="review-modal-gavel" aria-hidden="true">⚖</div>
            <span className="review-modal-kicker">14 DAYS LATER / 复盘提醒</span>
            <h2>你 14 天前的那个决定，<br />现在怎么样了？</h2>
            <div className="review-modal-decision">
              <span>当时的决定</span>
              <p>{dueReview.decision}</p>
            </div>
            <div className="review-modal-verdict">
              <span>当时的裁决</span>
              <p>{dueReview.verdict}</p>
            </div>
            <p className="review-modal-lead">别只凭印象回答。刘看山会把当时的裁决书翻出来，逐条对照实际结果，生成一份结案报告。</p>
            <div className="review-modal-actions">
              <button className="review-modal-done" type="button" onClick={goClosing}>进入结案 · 生成结案报告 →</button>
              <button className="review-modal-later" type="button" onClick={() => setDueReview(null)}>稍后再说</button>
            </div>
            <p className="review-modal-foot">约定于 {formatDate(dueReview.createdAt)} · 计划复盘 {formatDate(dueReview.reviewAt)}</p>
          </div>
        </div>
      )}
      <header className="entry-header">
        <div className="brand">
          <BrandIcon />
          <span>问定 <small>决策陪审团</small></span>
        </div>
        <nav className="entry-nav" aria-label="其他入口">
          <Link href="/case">其他玩法 <span aria-hidden="true">↗</span></Link>
          <Onboarding onStartSample={startDemo} />
          <ZhihuAccount saveDraft={() => {
            try {
              sessionStorage.setItem("jury_home_oauth_draft", JSON.stringify({ question, constraint }))
              return true
            } catch { return !question && !constraint }
          }} />
        </nav>
      </header>

      <section className="entry-stage">
        <div className="entry-main">
          <p className="entry-desk-label">立案台</p>
          <h1>有件事拿不定？<br /><em>请证人上场。</em></h1>
          <p className="entry-lead">写下一个拿不定的决定。刘看山请来相关的知乎经历，帮你看清现在怎样选、什么证据会改变判断。</p>
          <form className="entry-form" onSubmit={submitQuestion}>
            <label htmlFor="entry-question">你最想弄清楚什么？</label>
            <textarea id="entry-question" rows={3} maxLength={300} value={question}
              aria-invalid={Boolean(error)} aria-describedby={error ? "entry-error" : undefined}
              placeholder="例如：我想找一份好工作，要先考研还是先实习？"
              onChange={(event) => { setQuestion(event.target.value); setError("") }} />
            <details ref={conditions}>
              <summary>补充我的条件（选填）</summary>
              <label className="sr-only" htmlFor="entry-constraint">时间、预算或底线</label>
              <input id="entry-constraint" value={constraint} maxLength={200} onChange={(event) => setConstraint(event.target.value)} placeholder="例如：每周只有周末可用，最多投入 5 万元" />
            </details>
            {error && <p id="entry-error" role="alert">{error}</p>}
            <div className="entry-form-actions">
              <button className="entry-submit" type="submit" disabled={entering}>
                {entering ? "正在打开案卷…" : "立案，查看证人"} <span aria-hidden="true">→</span>
              </button>
              <button className="entry-demo-button" type="button" onClick={startDemo} disabled={entering}>用这个示例试一次</button>
            </div>
          </form>
          <ol className="entry-court-steps" aria-label="庭审流程">
            <li><strong>立案</strong><span>写下问题</span></li>
            <li><strong>对质</strong><span>查原文、提异议</span></li>
            <li><strong>裁决</strong><span>带走 7 天实验</span></li>
          </ol>
        </div>

        <aside className="entry-example" aria-labelledby="entry-example-title">
          <div className="entry-court-preview">
            <div className="entry-court-art">
              <CourtDrawing />
              <div aria-hidden="true"><LiuKanshan className="entry-host" /></div>
              <p className="entry-host-caption">刘看山主持</p>
            </div>
            <p className="entry-witness-label">证人席 <span>不同经历，同题作证</span></p>
            <ul className="entry-witness-seats" aria-label="示意证人视角">
              {PREVIEW_WITNESSES.map(({ index, role }) => (
                <li key={role}>
                  <span aria-hidden="true"><WitnessAvatar index={index} /></span>
                  <span>{role}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="entry-example-file">
            <span className="entry-example-label">示例案卷</span>
            <h2 id="entry-example-title">先验证付费，再决定要不要休学？</h2>
            <dl>
              <div><dt>AI 合议席 · 当前判断</dt><dd>先做一次付费试卖。口头说愿意买，还不足以支持休学。</dd></div>
              <div><dt>什么会改判</dt><dd>如果陆续有同类客户实际付款，再用收入和交付成本重算。</dd></div>
            </dl>
          </div>
        </aside>
      </section>

      <footer className="entry-footer">
        <span>基于知乎公开回答 · 可回原文核对</span>
        <span>数字伙伴实验室</span>
      </footer>
    </main>
  )
}
