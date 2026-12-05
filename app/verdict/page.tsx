"use client"

import Link from "next/link"
import { Suspense, startTransition, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import LiuKanshan from "../liu-kanshan"
import WitnessAvatar from "../witness-avatars"
import { addReview, getReviewFor, formatDate } from "../review"
import ExportArticle from "../export-article"
import Onboarding from "../onboarding"
import { clearJuryResults, ensureJuryStateVersion } from "../jury-state"
import { prefersReducedMotion } from "../motion"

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

function getReviewDate(createdAt?: string) {
  const base = createdAt ? new Date(createdAt) : new Date()
  if (Number.isNaN(base.getTime())) return "14 天后复盘"
  base.setDate(base.getDate() + 14)
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(base)
}

// 印章结论：裁决文案含明确否定/放弃信号则盖「驳回」，否则盖「有条件通过」。
function getStamp(text: string): { label: string; tone: "reject" | "pass" } {
  const reject = /驳回|否决|不通过|不予|放弃|停止投入|暂缓|不建议|应当退出|不要做|劝退|不可行|风险过高/
  return reject.test(text) ? { label: "驳回", tone: "reject" } : { label: "有条件通过", tone: "pass" }
}

function VerdictPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const caseToken = searchParams.get("case") || ""
  const [caseFile, setCaseFile] = useState<CaseFile>({})
  const [witnesses, setWitnesses] = useState<Witness[]>([])
  const [insights, setInsights] = useState<Insight[]>([])
  const [verdict, setVerdict] = useState<VerdictData | null>(null)
  const [checked, setChecked] = useState<boolean[]>([])
  const [copyStatus, setCopyStatus] = useState("")
  const [reviewDate, setReviewDate] = useState("14 天后复盘")
  const [intro, setIntro] = useState(true)
  const [reviewJoined, setReviewJoined] = useState(false)
  const [joinedDate, setJoinedDate] = useState("")

  useEffect(() => {
    const introDuration = prefersReducedMotion() ? 0 : 1250
    const timer = window.setTimeout(() => setIntro(false), introDuration)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const initialize = window.setTimeout(() => {
    try {
      if (ensureJuryStateVersion()) {
        router.replace("/start")
        return
      }
      const rawCase = localStorage.getItem("jury_case")
      const loadedCase = rawCase
        ? JSON.parse(rawCase) as CaseFile
        : { decision: localStorage.getItem("jury_decision") || "", reason: localStorage.getItem("jury_reason") || "" }
      setCaseFile(loadedCase)
      setReviewDate(getReviewDate(loadedCase.createdAt))
      const rawWitnesses = localStorage.getItem("jury_witnesses")
      if (rawWitnesses) setWitnesses(JSON.parse(rawWitnesses))
      const rawInsights = localStorage.getItem("jury_insights")
      if (rawInsights) setInsights(JSON.parse(rawInsights))
      const rawVerdict = localStorage.getItem("jury_verdict")
      if (rawVerdict) {
        const parsed = JSON.parse(rawVerdict) as VerdictData
        setVerdict(parsed)
        setChecked((parsed.conditions || []).map(() => false))
        const existingReview = getReviewFor(parsed.verdict)
        setReviewJoined(Boolean(existingReview))
        setJoinedDate(existingReview ? formatDate(existingReview.reviewAt) : "")
      }
    } catch {
      setCopyStatus("案卷读取不完整，请返回重新审理")
    }
    }, 0)
    return () => window.clearTimeout(initialize)
  }, [caseToken, router])

  const completed = checked.filter(Boolean).length
  // 可选章节动态编号：同尺比较插在第 1 章后，结论与证据对照插在第 6 章前
  const hasComparison = caseFile.mode === "compare" && Boolean(verdict?.comparison?.length)
  const hasClaimEvidence = Boolean(verdict?.evidences?.length)
  const sectionNo = (base: number) => String(base + (hasComparison && base >= 2 ? 1 : 0) + (hasClaimEvidence && base >= 6 ? 1 : 0)).padStart(2, "0")
  const claimEvidenceNo = String(6 + (hasComparison ? 1 : 0)).padStart(2, "0")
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
    const text = `【问定 · 决策陪审团 · 7 天实验卡】\n决定：${caseFile.decision || "未填写"}\n我最想知道：${caseFile.focusQuestion || verdict.coreUnknown || "未填写"}\n裁决：${verdict.verdict}\n回答与依据：${verdict.summary}\n最大风险：${verdict.deathCause}\n7 天实验：${verdict.action}\n通过指标：${verdict.successMetric}\n停止条件：${verdict.stopCondition}\n达到：${verdict.branches?.ifPass || "未填写"}\n中间：${verdict.branches?.ifMixed || "未填写"}\n失败：${verdict.branches?.ifFail || "未填写"}\n复盘：${reviewDate}`
    try {
      await navigator.clipboard.writeText(text)
      setCopyStatus("裁决摘要已复制")
    } catch {
      setCopyStatus("复制受限，可以使用打印保存")
    }
  }

  const stamp = getStamp(verdict?.verdict || verdict?.summary || "")

  const joinReview = () => {
    if (reviewJoined) return
    const record = addReview({
      decision: caseFile.decision || "未填写的决定",
      verdict: verdict?.verdict || "行动裁决",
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
    setReviewJoined(true)
    setJoinedDate(formatDate(record.reviewAt))
  }

  return (
    <main className={`verdict-shell ${intro ? "" : "verdict-ready"}`}>
      <Onboarding />
      {intro && (
        <div className="verdict-intro no-print" aria-hidden="true">
          <div className="verdict-intro-ring" />
          <div className="verdict-intro-gavel">
            <span className="vg-head" />
            <span className="vg-handle" />
          </div>
          <div className={`verdict-intro-stamp ${stamp.tone}`}>{stamp.label}</div>
          <div className="verdict-intro-caption">法槌落定 · 本庭裁决如下</div>
        </div>
      )}
      <header className="verdict-header no-print">
        <Link className="brand" href="/start" transitionTypes={["nav-back"]}><span className="brand-mark">问</span><span>问定 · 决策陪审团<small>ACTION VERDICT</small></span></Link>
        <div><button type="button" onClick={() => void copyVerdict()}>复制摘要</button><ExportArticle caseFile={caseFile as unknown as Record<string, unknown>} verdict={(verdict || {}) as unknown as Record<string, unknown>} witnesses={witnesses} insights={insights} label="导出知乎体长文" /><button type="button" onClick={() => window.print()}>打印 / 保存</button></div>
      </header>
      {copyStatus && <div className="copy-status no-print">{copyStatus}</div>}

      <article className="verdict-document">
        <div className="verdict-topline"><span>问定 · DECISION JURY · 行动裁决书</span><span>{reviewDate}</span></div>
        <section className="verdict-hero">
          <div className="verdict-heading"><span className="file-kicker">THE COURT HAS REACHED A VERDICT</span><h1>{verdict?.verdict || "正在整理裁决……"}</h1><p>{verdict?.summary || "正在读取本案证据与看山笔记。"}</p></div>
          <div className="verdict-mascot"><LiuKanshan pose="verdict" /><span>刘看山<br />证据引导员</span></div>
          <div className="verdict-seal" aria-hidden="true">行动<br />裁决</div>
        </section>

        {verdict?.warning && <div className="verdict-warning">{verdict.warning}</div>}

        <section className="verdict-case">
          <span>本案决定</span><h2>{caseFile.decision || "未填写"}</h2>
          {caseFile.options?.length === 2 && <div><p><b>A</b>{caseFile.options[0]}</p><p><b>B</b>{caseFile.options[1]}</p></div>}
          <footer><span>待检验理由：{caseFile.reason || "未填写"}</span><span>底线：{caseFile.constraint || "未填写"}</span></footer>
        </section>

        <details className="verdict-reading-guide">
          <summary>第一次看？用 30 秒读懂这张实验卡</summary>
          <ol>
            <li>先看唯一核心未知：这就是接下来要验证的东西。</li>
            <li>照着 7 天实验执行，不看其他扩展建议。</li>
            <li>第 7 天只根据通过、中间、失败三种结果选择下一步。</li>
            <li>需要核对依据时，再展开底部的完整证据。</li>
          </ol>
        </details>

        <section className="verdict-focus">
          <span>{caseFile.focusQuestion ? "你最想得到的答案，先从这个问题开始" : "本次只验证这一个未知"}</span>
          <h2>{verdict?.coreUnknown || `「${caseFile.reason || "当前判断"}」是否真的会转化为可观察行动？`}</h2>
        </section>

        <section className="experiment-card">
          <div className="experiment-card-head">
            <div><span>THE ONLY NEXT MOVE / 现在只做这一件事</span><h2>7 天实验</h2></div>
            <div className="source-count"><b>{witnesses.length}</b><span>位见证<br />{insights.length} 条入卷</span></div>
          </div>
          <p className="experiment-primary">{verdict?.action || "正在整理最小实验……"}</p>
          <div className="experiment-thresholds">
            <div className="pass"><span>达到这条线，才继续</span><p>{verdict?.successMetric || "分析中……"}</p></div>
            <div className="stop"><span>碰到这条线，立即停</span><p>{verdict?.stopCondition || "分析中……"}</p></div>
          </div>
        </section>

        <section className="branch-section">
          <div className="branch-heading"><span>第 7 天怎么判断</span><h2>三种结果，只对应三种动作</h2></div>
          <div className="branch-grid">
            <article className="if-pass"><span>达到通过线</span><p>{verdict?.branches?.ifPass || "小步追加投入，不立即做不可逆决定。"}</p></article>
            <article className="if-mixed"><span>结果在中间</span><p>{verdict?.branches?.ifMixed || "保留低成本验证，不扩大投入。"}</p></article>
            <article className="if-fail"><span>跌破停止线</span><p>{verdict?.branches?.ifFail || "暂停加码，重新界定目标用户或核心问题。"}</p></article>
          </div>
        </section>

        {insights.length > 0 && (
          <section className="verdict-notes-section">
            <div className="section-heading">
              <span>{verdict?.warning?.startsWith("付费意愿核验提示：") ? "HEARING NOTES / 背景线索" : "HEARING NOTES / 合议依据"}</span>
              <h2>{verdict?.warning?.startsWith("付费意愿核验提示：")
                ? `这些笔记提供背景信息，不是实际付款证据（${insights.length} 条）`
                : `本裁决来自这 ${insights.length} 条审理笔记`}</h2>
            </div>
            <div className="verdict-notes-list">
              {insights.slice(0, 6).map((insight, index) => {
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

        <details className="verdict-deep-dive">
          <summary><span>查看完整证据与执行方案</span><b>{verdict?.evidences?.length || 0} 条结论证据 · {insights.length} 条笔记</b></summary>
          <div className="verdict-deep-body">
        <section className="verdict-diagnosis">
          <div className="diagnosis-main"><span>01 / 最可能的失败根因</span><h3>{verdict?.deathCause || "分析中……"}</h3></div>
          <div className="dissent-card"><span>少数意见</span><p>{verdict?.dissent || "任何经验都有适用边界，本裁决也不例外。"}</p></div>
        </section>

        {hasComparison && (
          <section className="comparison-section">
            <div className="section-heading"><span>02 / 同尺比较</span><h2>A / B 同一把尺：0–5 分，没有证据就不打分</h2></div>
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
          </section>
        )}

        <section className="experiment-section">
          <div className="section-heading"><span>{sectionNo(2)} / 最小验证实验</span><h2>接下来 7 天，不追加信念，只补充证据</h2></div>
          <div className="action-highlight"><span>最小动作</span><p>{verdict?.action || "分析中……"}</p></div>
          <div className="experiment-steps">
            {(verdict?.experimentSteps || []).map((step, index) => (
              <div className="experiment-step" key={`${step.title}-${index}`}><b>{String(index + 1).padStart(2, "0")}</b><div><h3>{step.title}</h3><p>{step.detail}</p><span>留下证据：{step.metric}</span></div></div>
            ))}
          </div>
        </section>

        <section className="threshold-grid">
          <div className="threshold pass"><span>{sectionNo(3)} / 通过指标</span><h3>达到它，才小步加码</h3><p>{verdict?.successMetric || "分析中……"}</p></div>
          <div className="threshold stop"><span>{sectionNo(4)} / 停止条件</span><h3>碰到它，就停止或转向</h3><p>{verdict?.stopCondition || "分析中……"}</p></div>
        </section>

        <section className="conditions-section">
          <div className="conditions-heading"><div><span>{sectionNo(5)} / 执行协议</span><h2>完成后逐项勾选</h2></div><strong>{completed} / {checked.length || 3}</strong></div>
          <div className="condition-progress"><span style={{ width: `${checked.length ? (completed / checked.length) * 100 : 0}%` }} /></div>
          <div className="condition-list">
            {(verdict?.conditions || []).map((condition, index) => (
              <label key={condition} className={checked[index] ? "checked" : ""}>
                <input type="checkbox" checked={Boolean(checked[index])} onChange={() => setChecked((previous) => previous.map((value, itemIndex) => itemIndex === index ? !value : value))} />
                <span>{condition}</span>
              </label>
            ))}
          </div>
          <p className="review-note">复盘提醒：{reviewDate}，带着原始记录回来，不凭印象修改结论。</p>
        </section>

        {hasClaimEvidence && (
          <section className="claim-evidence-section">
            <div className="section-heading"><span>{claimEvidenceNo} / 结论与证据对照</span><h2>每条关键结论，都能回到一段原文</h2></div>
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

        <section className="evidence-section">
          <div className="section-heading"><span>{sectionNo(6)} / 证词溯源</span><h2>结论可以争论，来源必须能核对</h2></div>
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
          </div>
        </details>

        <footer className="document-footer"><span>本裁决基于公开回答重构角色与用户输入生成，不冒充原作者，不构成医疗、法律或投资建议。</span><span>问定 · 决策陪审团 · 先开庭，再决定</span></footer>
      </article>

      <div className="verdict-review-cta no-print">
        <div>
          <span className="review-cta-kicker">14 DAYS LATER / 复盘约定</span>
          <strong>{reviewJoined ? `已约定：${joinedDate || "14 天后"}，到期首页会提醒你` : "把这份裁决存进 14 天后的提醒"}</strong>
          <p>{reviewJoined ? "到期后首页会弹出「你 14 天前的那个决定，现在怎么样了？」" : "真正验证一个决定，要等行动留下痕迹。加入后到期首页会来问你。"}</p>
        </div>
        <button className={`join-review-btn ${reviewJoined ? "joined" : ""}`} type="button" onClick={joinReview} disabled={reviewJoined}>
          {reviewJoined ? "✓ 已加入复盘" : "加入 14 天后复盘"}
        </button>
      </div>

      <div className="verdict-actions no-print"><Link href="/jury" transitionTypes={["nav-back"]}>← 返回对质</Link><button className="new-case" type="button" onClick={() => { clearJuryResults(); startTransition(() => { router.replace("/case") }) }}>审理新决定 →</button></div>
    </main>
  )
}
