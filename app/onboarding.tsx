"use client"

import { useEffect, useState } from "react"

const STORAGE_KEY = "jury_onboarding_seen_v3"

const STEPS = [
  {
    eyebrow: "01 / 它是什么",
    title: "先说你最想知道什么",
    description: "写下正在犹豫的选择，再选填你最想得到的答案。刘看山会优先找相关经历；证据不足时会说明缺口，并给你一个能继续验证的动作。",
    points: ["只写决定也能开始", "真实回答可点回原文核对", "演示角色会明确标注"],
  },
  {
    eyebrow: "02 / 你要做什么",
    title: "跟着问题一步步问",
    description: "你不用先想出完美答案。先看不同经历，再追问风险、适用边界和下一步怎么验证。",
    points: ["先找与你的问题相关的经历", "不适用时可以直接提出异议", "最后把讨论收束成一个小行动"],
  },
  {
    eyebrow: "03 / 你会得到什么",
    title: "一张能直接执行的实验卡",
    description: "不是一份很长的报告，而是一组你明天就能开始的数字和动作。",
    points: ["找谁、做多少", "什么算通过、什么时候停", "第 7 天根据三种结果做决定"],
  },
]

export default function Onboarding({ onStartSample }: { onStartSample?: () => void }) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (!localStorage.getItem(STORAGE_KEY)) setOpen(true)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        localStorage.setItem(STORAGE_KEY, "1")
        setOpen(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open])

  const markSeen = () => localStorage.setItem(STORAGE_KEY, "1")

  const close = () => {
    markSeen()
    setOpen(false)
  }

  const showGuide = () => {
    setStep(0)
    setOpen(true)
  }

  const finish = () => {
    markSeen()
    setOpen(false)
    onStartSample?.()
  }

  const current = STEPS[step]

  return (
    <>
      <button className="guide-trigger" type="button" onClick={showGuide}>
        <span>?</span> 怎么用
      </button>

      {open && (
        <div className="guide-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
          <section className="guide-dialog" role="dialog" aria-modal="true" aria-labelledby="guide-title">
            <button className="guide-skip" type="button" onClick={close}>跳过</button>
            <div className="guide-progress" aria-label={`第 ${step + 1} 步，共 ${STEPS.length} 步`}>
              {STEPS.map((item, index) => <span key={item.eyebrow} className={index <= step ? "active" : ""} />)}
            </div>
            <span className="guide-eyebrow">{current.eyebrow}</span>
            <h2 id="guide-title">{current.title}</h2>
            <p className="guide-description">{current.description}</p>
            <ul className="guide-points">
              {current.points.map((point, index) => (
                <li key={point}><b>{index + 1}</b><span>{point}</span></li>
              ))}
            </ul>
            <div className="guide-actions">
              <button type="button" className="guide-back" disabled={step === 0} onClick={() => setStep((value) => Math.max(0, value - 1))}>上一步</button>
              {step < STEPS.length - 1 ? (
                <button type="button" className="guide-next" onClick={() => setStep((value) => Math.min(STEPS.length - 1, value + 1))}>知道了，继续</button>
              ) : (
                <button type="button" className="guide-next" onClick={finish}>{onStartSample ? "用示例开始" : "知道了，开始体验"}</button>
              )}
            </div>
            {step === STEPS.length - 1 && onStartSample && (
              <button className="guide-self-start" type="button" onClick={() => { markSeen(); setOpen(false) }}>
                我自己输入一个决定
              </button>
            )}
          </section>
        </div>
      )}
    </>
  )
}
