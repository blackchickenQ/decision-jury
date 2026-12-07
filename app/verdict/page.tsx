"use client"

import BrandIcon from "../brand-icon"

import Link from "next/link"
import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import LiuKanshan from "../liu-kanshan"
import { GavelDrawing } from "../court-art"
import WitnessAvatar from "../witness-avatars"
import { addReview, getReviewFor, formatDate, type ReviewRecord } from "../review"
import ExportArticle from "../export-article"
import { juryCaseHref, juryCaseStorage, resolveJuryCaseId } from "../jury-state"

type Witness = { name: string; tag: string; quote: string; sourceUrl?: string; role?: string; isDemo?: boolean }
type ExperimentStep = { title: string; detail: string; metric: string }
type EvidenceItem = { claim: string; quote: string; witness: string; sourceUrl?: string; isDemo?: boolean }
type ComparisonCitation = { quote?: string; witness?: string; sourceUrl?: string }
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
type Insight = { text: string; witness: string; round: number; evidenceQuote?: string }
type DecisionBranches = { ifPass: string; ifMixed: string; ifFail: string }
type VerdictData = {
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

export default function VerdictPage() {
  return (
    <Suspense fallback={<main className="verdict-shell"><p className="copy-status">正在打开行动裁决…</p></main>}>
      <VerdictPageContent />
    </Suspense>
  )
}
type CaseFile = { mode?: string; decision?: string; focusQuestion?: string; reason?: string; constraint?: string; options?: string[]; createdAt?: string }

function VerdictPageContent() {
  const caseToken = useSearchParams().get("case") || ""
  return <VerdictCase key={caseToken} caseToken={caseToken} />
}

function VerdictCase({ caseToken }: { caseToken: string }) {
  const router = useRouter()
  const [caseFile, setCaseFile] = useState<CaseFile>({})
  const [witnesses, setWitnesses] = useState<Witness[]>([])
  const [insights, setInsights] = useState<Insight[]>([])
  const [verdict, setVerdict] = useState<VerdictData | null>(null)
  const [checked, setChecked] = useState<boolean[]>([])
  const [checklistError, setChecklistError] = useState("")
  const hearingHref = caseToken ? juryCaseHref("/hearing", caseToken) : "/hearing"
  const [copyStatus, setCopyStatus] = useState("")
  const [review, setReview] = useState<ReviewRecord | null>(null)
  const [reviewError, setReviewError] = useState("")
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const initialize = window.setTimeout(() => {
    try {
      const caseId = resolveJuryCaseId(caseToken)
      if (!caseId) {
        router.replace("/start")
        return
      }
      if (caseId !== caseToken) {
        router.replace(juryCaseHref("/verdict", caseId))
        return
      }
      const storage = juryCaseStorage(caseId)
      const loadedCase = JSON.parse(storage.getItem("jury_case") || "{}") as CaseFile
      setCaseFile(loadedCase)
      const rawWitnesses = storage.getItem("jury_witnesses")
      if (rawWitnesses) setWitnesses(JSON.parse(rawWitnesses))
      const rawInsights = storage.getItem("jury_insights")
      if (rawInsights) setInsights(JSON.parse(rawInsights))
      const rawVerdict = storage.getItem("jury_verdict")
      if (rawVerdict) {
        const parsed = JSON.parse(rawVerdict) as VerdictData
        setVerdict(parsed)
        let saved: unknown
        try { saved = JSON.parse(storage.getItem("jury_checklist") || "null") } catch { /* Invalid progress does not block the verdict. */ }
        setChecked((parsed.conditions || []).map((condition, index) => Array.isArray(saved) && saved[index] === condition))
        setReview(getReviewFor(loadedCase.decision || "未填写的决定", parsed.verdict, loadedCase.createdAt, caseId))
      } else {
        setVerdict(null)
        setReview(null)
      }
    } catch {
      setCopyStatus("案卷读取不完整，请返回重新审理")
      setVerdict(null)
    } finally {
      setLoaded(true)
    }
    }, 0)
    return () => window.clearTimeout(initialize)
  }, [caseToken, router])

  const toggleCondition = (index: number, value: boolean) => {
    if (!verdict || !caseToken) return
    const next = checked.map((current, itemIndex) => itemIndex === index ? value : current)
    setChecked(next)
    try {
      juryCaseStorage(caseToken).setItem("jury_checklist", JSON.stringify(verdict.conditions.map((condition, itemIndex) => next[itemIndex] ? condition : null)))
      setChecklistError("")
    } catch {
      setChecklistError("浏览器暂时无法保存勾选进度。")
    }
  }

  const completed = checked.filter(Boolean).length
  const hasComparison = caseFile.mode === "compare" && Boolean(verdict?.comparison?.length)
  const hasClaimEvidence = Boolean(verdict?.evidences?.length)
  const hasEvidence = hasClaimEvidence || witnesses.length > 0 || insights.length > 0
  const verificationQuestion = verdict?.coreUnknown || caseFile.focusQuestion
  const hasExecutionDetails = Boolean(verdict?.experimentSteps?.length || checked.length)
  const firstStep = verdict?.experimentSteps?.[0]
  const reviewDone = review?.status === "done"
  const reviewDate = review ? formatDate(reviewDone ? review.doneAt : review.reviewAt) : ""
  const renderScore = (score: number | null, basis: string, citation: ComparisonCitation = {}) => (
    <div className="comparison-cell">
      {score === null
        ? <em>待核对</em>
        : <span className="score-dots" aria-label={`${score} / 5 分`}>{[0, 1, 2, 3, 4].map((dot) => <i key={dot} className={dot < score ? "filled" : ""} />)}</span>}
      <p>{basis}</p>
      {citation.quote && <blockquote className="comparison-quote">「{citation.quote}」<small>{citation.witness}</small></blockquote>}
      {citation.sourceUrl && <a className="comparison-source" href={citation.sourceUrl} target="_blank" rel="noreferrer">核对这条评分依据 ↗</a>}
    </div>
  )

  const copyVerdict = async () => {
    if (!verdict) return
    const text = `【问定 · 决策陪审团 · 7 天实验卡】\n决定：${caseFile.decision || "未填写"}\n我最想知道：${caseFile.focusQuestion || verdict.coreUnknown || "未填写"}\n裁决：${verdict.verdict}\n回答与依据：${verdict.summary}\n最大风险：${verdict.deathCause}\n7 天实验：${verdict.action}\n通过指标：${verdict.successMetric}\n停止条件：${verdict.stopCondition}\n达到：${verdict.branches?.ifPass || "未填写"}\n中间：${verdict.branches?.ifMixed || "未填写"}\n失败：${verdict.branches?.ifFail || "未填写"}\n复盘：${reviewDate || "尚未约定"}`
    try {
      await navigator.clipboard.writeText(text)
      setCopyStatus("裁决摘要已复制")
    } catch {
      setCopyStatus("复制受限，可以使用打印保存")
    }
  }


  const joinReview = () => {
    if (review || !verdict) return
    const record = addReview({
      decision: caseFile.decision || "未填写的决定",
      verdict: verdict.verdict,
      caseCreatedAt: caseFile.createdAt,
      caseId: caseToken,
      snapshot: {
        mode: caseFile.mode,
        reason: caseFile.reason,
        constraint: caseFile.constraint,
        options: caseFile.options,
        coreUnknown: verdict?.coreUnknown,
        action: verdict?.action,
        successMetric: verdict?.successMetric,
        stopCondition: verdict?.stopCondition,
        ifPass: verdict?.branches?.ifPass,
        ifMixed: verdict?.branches?.ifMixed,
        ifFail: verdict?.branches?.ifFail,
      },
    })
    if (!record) {
      setReviewError("复盘约定暂时无法保存。请检查浏览器是否允许站点存储后再试。")
      return
    }
    setReviewError("")
    setReview(record)
  }

  if (loaded && !verdict) {
    return <main className="verdict-shell decision-verdict"><section className="edition-retry">
      <h1>{copyStatus || "当前案卷还没有裁决"}</h1>
      <Link href={hearingHref}>← 返回庭审</Link>
    </section></main>
  }

  return (
    <main className="verdict-shell decision-verdict">
      {verdict && <div className="court-verdict-opening no-print" aria-hidden="true">
        <GavelDrawing className="court-verdict-gavel" />
        <span>行动裁决</span>
      </div>}
      <header className="verdict-header no-print">
        <Link className="brand" href="/start" transitionTypes={["nav-back"]}><BrandIcon /><span>问定 · 决策陪审团<small>ACTION VERDICT</small></span></Link>
      </header>

      <article className="verdict-document">
        <div className="verdict-topline"><span>行动裁决书</span><span>{reviewDone ? `已复盘 · ${reviewDate}` : reviewDate ? `已约定复盘 · ${reviewDate}` : "复盘尚未约定"}</span></div>
        <section className="verdict-hero">
          <div className="verdict-heading">
            {caseFile.decision && <p className="verdict-original-question"><strong>本案</strong> {caseFile.decision}</p>}
            <h1>{verdict?.verdict || "正在整理裁决……"}</h1>
            <p className="verdict-explanation">{verdict?.summary || "正在读取本案证据与看山笔记。"}</p>
            {caseFile.options?.length === 2 && <ul className="verdict-options" aria-label="本案对比选项"><li><strong>A</strong> {caseFile.options[0]}</li><li><strong>B</strong> {caseFile.options[1]}</li></ul>}
          </div>
          <div className="verdict-mascot"><LiuKanshan pose="verdict" /></div>
        </section>

        {verdict?.warning && <p className="verdict-warning">{verdict.warning}</p>}

        <section className="experiment-card">
          <div className="experiment-card-head">
            <h2>这 7 天先做什么</h2>
          </div>
          {verificationQuestion && verificationQuestion !== caseFile.decision && <p className="experiment-focus"><strong>要验证</strong> {verificationQuestion}</p>}
          <p className="experiment-primary">{verdict?.action || "正在整理最小实验……"}</p>
          {firstStep && <div className="verdict-first-step">
            <h3>今天先做</h3>
            <p><strong>{firstStep.title}</strong>{firstStep.detail && firstStep.detail !== verdict?.action && <>。{firstStep.detail}</>}</p>
          </div>}
          <div className="experiment-thresholds">
            <div className="pass"><span>什么算有进展</span><p>{verdict?.successMetric || "分析中……"}</p></div>
            <div className="stop"><span>什么时候停</span><p>{verdict?.stopCondition || "分析中……"}</p></div>
          </div>
        </section>

        <section className="branch-section">
          <div className="branch-heading"><h2>第 7 天怎么决定</h2></div>
          <div className="branch-grid">
            <article className="if-pass"><span>达到目标</span><p>{verdict?.branches?.ifPass || "小步追加投入，不立即做不可逆决定。"}</p></article>
            <article className="if-mixed"><span>有进展但没达标</span><p>{verdict?.branches?.ifMixed || "保留低成本验证，不扩大投入。"}</p></article>
            <article className="if-fail"><span>触发停止条件</span><p>{verdict?.branches?.ifFail || "暂停加码，重新界定目标用户或核心问题。"}</p></article>
          </div>
        </section>

        <div className="verdict-details">
          {hasExecutionDetails && <details className="verdict-deep-dive">
            <summary>查看实验步骤与执行清单</summary>
            <div className="verdict-deep-body">
              {Boolean(verdict?.experimentSteps?.length) && (
                <div className="experiment-steps">
                  {(verdict?.experimentSteps || []).map((step, index) => (
                    <div className="experiment-step" key={`${step.title}-${index}`}><b>{String(index + 1).padStart(2, "0")}</b><div><h3>{step.title}</h3><p>{step.detail}</p><span>留下证据：{step.metric}</span></div></div>
                  ))}
                </div>
              )}
              {checked.length > 0 && (
                <section className="conditions-section">
                  <div className="conditions-heading"><h3>完成后逐项勾选</h3><strong>{completed} / {checked.length}</strong></div>
                  <div className="condition-progress"><span style={{ width: `${checked.length ? (completed / checked.length) * 100 : 0}%` }} /></div>
                  <div className="condition-list">
                    {(verdict?.conditions || []).map((condition, index) => (
                      <label key={index} className={checked[index] ? "checked" : ""}>
                        <input type="checkbox" checked={Boolean(checked[index])} onChange={(event) => toggleCondition(index, event.currentTarget.checked)} />
                        <span>{condition}</span>
                      </label>
                    ))}
                  </div>
                  {checklistError && <p className="review-note" role="status">{checklistError}</p>}
                  {reviewDate && !reviewDone && <p className="review-note">已约定在 {reviewDate} 复盘，届时带上这次的实际记录。</p>}
                </section>
              )}
            </div>
          </details>}
          {verdict && <details className="verdict-deep-dive">
            <summary>查看风险、少数意见与案卷条件</summary>
            <div className="verdict-deep-body">
              <section className="verdict-diagnosis">
                <div className="diagnosis-main"><span>最可能的失败根因</span><h3>{verdict?.deathCause || "分析中……"}</h3></div>
                <div className="dissent-card"><span>少数意见</span><p>{verdict?.dissent || "任何经验都有适用边界，本裁决也不例外。"}</p></div>
              </section>
              {(caseFile.reason || caseFile.constraint || caseFile.options?.length === 2) && <dl className="verdict-context">
                {caseFile.reason && <div><dt>待检验的理由</dt><dd>{caseFile.reason}</dd></div>}
                {caseFile.constraint && <div><dt>你的底线</dt><dd>{caseFile.constraint}</dd></div>}
                {caseFile.options?.length === 2 && <div><dt>对比选项</dt><dd>A · {caseFile.options[0]}<br />B · {caseFile.options[1]}</dd></div>}
              </dl>}
            </div>
          </details>}

          {hasComparison && (
            <details className="verdict-deep-dive">
              <summary>查看 A / B 的评分与依据</summary>
              <div className="verdict-deep-body comparison-section">
                <div className="comparison-table">
                  <div className="comparison-row comparison-head"><span>比较维度</span><span>A · {caseFile.options?.[0] || "选项 A"}</span><span>B · {caseFile.options?.[1] || "选项 B"}</span></div>
                  {(verdict?.comparison || []).map((row) => (
                    <div className="comparison-row" key={row.dimension}>
                      <strong>{row.dimension}</strong>
                      {renderScore(row.aScore, row.aBasis, { quote: row.aQuote, witness: row.aWitness, sourceUrl: row.aSourceUrl })}
                      {renderScore(row.bScore, row.bBasis, { quote: row.bQuote, witness: row.bWitness, sourceUrl: row.bSourceUrl })}
                    </div>
                  ))}
                </div>
                <p className="comparison-note">分数使用本次审理约定的同一量表，不是行业基准；「待核对」表示现有证词未覆盖该维度，需要按同一张清单补充证据。</p>
              </div>
            </details>
          )}

          {hasEvidence && <details className="verdict-deep-dive">
            <summary>查看证据、笔记与原文 <small>{witnesses.length} 份经历 · {insights.length} 条笔记</small></summary>
            <div className="verdict-deep-body">
              {hasClaimEvidence && (
                <section className="claim-evidence-section">
                  <h3>结论依据</h3>
                  <div className="claim-evidence-list">
                    {(verdict?.evidences || []).map((item, index) => (
                      <div className="claim-evidence-item" key={`${item.quote}-${index}`}>
                        <span className="claim-tag">结论 {String(index + 1).padStart(2, "0")}</span>
                        <h3>{item.claim}</h3>
                        <blockquote>「{item.quote}」</blockquote>
                        <footer>
                          <span>{item.witness}{item.isDemo ? " · 演示角色" : ""}</span>
                          {item.sourceUrl && !item.isDemo && <a href={item.sourceUrl} target="_blank" rel="noreferrer">核对知乎原文 ↗</a>}
                        </footer>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {insights.length > 0 && (
                <section className="verdict-notes-section">
                  <h3>审理笔记</h3>
                  {verdict?.warning?.startsWith("付费意愿核验提示：") && <p className="comparison-note">这些笔记仅供理解背景。实际付费需要用付款记录验证。</p>}
                  <div className="verdict-notes-list">
                    {insights.map((insight, index) => {
                      const source = witnesses.find((witness) => witness.name === insight.witness)
                      return (
                        <article className="verdict-note" key={`${insight.round}-${insight.witness}-${index}`}>
                          <span>第 {insight.round} 回合 · {insight.witness} · {source?.isDemo ? "机制演示" : source?.sourceUrl ? "知乎原文可核对" : "来源待核对"}</span>
                          <p>{insight.text}</p>
                          {insight.evidenceQuote && <blockquote>「{insight.evidenceQuote}」</blockquote>}
                          {source?.sourceUrl && !source.isDemo
                            ? <a href={source.sourceUrl} target="_blank" rel="noreferrer">核对知乎原文 ↗</a>
                            : <small className="verdict-note-source">{source?.isDemo ? "演示角色内容，不代表真实用户经历" : "本条暂未关联可核对的知乎原文"}</small>}
                        </article>
                      )
                    })}
                  </div>
                </section>
              )}
              {witnesses.length > 0 && (
                <section className="evidence-section">
                  <h3>知乎原文与演示来源</h3>
                  <div className="evidence-list">
                    {witnesses.map((witness, index) => (
                      <div className="evidence-item" key={`${witness.name}-${index}`}>
                        <WitnessAvatar index={index} className="evidence-avatar" />
                        <div className="evidence-item-body">
                          <b>{String(index + 1).padStart(2, "0")}</b>
                          <div>
                            <span>{witness.name} · {witness.role || "经历核对"} · {witness.tag}</span>
                            <p>{witness.quote}</p>
                            {witness.sourceUrl && !witness.isDemo ? <a href={witness.sourceUrl} target="_blank" rel="noreferrer">查看知乎原文 ↗</a> : <small>演示角色，无真实原文</small>}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </details>}
        </div>

        <footer className="document-footer"><span>本裁决基于公开回答重构角色与用户输入生成，不冒充原作者，不构成医疗、法律或投资建议。</span><span>问定 · 决策陪审团 · 先开庭，再决定</span></footer>
      </article>

      <div className="verdict-review-cta no-print">
        <div>
          <strong>{reviewDone ? "本案已完成复盘" : review ? `已约定于 ${reviewDate || "14 天后"} 复盘` : "14 天后看看实际结果"}</strong>
          <p>{reviewDone ? "可以回看实验结果和当时留下的记录。" : "到期后，同一浏览器的首页会提醒你对照这次裁决。"}</p>
          {reviewError && <p role="alert">{reviewError}</p>}
        </div>
        {reviewDone && review ? <Link className="join-review-btn" href={`/closing?id=${encodeURIComponent(review.id)}`}>查看结案报告 →</Link> : <button className={`join-review-btn ${review ? "joined" : ""}`} type="button" onClick={joinReview} disabled={!verdict || Boolean(review)}>
          {review ? "✓ 已加入复盘" : "加入 14 天后复盘"}
        </button>}
      </div>

      {verdict && <details className="verdict-export-options no-print">
        <summary>保存与分享实验卡</summary>
        <div>
          <button type="button" onClick={() => void copyVerdict()}>复制摘要</button>
          <ExportArticle caseFile={caseFile as unknown as Record<string, unknown>} verdict={verdict as unknown as Record<string, unknown>} witnesses={witnesses} insights={insights} label="导出知乎体长文" />
          <button type="button" onClick={() => window.print()}>打印 / 保存</button>
        </div>
        {copyStatus && <p role="status">{copyStatus}</p>}
      </details>}

      <div className="verdict-actions no-print"><Link href={hearingHref} transitionTypes={["nav-back"]}>← 返回对质</Link><Link className="new-case" href={"/case?" + new URLSearchParams({ returnCase: caseToken })} transitionTypes={["nav-forward"]}>审理新决定 →</Link></div>
    </main>
  )
}
