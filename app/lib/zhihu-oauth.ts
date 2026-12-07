import { randomBytes, timingSafeEqual } from "node:crypto"
import { cookies } from "next/headers"
import type { NextRequest } from "next/server"

export const ZHIHU_OAUTH_COOKIE = "decision_jury_zhihu_session"
export const ZHIHU_COLLECTIONS_URL = "https://developer.zhihu.com/api/v1/user/collections"

const AUTHORIZE_URL = "https://openapi.zhihu.com/authorize"
const ACCESS_TOKEN_URL = "https://openapi.zhihu.com/access_token"
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8
const AUTHORIZATION_MAX_AGE_MS = 10 * 60 * 1000

export type ZhihuOAuthError = {
  code: string
  message: string
}

export type ZhihuOAuthSession = {
  profile?: { name: string; avatarUrl: string }
  id: string
  token: string | null
  expiresAt: number | null
  state: string | null
  stateExpiresAt: number
  stateVerified: boolean | null
  returnTo: string
  error: ZhihuOAuthError | null
  lastSeenAt: number
}

type ZhihuOAuthGlobal = typeof globalThis & {
  __decisionJuryZhihuOAuthSessions?: Map<string, ZhihuOAuthSession>
}

const globalStore = globalThis as ZhihuOAuthGlobal
const sessions = globalStore.__decisionJuryZhihuOAuthSessions
  ?? (globalStore.__decisionJuryZhihuOAuthSessions = new Map<string, ZhihuOAuthSession>())

export class ZhihuOAuthFlowError extends Error {
  code: string
  status: number

  constructor(code: string, message: string, status = 502) {
    super(message)
    this.name = "ZhihuOAuthFlowError"
    this.code = code
    this.status = status
  }
}

export type ZhihuOAuthSettings = {
  appId: string
  appKey: string
  redirectUri: string
  configured: boolean
  callbackConfigured: boolean
}

function pruneSessions() {
  const now = Date.now()
  sessions.forEach((session, id) => {
    const tokenExpired = session.expiresAt !== null && session.expiresAt <= now
    const stale = now - session.lastSeenAt > SESSION_MAX_AGE_SECONDS * 1000
    if (tokenExpired || stale) sessions.delete(id)
  })
}

function cookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
    priority: "high" as const,
  }
}

function newSession(id: string): ZhihuOAuthSession {
  return {
    id,
    token: null,
    expiresAt: null,
    state: null,
    stateExpiresAt: 0,
    stateVerified: null,
    returnTo: "/hearing",
    error: null,
    lastSeenAt: Date.now(),
  }
}

function forwardedProtocol(request: NextRequest) {
  return (request.headers.get("x-forwarded-proto") || request.nextUrl.protocol)
    .split(",")[0]
    .trim()
    .toLowerCase()
    .replace(/:$/, "")
}

export function isLocalHostname(hostname: string) {
  const value = hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (value === "localhost" || value.endsWith(".localhost") || value === "::1") return true
  if (/^127\./.test(value) || /^10\./.test(value) || /^192\.168\./.test(value)) return true
  const private172 = value.match(/^172\.(\d{1,3})\./)
  return Boolean(private172 && Number(private172[1]) >= 16 && Number(private172[1]) <= 31)
}

function isPublicCallbackUrl(value: string) {
  if (!value) return false
  try {
    const url = new URL(value)
    return url.protocol === "https:"
      && !isLocalHostname(url.hostname)
      && url.pathname === "/auth/callback"
      && !url.username && !url.password && !url.search && !url.hash
  } catch {
    return false
  }
}

export function isPublicHttpsRequest(request: NextRequest) {
  const { callbackConfigured, redirectUri } = getZhihuOAuthSettings()
  if (!callbackConfigured) return false
  const publicHost = new URL(redirectUri).host
  const requestHosts = [
    request.nextUrl.host,
    request.headers.get("host"),
    request.headers.get("x-forwarded-host")?.split(",")[0],
  ]
  if (!requestHosts.some((host) => host?.trim().toLowerCase() === publicHost)) return false

  // EdgeOne terminates HTTPS before forwarding to Next.js. Production must
  // enforce HTTPS at ingress for the configured callback host.
  return request.nextUrl.protocol === "https:" || forwardedProtocol(request) === "https"
    || process.env.NODE_ENV === "production"
}

export function oauthCookieIsSecure(request: NextRequest) {
  return isPublicHttpsRequest(request)
}

export function getZhihuOAuthSettings(): ZhihuOAuthSettings {
  const appId = String(process.env.ZHIHU_OAUTH_APP_ID || "").trim()
  const appKey = String(process.env.ZHIHU_OAUTH_APP_KEY || "").trim()
  const redirectUri = String(process.env.ZHIHU_OAUTH_REDIRECT_URI || "").trim()
  const appCredentialsConfigured = /^\d+$/.test(appId) && Boolean(appKey)
  const callbackConfigured = isPublicCallbackUrl(redirectUri)
  return {
    appId,
    appKey,
    redirectUri,
    configured: appCredentialsConfigured && callbackConfigured,
    callbackConfigured,
  }
}

export function safeOAuthReturnTo(value: string | null | undefined, fallback = "/hearing") {
  if (value === "/" || value === "/start") return value
  if (!value || !value.startsWith("/")) return fallback
  try {
    const url = new URL(value, "https://decision-jury.invalid")
    if (url.origin !== "https://decision-jury.invalid" || url.pathname !== "/hearing") return fallback
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}

export async function getOrCreateZhihuOAuthSession(request: NextRequest) {
  pruneSessions()
  const cookieStore = await cookies()
  const existingId = cookieStore.get(ZHIHU_OAUTH_COOKIE)?.value
  if (existingId) {
    const existing = sessions.get(existingId)
    if (existing) {
      existing.lastSeenAt = Date.now()
      return existing
    }
  }

  const id = randomBytes(32).toString("base64url")
  const session = newSession(id)
  sessions.set(id, session)
  cookieStore.set(ZHIHU_OAUTH_COOKIE, id, cookieOptions(oauthCookieIsSecure(request)))
  return session
}

export async function getZhihuOAuthSession() {
  pruneSessions()
  const cookieStore = await cookies()
  const id = cookieStore.get(ZHIHU_OAUTH_COOKIE)?.value
  if (!id) return null
  const session = sessions.get(id)
  if (session) session.lastSeenAt = Date.now()
  return session ?? null
}

export async function deleteZhihuOAuthSession() {
  const cookieStore = await cookies()
  const id = cookieStore.get(ZHIHU_OAUTH_COOKIE)?.value
  if (id) sessions.delete(id)
  cookieStore.delete(ZHIHU_OAUTH_COOKIE)
}

export function setZhihuOAuthError(session: ZhihuOAuthSession, code: string, message: string) {
  session.error = {
    code: String(code).slice(0, 60),
    message: String(message).slice(0, 200),
  }
}

export function getAuthorizedZhihuToken(session: ZhihuOAuthSession | null) {
  if (!session?.token) return null
  if (session.expiresAt !== null && session.expiresAt <= Date.now()) {
    session.token = null
    session.expiresAt = null
    setZhihuOAuthError(session, "TOKEN_EXPIRED", "知乎授权已过期，请重新连接。")
    return null
  }
  return session.token
}

export function createZhihuOAuthState(session: ZhihuOAuthSession) {
  const state = randomBytes(24).toString("base64url")
  session.state = state
  session.stateExpiresAt = Date.now() + AUTHORIZATION_MAX_AGE_MS
  return state
}

export function verifyZhihuOAuthState(session: ZhihuOAuthSession, returnedState: string | null) {
  const expected = session.state
  const expiresAt = session.stateExpiresAt
  session.state = null
  session.stateExpiresAt = 0
  if (!expected || expiresAt <= Date.now()) {
    return { ok: false, verified: false }
  }
  if (!returnedState) {
    return { ok: true, verified: false }
  }
  const left = Buffer.from(expected)
  const right = Buffer.from(returnedState)
  const matches = left.length === right.length && timingSafeEqual(left, right)
  session.stateVerified = matches
  return { ok: matches, verified: matches }
}

export function buildZhihuAuthorizeUrl(settings: ZhihuOAuthSettings, state: string) {
  const url = new URL(AUTHORIZE_URL)
  url.searchParams.set("redirect_uri", settings.redirectUri)
  url.searchParams.set("app_id", settings.appId)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)
  return url
}

export function buildOAuthReturnUrl(
  request: NextRequest,
  session: ZhihuOAuthSession,
  result: "success" | "error",
) {
  const settings = getZhihuOAuthSettings()
  const origin = isPublicHttpsRequest(request) && settings.callbackConfigured
    ? new URL(settings.redirectUri).origin
    : request.nextUrl.origin
  const target = new URL(session.returnTo || "/hearing", origin)
  target.searchParams.set("oauth", result)
  if (result === "success" && target.pathname === "/hearing") target.searchParams.set("evidence", "1")
  return target
}

function nestedAccessToken(payload: unknown) {
  const record = payload && typeof payload === "object" ? payload as Record<string, unknown> : {}
  const data = record.data && typeof record.data === "object"
    ? record.data as Record<string, unknown>
    : record.Data && typeof record.Data === "object"
      ? record.Data as Record<string, unknown>
      : null
  const token = record.access_token ?? data?.access_token
  const expiresIn = record.expires_in ?? data?.expires_in
  return {
    token: typeof token === "string" ? token : "",
    expiresIn: Number(expiresIn),
  }
}

export async function exchangeZhihuAuthorizationCode(code: string) {
  const settings = getZhihuOAuthSettings()
  if (!settings.configured) {
    throw new ZhihuOAuthFlowError(
      "OAUTH_NOT_CONFIGURED",
      "知乎 OAuth 尚未配置完整，请检查 App ID、App Key 与公网回调地址。",
      503,
    )
  }

  const body = new URLSearchParams({
    app_id: settings.appId,
    app_key: settings.appKey,
    grant_type: "authorization_code",
    redirect_uri: settings.redirectUri,
    code,
  })

  let response: Response
  try {
    response = await fetch(ACCESS_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      signal: AbortSignal.timeout(20000),
      cache: "no-store",
    })
  } catch {
    throw new ZhihuOAuthFlowError("TOKEN_EXCHANGE_NETWORK_ERROR", "暂时无法连接知乎授权服务，请稍后重试。")
  }

  if (!response.ok) {
    throw new ZhihuOAuthFlowError("TOKEN_EXCHANGE_FAILED", "知乎授权码换取登录凭证失败，请重新连接。", 502)
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ZhihuOAuthFlowError("TOKEN_EXCHANGE_INVALID_RESPONSE", "知乎授权服务返回了无法解析的响应。", 502)
  }

  const { token, expiresIn } = nestedAccessToken(payload)
  if (!token) {
    throw new ZhihuOAuthFlowError("TOKEN_MISSING", "知乎未返回用户登录凭证，请重新授权。", 502)
  }
  return {
    token,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : null,
  }
}

export async function fetchAuthorizedZhihuCollections(token: string, limit = 30) {
  const accessSecret = String(process.env.ZHIHU_ACCESS_SECRET || "").trim()
  if (!accessSecret) {
    throw new ZhihuOAuthFlowError(
      "ACCESS_SECRET_REQUIRED",
      "服务器尚未配置知乎开放平台 Access Secret，暂不能读取收藏。",
      503,
    )
  }

  const url = new URL(ZHIHU_COLLECTIONS_URL)
  url.searchParams.set("Limit", String(Math.max(1, Math.min(50, limit))))

  let response: Response
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessSecret}`,
        "X-OAuth-Token": token,
        "X-Request-Timestamp": Math.floor(Date.now() / 1000).toString(),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(20000),
      cache: "no-store",
    })
  } catch {
    throw new ZhihuOAuthFlowError("COLLECTIONS_NETWORK_ERROR", "读取收藏证物时网络请求失败，请稍后再试。")
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ZhihuOAuthFlowError("COLLECTIONS_INVALID_RESPONSE", "知乎收藏接口返回了无法解析的响应。", 502)
  }

  const record = payload && typeof payload === "object" ? payload as Record<string, unknown> : {}
  const code = record.Code ?? record.code
  const numericCode = code === undefined || code === null ? null : Number(code)
  if (numericCode === 20001) {
    throw new ZhihuOAuthFlowError("AUTHORIZATION_REQUIRED", "知乎登录已失效，请重新连接后提交收藏证物。", 401)
  }
  if (numericCode === 30001 || numericCode === 30002) {
    throw new ZhihuOAuthFlowError("RATE_LIMITED", "知乎接口额度或频率已达上限，请稍后再试。", 429)
  }
  if (!response.ok || (numericCode !== null && numericCode !== 0)) {
    throw new ZhihuOAuthFlowError("COLLECTIONS_FAILED", "知乎收藏接口暂时不可用，本次无法提交证物。", 502)
  }

  const data = record.Data && typeof record.Data === "object"
    ? record.Data as Record<string, unknown>
    : record.data && typeof record.data === "object"
      ? record.data as Record<string, unknown>
      : null
  const rawItems = data?.Items ?? data?.items
  if (!Array.isArray(rawItems)) {
    throw new ZhihuOAuthFlowError("COLLECTIONS_INVALID_RESPONSE", "知乎收藏接口没有返回收藏列表，请稍后再试。")
  }
  return rawItems
}
