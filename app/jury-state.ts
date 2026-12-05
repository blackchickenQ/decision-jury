export const JURY_STATE_VERSION = "2026-12-02-five-witness-v5"
const JURY_STATE_VERSION_KEY = "jury_state_version"

const RESULT_KEYS = [
  "jury_verdict",
  "jury_insights",
  "jury_focus",
  "jury_messages",
  "jury_witnesses",
  "jury_latest_round",
  "jury_excluded_urls",
  "jury_excluded_authors",
  "jury_active_witness_start",
  "jury_warning",
]

export function clearJuryResults() {
  RESULT_KEYS.forEach((key) => localStorage.removeItem(key))
  localStorage.setItem("jury_asked", "0")
}

export function markJuryStateVersion() {
  localStorage.setItem(JURY_STATE_VERSION_KEY, JURY_STATE_VERSION)
}

export function ensureJuryStateVersion() {
  if (localStorage.getItem(JURY_STATE_VERSION_KEY) === JURY_STATE_VERSION) return false
  clearJuryResults()
  markJuryStateVersion()
  return true
}
