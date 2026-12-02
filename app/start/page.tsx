"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import LiuKanshan from "../liu-kanshan"
import WitnessAvatar from "../witness-avatars"
import { getDueReview, completeReview, formatDate, type ReviewRecord } from "../review"

const DEMO_CASE = {
  mode: "single" as const,
  decision: "我想休学一年，全职做一款面向海外用户的 AI 工具",
  reason: "海外用户付费意愿更高，我也有独立开发能力",
  constraint: "最多能承受一年时间和 5 万元投入，不能接受无法复学",
  options: [] as string[],
  createdAt: new Date().toISOString(),
}

const WITNESS_ROLES = ["分析师", "实践者", "工程师"]

export default function StartPage() {
  const router = useRouter()
  const [entering, setEntering] = useState(false)
  const [dueReview, setDueReview] = useState<ReviewRecord | null>(null)
  const [reviewNote, setReviewNote] = useState("")

  useEffect(() => {
    const timer = window.setTimeout(() => setDueReview(getDueReview()), 0)
    return () => window.clearTimeout(timer)
  }, [])

  const finishReview = () => {
    if (!dueReview) return
    completeReview(dueReview.id, reviewNote.trim() || undefined)
    setDueReview(null)
    setReviewNote("")
  }

  const enterJury = () => {
    if (entering) return
    setEntering(true)
    window.setTimeout(() => {
      router.push("/case")
    }, 600)
  }

  const startDemo = () => {
    if (entering) return
    setEntering(true)
    localStorage.setItem("jury_case", JSON.stringify(DEMO_CASE))
    localStorage.setItem("jury_decision", DEMO_CASE.decision)
    localStorage.setItem("jury_reason", DEMO_CASE.reason)
    localStorage.removeItem("jury_verdict")
    localStorage.removeItem("jury_insights")
    localStorage.removeItem("jury_messages")
    localStorage.removeItem("jury_witnesses")
    localStorage.removeItem("jury_latest_round")
    localStorage.removeItem("jury_warning")
    localStorage.setItem("jury_asked", "0")
    router.push("/jury")
  }

  return (
    <main className="start-shell">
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
            <label className="review-modal-field">这 14 天，留下了什么证据？（选填）<textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} rows={3} placeholder="例如：接触了 5 位目标用户，3 位愿意付费；或：一次都没开始。" /></label>
            <div className="review-modal-actions">
              <button className="review-modal-done" type="button" onClick={finishReview}>完成复盘 · 收起提醒</button>
              <button className="review-modal-later" type="button" onClick={() => setDueReview(null)}>稍后再说</button>
            </div>
            <p className="review-modal-foot">约定于 {formatDate(dueReview.createdAt)} · 计划复盘 {formatDate(dueReview.reviewAt)}</p>
          </div>
        </div>
      )}
      <div className="start-glow" aria-hidden="true" />
      <header className="start-header">
        <div className="brand">
          <span className="brand-mark">决</span>
          <span>决策陪审团<small>DECISION JURY</small></span>
        </div>
        <span className="start-episode">庭审入口 · 三位证人已就位</span>
      </header>

      <section className="start-stage">
        <div className="start-copy">
          <div className="eyebrow"><span />不是替你决定，而是让决定经得起追问</div>
          <h1>先开庭，<br /><em>再决定。</em></h1>
          <p className="start-lead">把走过同样路的人请上证人席。三回合交叉质询之后，带走一份可以执行、可以复盘的行动裁决。</p>

          <button className={`enter-jury-btn ${entering ? "entering" : ""}`} type="button" onClick={enterJury} disabled={entering}>
            <span className="enter-icon">审</span>
            <span className="enter-label">{entering ? "正在准备庭审…" : "开始陪审"}</span>
            <b>→</b>
          </button>
          <button className="custom-case-link" type="button" onClick={startDemo} disabled={entering}>先跳过 · 直接体验演示案件 →</button>
        </div>

        <div className="start-visual">
          <div className="start-halo" aria-hidden="true" />
          <LiuKanshan pose="guide" className="start-mascot" />
          <div className="start-witnesses">
            {WITNESS_ROLES.map((role, index) => (
              <div className="start-witness" key={role} style={{ animationDelay: `${index * 0.18}s` }}>
                <WitnessAvatar index={index} />
                <span>证人 {index + 1} · {role}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="start-footer">
        <span>决策陪审团 · 让经验接受追问，让选择回到你手中</span>
        <span>公开回答重构角色，不冒充原作者，不构成专业建议</span>
      </footer>
    </main>
  )
}
