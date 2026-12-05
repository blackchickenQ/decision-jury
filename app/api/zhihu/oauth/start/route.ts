import { NextResponse, type NextRequest } from "next/server"
import {
  buildOAuthReturnUrl,
  buildZhihuAuthorizeUrl,
  createZhihuOAuthState,
  getOrCreateZhihuOAuthSession,
  getZhihuOAuthSettings,
  isPublicHttpsRequest,
  safeHearingReturnTo,
  setZhihuOAuthError,
} from "../../../../lib/zhihu-oauth"

function noStore(response: NextResponse) {
  response.headers.set("Cache-Control", "no-store")
  response.headers.set("Pragma", "no-cache")
  response.headers.set("Referrer-Policy", "no-referrer")
  return response
}

export async function GET(request: NextRequest) {
  const session = await getOrCreateZhihuOAuthSession(request)
  session.returnTo = safeHearingReturnTo(request.nextUrl.searchParams.get("returnTo"))
  session.token = null
  session.expiresAt = null
  session.error = null
  session.stateVerified = null

  const settings = getZhihuOAuthSettings()
  if (!settings.configured) {
    const message = !settings.callbackConfigured
      ? "OAuth 回调地址尚未配置为公网 HTTPS 地址。"
      : "知乎 OAuth 的 App ID 或 App Key 尚未配置。"
    setZhihuOAuthError(session, "OAUTH_NOT_CONFIGURED", message)
    return noStore(NextResponse.redirect(buildOAuthReturnUrl(request, session, "error"), 302))
  }

  if (!isPublicHttpsRequest(request)) {
    setZhihuOAuthError(
      session,
      "PUBLIC_HTTPS_REQUIRED",
      "本地页面只能预览。请在公网 HTTPS Demo 中连接知乎账号。",
    )
    return noStore(NextResponse.redirect(buildOAuthReturnUrl(request, session, "error"), 302))
  }

  const state = createZhihuOAuthState(session)
  const response = NextResponse.redirect(buildZhihuAuthorizeUrl(settings, state), 302)
  return noStore(response)
}
