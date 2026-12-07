"use client"

import { useEffect, useState } from "react"

type Status = { authorized: boolean; loginAvailable: boolean; configured: boolean; profile?: { name: string; avatarUrl: string } | null; error?: { message: string } }

export default function ZhihuAccount({ saveDraft }: { saveDraft: () => boolean }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      try {
        const response = await fetch("/api/zhihu/oauth/status?profile=1", {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        })
        if (!response.ok) throw new Error()
        const next: Status = await response.json()
        if (controller.signal.aborted) return
        setStatus(next)
        const url = new URL(window.location.href)
        if (url.searchParams.has("oauth")) {
          setNotice(next.authorized ? "知乎已连接，开庭后可提交自己的收藏。" : next.error?.message || "本次未完成登录，可重试或直接立案。")
          url.searchParams.delete("oauth")
          window.history.replaceState(window.history.state, "", url)
        }
      } catch {
        if (!controller.signal.aborted) setNotice("暂时无法查询账号状态，可以重试登录或直接立案。")
      } finally {
        if (!controller.signal.aborted) setChecking(false)
      }
    }
    void refresh()
    function onShow(event: PageTransitionEvent) {
      if (event.persisted) { setBusy(false); void refresh() }
    }
    window.addEventListener("pageshow", onShow)
    return () => { controller.abort(); window.removeEventListener("pageshow", onShow) }
  }, [])

  async function accountAction() {
    if (busy) return
    if (status?.authorized) {
      setBusy(true)
      try {
        const response = await fetch("/api/zhihu/oauth/logout", { method: "POST" })
        if (!response.ok) throw new Error()
        setStatus({ ...status, authorized: false })
        setNotice("已退出知乎，本页仍可直接立案。")
      } catch { setNotice("退出失败，请再试一次。") }
      finally { setBusy(false) }
      return
    }
    if (status && !status.loginAvailable) {
      setNotice(status.configured ? "请在公网 HTTPS 演示站登录知乎。本页可直接立案。" : "此环境尚未配置知乎登录，本页可直接立案。")
      return
    }
    if (!saveDraft()) { setNotice("当前浏览器无法暂存草稿，请先复制输入的内容，再清空并登录。"); return }
    setBusy(true)
    const url = new URL("/api/zhihu/oauth/start", window.location.origin)
    url.searchParams.set("returnTo", window.location.pathname === "/" ? "/" : "/start")
    window.location.assign(url.href)
  }

  return <div className="entry-account">
    {status?.authorized && <span className="entry-account-identity" title={status.profile?.name || "知乎已登录"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={status.profile?.avatarUrl || "/characters/liukanshan-wave.png"} alt="" referrerPolicy="no-referrer"
        onError={event => { if (!event.currentTarget.src.endsWith("/characters/liukanshan-wave.png")) event.currentTarget.src = "/characters/liukanshan-wave.png" }} />
      <strong>{status.profile?.name || "知乎已登录"}</strong>
    </span>}
    <button type="button" className="entry-account-button" disabled={busy || checking} onClick={accountAction}>
      {checking ? "查询账号…" : busy ? "处理中…" : status?.authorized ? "退出知乎" : "登录知乎"}
    </button>
    {notice && <div className="entry-account-notice"><span role="status">{notice}</span>
      <button type="button" aria-label="关闭账号提示" onClick={() => setNotice("")}>×</button>
    </div>}
  </div>
}
