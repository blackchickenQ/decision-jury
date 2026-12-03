"use client"

import { useEffect, useState } from "react"

const STORAGE_KEY = "jury_onboarding_seen_v2"

const STEPS = [
  {
    eyebrow: "01 / 它是什么",
    title: "不是问 AI “我该怎么办”",
    description: "这是一次决策预演。证人只谈真实经历；刘看山在每轮末尾负责合议，直接回答你的问题并标注推理。",
    points: ["证人负责可核对事实", "合议席负责直接回答", "最后给你一个现实行动"],
  },
  {
    eyebrow: "02 / 你要做什么",
    title: "只需要完成三个问题",
    description: "每一步都只回答一件事，不会让你在海量建议里自己找重点。",
    points: ["第 1 问：这件事最可能死在哪？", "第 2 问：这条经验什么时候不适用？", "第 3 问：7 天最小怎么验证？"],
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
