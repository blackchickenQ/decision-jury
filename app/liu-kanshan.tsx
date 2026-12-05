/* eslint-disable @next/next/no-img-element */
type LiuKanshanProps = {
  className?: string
  pose?: "guide" | "thinking" | "verdict"
  label?: string
}

export default function LiuKanshan({
  className = "",
  pose = "guide",
  label = "刘看山，问定 · 决策陪审团引导员",
}: LiuKanshanProps) {
  return (
    <span
      className={`liu-kanshan liu-kanshan-${pose} ${className}`}
      role="img"
      aria-label={label}
    >
      <img className="liu-kanshan-img liu-kanshan-idle" src="/characters/liukanshan.png" alt={label} />
      <img className="liu-kanshan-img liu-kanshan-action" src="/characters/liukanshan-wave.png" alt="" aria-hidden="true" />
      <span className="liu-kanshan-pose-mark" aria-hidden="true" />
    </span>
  )
}
