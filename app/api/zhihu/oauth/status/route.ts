import { NextResponse, type NextRequest } from "next/server"
import {
  getAuthorizedZhihuToken,
  getZhihuOAuthSession,
  getZhihuOAuthSettings,
  isPublicHttpsRequest,
} from "../../../../lib/zhihu-oauth"

export async function GET(request: NextRequest) {
  const session = await getZhihuOAuthSession()
  const settings = getZhihuOAuthSettings()
  const loginAvailable = settings.configured && isPublicHttpsRequest(request)
  const token = getAuthorizedZhihuToken(session)
  if (token && session && !session.profile && request.nextUrl.searchParams.get("profile") === "1" && process.env.ZHIHU_ACCESS_SECRET) {
    try {
      const res = await fetch("https://openapi.zhihu.com/user", {
        headers: {
          Authorization: `Bearer ${process.env.ZHIHU_ACCESS_SECRET.trim()}`,
          "X-OAuth-Token": token,
          "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
          "Content-Type": "application/json",
        },
        cache: "no-store", signal: AbortSignal.timeout(3500), redirect: "error",
      })
      if (res.ok) {
        const payload = await res.json()
        const user = payload?.data ?? payload?.Data ?? payload?.user
        const name = user?.name || user?.Fullname || user?.fullname
        const avatar = user?.avatar_url || user?.AvatarUrl
        if (session.token === token && (name || avatar)) session.profile = {
          name: typeof name === "string" ? name.trim().slice(0, 80) : "",
          avatarUrl: typeof avatar === "string" && /^https:\/\//i.test(avatar) ? avatar : "",
        }
      }
    } catch { /* Profile availability does not determine login state. */ }
  }

  return NextResponse.json({
    configured: settings.configured,
    callbackConfigured: settings.callbackConfigured,
    loginAvailable,
    authorized: Boolean(token),
    profile: token && request.nextUrl.searchParams.get("profile") === "1" ? session?.profile ?? null : null,
    expiresAt: session?.expiresAt ? new Date(session.expiresAt).toISOString() : null,
    stateVerified: session?.stateVerified ?? null,
    error: session?.error ?? null,
  }, {
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
