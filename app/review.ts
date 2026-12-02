// 14 天复盘记录：裁决页写入，首页到期弹出提醒。
// 存于 localStorage 的 jury_review 键，纯前端，无服务端会话。
export type ReviewRecord = {
  id: string
  decision: string
  verdict: string
  createdAt: string
  reviewAt: string
  status: "pending" | "done"
  doneAt?: string
  note?: string
}

const STORAGE_KEY = "jury_review"
const DAY = 24 * 60 * 60 * 1000

function isBrowser() {
  return typeof window !== "undefined"
}

export function readReviews(): ReviewRecord[] {
  if (!isBrowser()) return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as ReviewRecord[]) : []
  } catch {
    return []
  }
}

function writeReviews(reviews: ReviewRecord[]) {
  if (!isBrowser()) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(reviews))
  } catch {
    // storage unavailable — ignore, feature degrades silently
  }
}

export function addReview(input: { decision: string; verdict: string }): ReviewRecord {
  const now = Date.now()
  const record: ReviewRecord = {
    id: `${now}`,
    decision: input.decision,
    verdict: input.verdict,
    createdAt: new Date(now).toISOString(),
    reviewAt: new Date(now + 14 * DAY).toISOString(),
    status: "pending",
  }
  writeReviews([...readReviews(), record])
  return record
}

export function hasReviewFor(verdict: string): boolean {
  return readReviews().some((item) => item.verdict === verdict && item.status === "pending")
}

export function getReviewFor(verdict: string): ReviewRecord | null {
  return readReviews().find((item) => item.verdict === verdict && item.status === "pending") ?? null
}

// 返回最早一条已到期、尚未完成的复盘；到期即可在首页提醒。
export function getDueReview(): ReviewRecord | null {
  const now = Date.now()
  const due = readReviews()
    .filter((item) => item.status === "pending" && new Date(item.reviewAt).getTime() <= now)
    .sort((a, b) => new Date(a.reviewAt).getTime() - new Date(b.reviewAt).getTime())
  return due[0] ?? null
}

export function completeReview(id: string, note?: string) {
  writeReviews(
    readReviews().map((item) =>
      item.id === id ? { ...item, status: "done" as const, doneAt: new Date().toISOString(), note } : item,
    ),
  )
}

export function formatDate(iso?: string): string {
  if (!iso) return ""
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
}
