"use client"

import BrandIcon from "../brand-icon"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition, type FormEvent } from "react"
import { getDueReview, formatDate, type ReviewRecord } from "../review"
import Onboarding from "../onboarding"
import LiuKanshan from "../liu-kanshan"
import { CourtDrawing } from "../court-art"
import { clearJuryResults, markJuryStateVersion } from "../jury-state"

const DEMO_CASE = {
  mode: "single" as const,
  decision: "我想休学一年，全职做一款面向海外用户的 AI 工具",
  focusQuestion: "我能否先拿到真实付费，再决定要不要休学？",
  reason: "海外用户付费意愿更高，我也有独立开发能力",
  constraint: "最多能承受一年时间和 5 万元投入，不能接受无法复学",
  options: [] as string[],
  createdAt: new Date().toISOString(),
}

export default function StartPage() {
  const router = useRouter()
  const [entering, startTransition] = useTransition()
  const [question, setQuestion] = useState("")
  const [constraint, setConstraint] = useState("")
  const [error, setError] = useState("")
  const [dueReview, setDueReview] = useState<ReviewRecord | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDueReview(getDueReview()), 0)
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
    try {
      localStorage.setItem("jury_case", JSON.stringify({ ...caseFile, createdAt: new Date().toISOString() }))
      localStorage.setItem("jury_decision", caseFile.decision)
      localStorage.setItem("jury_reason", caseFile.reason)
      clearJuryResults()
      markJuryStateVersion()
    } catch {
      setError("浏览器暂时无法保存案卷，请检查是否允许站点存储。")
      return
    }
    startTransition(() => {
      router.push(`/hearing?case=${Date.now()}&ask=1`, { transitionTypes: ["nav-forward"] })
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
      {entering && <div className="court-page-turn" aria-hidden="true"><span>开庭</span></div>}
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
          <Onboarding onStartSample={startDemo} />
          <Link href="/case">其他玩法 <span aria-hidden="true">↗</span></Link>
        </nav>
      </header>

      <section className="entry-stage">
        <div className="entry-main">
          <h1>有件事，<br />拿不定主意？</h1>
          <p className="entry-lead">先写你最纠结的那一句。刘看山去找几段知乎上的亲身经历，陪你看看哪些能用在自己身上。</p>
          <form className="entry-form" onSubmit={submitQuestion}>
            <label htmlFor="entry-question">你最想弄清楚什么？</label>
            <textarea id="entry-question" rows={3} maxLength={300} value={question}
              aria-invalid={Boolean(error)} aria-describedby={error ? "entry-error" : undefined}
              placeholder="例如：我该先拿到付费客户，再考虑休学创业吗？"
              onChange={(event) => { setQuestion(event.target.value); setError("") }} />
            <details>
              <summary>补充我的条件（选填）</summary>
              <label className="sr-only" htmlFor="entry-constraint">时间、预算或底线</label>
              <input id="entry-constraint" value={constraint} maxLength={200} onChange={(event) => setConstraint(event.target.value)} placeholder="例如：每周只有周末可用，最多投入 5 万元" />
            </details>
            {error && <p id="entry-error" role="alert">{error}</p>}
            <button className="entry-submit" type="submit" disabled={entering}>
              {entering ? "正在打开案卷…" : "请看山一起看看"} <span aria-hidden="true">→</span>
            </button>
          </form>
        </div>

        <aside className="entry-example" aria-labelledby="entry-example-title">
          <div className="entry-court-art">
            <CourtDrawing />
            <LiuKanshan className="entry-host" />
            <span>刘看山 · 主持人</span>
          </div>
          <span className="entry-example-label">示例案卷</span>
          <h2 id="entry-example-title">先验证付费，再决定要不要休学？</h2>
          <dl>
            <div><dt>看山的批注</dt><dd>先用一个周末试着卖出去。有人说愿意买，和有人真的付了钱，中间还差一步。</dd></div>
            <div><dt>什么时候再想休学</dt><dd>等同类客户开始陆续付款，再拿实际收入和交付时间算一笔账。</dd></div>
          </dl>
          <button type="button" onClick={startDemo} disabled={entering}>用这个示例试一次 <span aria-hidden="true">→</span></button>
        </aside>
      </section>

      <footer className="entry-footer">
        <span>基于知乎公开回答 · 可回原文核对</span>
        <span>数字伙伴实验室</span>
      </footer>
    </main>
  )
}
