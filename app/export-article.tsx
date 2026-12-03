"use client"

import { useState } from "react"

type ExportProps = {
  caseFile: Record<string, unknown>
  verdict: Record<string, unknown>
  witnesses: { name?: string; tag?: string; quote?: string; sourceUrl?: string; isDemo?: boolean }[]
  insights: { text?: string; witness?: string }[]
  report?: Record<string, unknown> | null
  label?: string
}

// 裁决回流知乎：把案卷合成知乎体长文，弹层内可编辑、可复制。
export default function ExportArticle({ caseFile, verdict, witnesses, insights, report, label = "导出知乎体长文" }: ExportProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [markdown, setMarkdown] = useState("")
  const [status, setStatus] = useState("")

  const generate = async () => {
    setOpen(true)
    setStatus("")
    if (markdown || busy) return
    setBusy(true)
    try {
      const response = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseFile, verdict, witnesses, insights, report: report || null }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "生成失败")
      setMarkdown(String(data.markdown || ""))
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : "生成失败，请稍后再试")
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown)
      setStatus("已复制全文。打开知乎 → 右上角「写文章」→ 粘贴发布，即可把这篇复盘原文发到知乎。")
    } catch {
      setStatus("复制受限，请在下方文本框手动全选复制，再粘贴到知乎「写文章」发布。")
    }
  }

  return (
    <>
      <button className="export-trigger" type="button" onClick={() => void generate()} disabled={busy}>{label}</button>
      {open && (
        <div className="export-overlay no-print" role="dialog" aria-modal="true" aria-label="导出知乎体长文" onClick={() => !busy && setOpen(false)}>
          <div className="export-modal" onClick={(event) => event.stopPropagation()}>
            <div className="export-modal-head">
              <div><span className="export-kicker">BACK TO ZHIHU / 裁决回流</span><h2>把这场庭审写回知乎</h2></div>
              <button type="button" className="export-close" onClick={() => setOpen(false)} aria-label="关闭" disabled={busy}>×</button>
            </div>
            <p className="export-sub">这是一篇可以直接发布到知乎的文章：<b>点「复制全文」→ 打开知乎「写文章」→ 粘贴发布</b>即可。正文可先在下方自由修改；文末「证词来源」由系统从案卷真实链接自动生成，不经过模型。发布后，你的复盘就会成为下一个人庭审的证词。</p>
            {busy ? (
              <div className="export-loading"><div className="loading-line"><span /></div><p>书记员正在整理案卷……</p></div>
            ) : (
              <>
                <textarea className="export-textarea" value={markdown} onChange={(event) => setMarkdown(event.target.value)} rows={16} aria-label="文章内容，可编辑" />
                <div className="export-actions">
                  <button type="button" onClick={() => void copy()} disabled={!markdown}>复制全文</button>
                  <button type="button" onClick={() => setOpen(false)}>关闭</button>
                </div>
              </>
            )}
            {status && <p className="export-status">{status}</p>}
          </div>
        </div>
      )}
    </>
  )
}
