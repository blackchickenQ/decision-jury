/* eslint-disable @next/next/no-img-element */

type WitnessSpotlightProps = {
  witnessIndex: number
  name: string
  role?: string
  tag?: string
  active: boolean
}

const CHARACTERS = [
  { idle: "/characters/loser.png", action: "/characters/loser-sigh.png", motion: "sigh" },
  { idle: "/characters/observer.png", action: "/characters/observer-dismiss.png", motion: "dismiss" },
  { idle: "/characters/winner.png", action: "/characters/winner-cheer.png", motion: "cheer" },
]

export default function WitnessSpotlight({
  witnessIndex,
  name,
  role,
  tag,
  active,
}: WitnessSpotlightProps) {
  const safeIndex = ((witnessIndex % CHARACTERS.length) + CHARACTERS.length) % CHARACTERS.length
  const character = CHARACTERS[safeIndex]

  return (
    <aside
      className={`witness-spotlight sp-motion-${character.motion} ${active ? "sp-active" : ""}`}
      aria-hidden={!active}
    >
      <div className="sp-stage">
        <span className="sp-halo" aria-hidden="true" />
        <img className="sp-img sp-idle" src={character.idle} alt="" aria-hidden="true" />
        <img className="sp-img sp-action" src={character.action} alt="" aria-hidden="true" />
      </div>
      <div className="sp-caption">
        <span className="sp-kicker">{role || "证人"} · 正在发言</span>
        <strong>{name}</strong>
        {tag && <p>{tag}</p>}
      </div>
    </aside>
  )
}
