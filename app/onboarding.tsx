"use client"

import { useEffect, useRef, useState } from "react"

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
  const [direction, setDirection] = useState<"forward" | "back">("forward")
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const dismiss = useRef<HTMLButtonElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const isLast = step === STEPS.length - 1

  useEffect(() => {
    const modal = dialog.current
    if (!open || !modal) return
    modal.showModal()
    dismiss.current?.focus()
    return () => modal.close()
  }, [open])

  const close = () => {
    dialog.current?.close()
    setOpen(false)
    trigger.current?.focus()
  }

  const showGuide = () => {
    setStep(0)
    setDirection("forward")
    setOpen(true)
  }

  const move = (offset: -1 | 1) => {
    setDirection(offset === 1 ? "forward" : "back")
    setStep((value) => Math.min(STEPS.length - 1, Math.max(0, value + offset)))
    if (offset === -1 && step === 1) next.current?.focus()
  }

  const finish = () => {
    close()
    onStartSample?.()
  }

  const current = STEPS[step]

  return (
    <>
      <button ref={trigger} className="guide-trigger" type="button" onClick={showGuide} aria-haspopup="dialog" aria-expanded={open}>
        <span aria-hidden="true">?</span> 怎么用
      </button>

      {open && (
        <dialog
          ref={dialog}
          className="guide-backdrop"
          aria-labelledby="guide-title"
          onCancel={(event) => { event.preventDefault(); close() }}
          onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}
          onKeyDown={(event) => {
            if (event.key !== "Tab") return
            const edge = event.shiftKey ? dismiss.current : next.current
            if (document.activeElement !== edge) return
            event.preventDefault()
            const destination = event.shiftKey ? next.current : dismiss.current
            destination?.focus()
          }}
        >
          <section className="guide-dialog">
            <button ref={dismiss} className="guide-skip" type="button" onClick={close}>关闭指南</button>
            <div className="guide-progress" aria-label={`第 ${step + 1} 步，共 ${STEPS.length} 步`}>
              {STEPS.map((item, index) => <span key={item.eyebrow} className={index <= step ? "active" : ""} />)}
            </div>
            <div className="guide-step-region" aria-live="polite" aria-atomic="true">
              <div key={step} className="guide-step" data-direction={direction}>
                <span className="guide-eyebrow">{current.eyebrow}</span>
                <h2 id="guide-title">{current.title}</h2>
                <p className="guide-description">{current.description}</p>
                <ul className="guide-points">
                  {current.points.map((point, index) => (
                    <li key={point}><b>{index + 1}</b><span>{point}</span></li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="guide-actions">
              <button type="button" className="guide-back" disabled={step === 0} onClick={() => move(-1)}>上一步</button>
              {isLast && onStartSample && <button type="button" className="guide-close-action" onClick={close}>关闭</button>}
              <button ref={next} type="button" className="guide-next" onClick={isLast ? (onStartSample ? finish : close) : () => move(1)}>
                {isLast ? (onStartSample ? "用示例开始" : "关闭") : "知道了，继续"}
              </button>
            </div>
          </section>
        </dialog>
      )}
    </>
  )
}
