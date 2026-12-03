/* eslint-disable @next/next/no-img-element */

type WitnessAvatarProps = {
  index: number
  className?: string
  label?: string
}

const CHARACTERS = [
  { name: "证人一 · 失败者", src: "/characters/loser.png", action: "/characters/loser-sigh.png", motion: "sigh" },
  { name: "证人二 · 旁观者", src: "/characters/observer.png", action: "/characters/observer-dismiss.png", motion: "dismiss" },
  { name: "证人三 · 成功者", src: "/characters/winner.png", action: "/characters/winner-cheer.png", motion: "cheer" },
]

export default function WitnessAvatar({
  index,
  className = "",
  label,
}: WitnessAvatarProps) {
  const safeIndex = ((index % CHARACTERS.length) + CHARACTERS.length) % CHARACTERS.length
  const character = CHARACTERS[safeIndex]
  const accessibleLabel = label ?? character.name

  return (
    <span
      className={`witness-avatar wa-phase-${safeIndex} wa-motion-${character.motion} ${className}`.trim()}
      role="img"
      aria-label={accessibleLabel}
      title={accessibleLabel}
    >
      <img className="wa-img wa-img-idle" src={character.src} alt={accessibleLabel} />
      <img className="wa-img wa-img-action" src={character.action} alt="" aria-hidden="true" />
      <b className="wa-badge">{safeIndex + 1}</b>
    </span>
  )
}
