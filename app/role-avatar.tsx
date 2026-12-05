/* eslint-disable @next/next/no-img-element */

type RoleAvatarProps = {
  kind: "liu" | "synthesis" | "prosecutor" | "evidence" | "note" | "guide"
  className?: string
  label?: string
}

const ROLES: Record<RoleAvatarProps["kind"], { label: string; src: string; className: string }> = {
  liu: {
    label: "刘看山 · 证据引导员",
    src: "/characters/liukanshan.png",
    className: "ra-liu",
  },
  synthesis: {
    label: "刘看山合议席",
    src: "/characters/liukanshan.png",
    className: "ra-synthesis",
  },
  prosecutor: {
    label: "反方检察官",
    src: "/characters/observer.png",
    className: "ra-prosecutor",
  },
  evidence: {
    label: "证物审查员",
    src: "/characters/winner.png",
    className: "ra-evidence",
  },
  note: {
    label: "刘看山的看山笔记",
    src: "/characters/liukanshan-wave.png",
    className: "ra-note",
  },
  guide: {
    label: "刘看山 · 主持",
    src: "/characters/liukanshan.png",
    className: "ra-guide",
  },
}

export default function RoleAvatar({ kind, className = "", label }: RoleAvatarProps) {
  const role = ROLES[kind]
  const accessibleLabel = label ?? role.label

  return (
    <span
      className={`role-avatar ${role.className} ${className}`.trim()}
      role="img"
      aria-label={accessibleLabel}
      title={accessibleLabel}
    >
      <img src={role.src} alt={accessibleLabel} />
    </span>
  )
}
