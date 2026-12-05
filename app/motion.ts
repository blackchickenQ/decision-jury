const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches
}

export function motionDelay(durationMs: number) {
  if (durationMs <= 0 || prefersReducedMotion()) return Promise.resolve()
  return new Promise<void>((resolve) => window.setTimeout(resolve, durationMs))
}

export function motionScrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "auto" : "smooth"
}
