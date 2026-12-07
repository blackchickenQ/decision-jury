"use client"

import BrandIcon from "../brand-icon"

import Link from "next/link"
import { Suspense, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import LiuKanshan from "../liu-kanshan"
import ExportArticle from "../export-article"
import { getReviewById, getDueReview, completeReview, formatDate, type ReviewRecord, type ClosingReport } from "../review"
import { juryCaseStorage } from "../jury-state"

type Branch = "pass" | "mixed" | "fail"
const BRANCHES: { id: Branch; label: string; hint: string; tone: string }[] = [
  { id: "pass", label: "达到通过线", hint: "实验结果达到或超过当时约定的通过指标", tone: "pass" },
  { id: "mixed", label: "结果在中间", hint: "有进展但没达标，或证据还不够下结论", tone: "mixed" },
  { id: "fail", label: "跌破停止线 / 没开始", hint: "出现了停止信号，或实验根本没有执行", tone: "fail" },
]

export default function ClosingPage() {
  return (
    <Suspense fallback={<main className="closing-shell"><p className="closing-status">正在打开结案卷宗……</p></main>}>
      <ClosingPageContent />
    </Suspense>
  )
}

function ClosingPageContent() {
  const id = useSearchParams().get("id")
  return <ClosingRecord key={id ?? "due"} id={id} />
}

function ClosingRecord({ id }: { id: string | null }) {
  const [record, setRecord] = useState<ReviewRecord | null>(null)
  const [ready, setReady] = useState(false)
  const [branch, setBranch] = useState<Branch | null>(null)
  const [note, setNote] = useState("")
  const [report, setReport] = useState<ClosingReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [savedNote, setSavedNote] = useState("")

  useEffect(() => {
    const initialize = window.setTimeout(() => {
      const found = id === null ? getDueReview() : getReviewById(id)
      if (found) {
        setRecord(found)
        if (found.status === "done" && found.report) {
          setReport(found.report)
          setSavedNote(found.note || "")
        }
      }
      setReady(true)
    }, 0)
    return () => window.clearTimeout(initialize)
  }, [id])

  const submit = async () => {
    if (!record || !branch || busy) return
    setBusy(true)
    setError("")
    try {
      const response = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseFile: {
            decision: record.decision,
            reason: record.snapshot?.reason,
            constraint: record.snapshot?.constraint,
            options: record.snapshot?.options,
            mode: record.snapshot?.mode,
          },
          verdict: {
            verdict: record.verdict,
            coreUnknown: record.snapshot?.coreUnknown,
            action: record.snapshot?.action,
            successMetric: record.snapshot?.successMetric,
            stopCondition: record.snapshot?.stopCondition,
            ifPass: record.snapshot?.ifPass,
            ifMixed: record.snapshot?.ifMixed,
            ifFail: record.snapshot?.ifFail,
          },
          branch,
          note: note.trim(),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "结案报告生成失败")
      const closing = data as ClosingReport
      if (!completeReview(record.id, note.trim() || undefined, closing)) {
        setError("报告已生成，但未能保存到此浏览器。离开前请复制或导出报告。")
      }
      setReport(closing)
      setSavedNote(note.trim())
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "结案报告生成失败，请重试")
    } finally {
      setBusy(false)
    }
  }

  const snapshot = record?.snapshot
  const readCaseEvidence = (key: "jury_witnesses" | "jury_insights") => {
    if (!record) return "[]"
    if (record.caseId) return juryCaseStorage(record.caseId).getItem(key) || "[]"
    const legacy = JSON.parse(localStorage.getItem("jury_case") || "null")
    if (legacy?.decision !== record.decision) return "[]"
    if (record.caseCreatedAt ? legacy.createdAt !== record.caseCreatedAt : JSON.parse(localStorage.getItem("jury_verdict") || "null")?.verdict !== record.verdict) return "[]"
    return localStorage.getItem(key) || "[]"
  }

  const witnesses = () => {
    try {
      return JSON.parse(readCaseEvidence("jury_witnesses")) as { name?: string; tag?: string; quote?: string; sourceUrl?: string; isDemo?: boolean }[]
    } catch {
      return []
    }
  }
  const insights = () => {
    try {
      return JSON.parse(readCaseEvidence("jury_insights")) as { text?: string; witness?: string }[]
    } catch {
      return []
    }
  }

  return (
    <main className="closing-shell">
      <header className="closing-header no-print">
        <Link className="brand" href="/start" transitionTypes={["nav-back"]}><BrandIcon /><span>问定 · 决策陪审团<small>CLOSING REPORT</small></span></Link>
        <Link className="text-link" href="/start" transitionTypes={["nav-back"]}>回到首页</Link>
      </header>

      {ready && !record && (
        <section className="closing-empty">
          <LiuKanshan pose="thinking" />
          <div>
            <h1>当前没有待结案的卷宗</h1>
            <p>结案报告属于「14 天复盘约定」的最后一环：先在一桩案子里走完立案 → 对质 → 裁决，并在裁决页加入复盘约定，到期后这里会有你的卷宗。</p>
            <Link className="closing-empty-cta" href="/case" transitionTypes={["nav-forward"]}>去审理一个决定 →</Link>
          </div>
        </section>
      )}

      {record && (
        <article className="closing-document">
          <div className="closing-topline"><span>问定 · DECISION JURY · 结案报告</span><span>立案 {formatDate(record.createdAt)} · 约定复盘 {formatDate(record.reviewAt)}</span></div>
          <section className="closing-hero">
            <div className="closing-heading">
              <span className="file-kicker">THE CASE IS NOW CLOSED</span>
              <h1>{record.decision}</h1>
              <p>当时的裁决：{record.verdict}</p>
            </div>
            <div className="closing-mascot"><LiuKanshan pose="verdict" /><span>刘看山<br />结案官</span></div>
          </section>

          {report ? (
            <>
              <section className={`closing-result ${report.branch}`}>
                {error && <p role="alert">{error}</p>}
                <span>结案结论</span>
                <h2>{report.closing}</h2>
                <p>{report.verdictCheck}</p>
              </section>
              <section className="closing-next">
                <div><span>下一步 · 7 天内唯一动作</span><p>{report.nextMove}</p></div>
                <div className="closing-lesson"><span>这次最值钱的经验</span><p>{report.lesson}</p></div>
              </section>
              {savedNote && <p className="closing-note">你当时的自述：{savedNote}</p>}
              <div className="closing-actions no-print">
                <ExportArticle
                  caseFile={{ decision: record.decision, reason: snapshot?.reason, constraint: snapshot?.constraint, options: snapshot?.options, mode: snapshot?.mode }}
                  verdict={{ verdict: record.verdict, action: snapshot?.action, successMetric: snapshot?.successMetric, stopCondition: snapshot?.stopCondition, coreUnknown: snapshot?.coreUnknown }}
                  witnesses={witnesses()}
                  insights={insights()}
                  report={{ ...report, note: savedNote }}
                  label="把这场庭审写回知乎 →"
                />
                <Link className="closing-new" href="/case" transitionTypes={["nav-forward"]}>审理下一个决定 →</Link>
              </div>
            </>
          ) : (
            <>
              <section className="closing-recap">
                <div className="closing-recap-head"><span>当时的裁决书 · 摘要</span><b>对照它回答，不凭印象</b></div>
                <div className="closing-recap-grid">
                  <div><span>当时要验证的核心未知</span><p>{snapshot?.coreUnknown || record.verdict}</p></div>
                  <div><span>当时约定的 7 天实验</span><p>{snapshot?.action || "未记录"}</p></div>
                  <div><span>通过线</span><p>{snapshot?.successMetric || "未记录"}</p></div>
                  <div><span>停止线</span><p>{snapshot?.stopCondition || "未记录"}</p></div>
                </div>
              </section>

              <section className="closing-form">
                <div className="closing-form-head"><span>14 天过去，实际结果是什么？</span><h2>三选一，只选真实发生的那种</h2></div>
                <div className="closing-branch-grid">
                  {BRANCHES.map((item) => (
                    <button type="button" key={item.id} className={`closing-branch ${item.tone} ${branch === item.id ? "selected" : ""}`} onClick={() => setBranch(item.id)} disabled={busy}>
                      <strong>{item.label}</strong>
                      <span>{item.hint}</span>
                    </button>
                  ))}
                </div>
                <label className="closing-note-field">
                  <span>这 14 天留下了什么证据？（选填，越具体结案越准）</span>
                  <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} placeholder="例如：接触了 5 位目标用户，3 位愿意付费；或：一次都没开始，原因是……" maxLength={500} disabled={busy} />
                </label>
                {error && <div className="closing-error" role="alert">{error}</div>}
                <button className="closing-submit" type="button" onClick={() => void submit()} disabled={!branch || busy}>
                  {busy ? "刘看山正在对照当时的裁决书……" : "生成结案报告 →"}
                </button>
                <p className="closing-footnote">结案报告会以当时的预测为基准逐条对照；承认「没开始」也是一种结果，比编一个进展更有用。</p>
              </section>
            </>
          )}
        </article>
      )}
    </main>
  )
}
