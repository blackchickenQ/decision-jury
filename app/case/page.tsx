"use client"

import BrandIcon from "../brand-icon"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, startTransition, useLayoutEffect, useRef, useState } from "react"
import LiuKanshan from "../liu-kanshan"
import { MODES, type Mode } from "./shared"
import { juryCaseHref } from "../jury-state"

export default function CaseSelectPage() {
  return <Suspense fallback={<main className="home-shell select-shell" aria-busy="true" />}><CaseSelect /></Suspense>
}

function CaseSelect() {
  const router = useRouter()
  const returnCase = useSearchParams().get("returnCase")
  const [chosen, setChosen] = useState<Mode | null>(null)
  const navigationTimer = useRef<number | null>(null)

  useLayoutEffect(() => {
    return () => {
      if (navigationTimer.current !== null) {
        window.clearTimeout(navigationTimer.current)
        navigationTimer.current = null
      }
      setChosen(null)
    }
  }, [])

  const chooseMode = (mode: Mode) => {
    if (chosen) return
    setChosen(mode)
    navigationTimer.current = window.setTimeout(() => {
      navigationTimer.current = null
      startTransition(() => {
        const path = "/case/" + mode
        router.push(returnCase ? path + "?" + new URLSearchParams({ returnCase }) : path)
      })
    }, 480)
  }

  return (
    <main className="home-shell select-shell">
      <header className="site-header">
        <Link className="brand" href="/start" transitionTypes={["nav-back"]} aria-label="问定 · 决策陪审团首页">
          <BrandIcon />
          <span>问定 · 决策陪审团<small>DECISION JURY</small></span>
        </Link>
        <div className="header-meta"><span>知乎黑客松 S3</span><span>数字伙伴实验室</span></div>
      </header>

      <section className="home-hero select-hero">
        <div className="hero-story">
          <div className="eyebrow"><span />第一步 / 选择玩法</div>
          <h1>今天，<br />要审什么决定？<br /><em>三种玩法，三种审法。</em></h1>
          <p className="hero-lead">这不是一个演示 Demo，而是三种真正不同的决策审理玩法。<br />选一种，下一步才填写你想审的决定。</p>
          <div className="companion-note">
            <LiuKanshan pose="guide" />
            <div><strong>刘看山 · 证据引导员</strong><p>三种玩法共用同一套证人席，但问法、交锋和产出完全不同。拿不准的话，从「单案对质」开始。</p></div>
          </div>
        </div>

        <div className="mode-select-wrap">
          <div className="file-heading">
            <div><span className="file-kicker">THREE WAYS TO TRY A DECISION / 三种玩法</span><h2>挑一种，开庭。</h2></div>
            <span className="file-number">№ 001</span>
          </div>

          <div className="mode-select-grid">
            {MODES.map((item, index) => (
              <button
                key={item.id}
                type="button"
                className={`play-card tone-${item.id} ${chosen === item.id ? "chosen" : ""}`}
                style={{ animationDelay: `${index * 0.12}s` }}
                onClick={() => chooseMode(item.id)}
                disabled={Boolean(chosen)}
              >
                <div className="play-card-top">
                  <span className="play-card-index">{item.index}</span>
                  <span className="play-card-tagline">{item.tagline}</span>
                  <span className="play-card-icon" aria-hidden="true">{item.icon}</span>
                </div>
                <div className="play-card-name">{item.name}</div>
                <p className="play-card-hook">{item.hook}</p>
                <div className="play-card-meta">
                  <span className="play-outcome">{item.outcome}</span>
                  <span className="play-bestfor">{item.bestFor}</span>
                </div>
                <div className="play-card-bottom">
                  <span className="play-card-question">{item.question}</span>
                  <b>{chosen === item.id ? "正在进入…" : "开始这一局 →"}</b>
                </div>
              </button>
            ))}
          </div>

          <Link className="select-back" href={returnCase ? juryCaseHref("/verdict", returnCase) : "/start"} transitionTypes={["nav-back"]}>{returnCase ? "← 返回原裁决" : "← 返回主界面"}</Link>
        </div>
      </section>

      <footer className="site-footer"><span>问定 · 决策陪审团 · 让经验接受追问，让选择回到你手中</span><span>公开回答重构角色，不冒充原作者，不构成专业建议</span></footer>
    </main>
  )
}
