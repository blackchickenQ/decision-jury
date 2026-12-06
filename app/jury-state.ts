export const JURY_EDIT_DRAFT_KEY = "jury_edit_question_draft"
const LEGACY_STATE_VERSION = "2026-12-02-five-witness-v5"
const ACTIVE_CASE_KEY = "jury_active_case"
const MIGRATED_CASE_KEY = "jury_migrated_case"

const LEGACY_RESULT_KEYS = [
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
  "jury_asked",
] as const

type CaseKey = (typeof LEGACY_RESULT_KEYS)[number] | "jury_case" | "jury_checklist"

export function juryCaseStorage(caseId: string) {
  const prefix = `jury:case:${caseId}:`
  return {
    getItem: (key: CaseKey) => localStorage.getItem(prefix + key),
    setItem: (key: CaseKey, value: string) => localStorage.setItem(prefix + key, value),
    removeItem: (key: CaseKey) => localStorage.removeItem(prefix + key),
  }
}

export function juryCaseHref(path: string, caseId: string) {
  return `${path}?${new URLSearchParams({ case: caseId })}`
}

export function createJuryCase(file: { decision: string; reason: string }) {
  const caseId = crypto.randomUUID?.() ?? Array.from(
    crypto.getRandomValues(new Uint32Array(4)),
    (value) => value.toString(16).padStart(8, "0"),
  ).join("")
  juryCaseStorage(caseId).setItem("jury_case", JSON.stringify({ ...file, createdAt: new Date().toISOString() }))
  localStorage.setItem(ACTIVE_CASE_KEY, caseId)
  return caseId
}

export function resolveJuryCaseId(requestedId: string): string | null {
  const activeId = localStorage.getItem(ACTIVE_CASE_KEY)
  const caseId = requestedId || activeId
  if (caseId && juryCaseStorage(caseId).getItem("jury_case")) return caseId

  // Older builds used a timestamp in the URL but kept only one case in storage.
  // Adopt that case once and never read the shared slots for another case.
  if (localStorage.getItem(MIGRATED_CASE_KEY) || (requestedId && !/^\d{13}$/.test(requestedId))) return null
  const legacyDecision = localStorage.getItem("jury_decision")
  const raw = localStorage.getItem("jury_case") || (legacyDecision && JSON.stringify({
    decision: legacyDecision,
    reason: localStorage.getItem("jury_reason") || "",
  }))
  if (!raw) return null

  const legacyId = requestedId || "legacy"
  const storage = juryCaseStorage(legacyId)
  if (localStorage.getItem("jury_state_version") === LEGACY_STATE_VERSION) {
    for (const key of LEGACY_RESULT_KEYS) {
      const value = localStorage.getItem(key)
      if (value !== null) storage.setItem(key, value)
    }
  }
  storage.setItem("jury_case", raw)
  localStorage.setItem(MIGRATED_CASE_KEY, legacyId)
  if (!activeId) localStorage.setItem(ACTIVE_CASE_KEY, legacyId)
  return legacyId
}
