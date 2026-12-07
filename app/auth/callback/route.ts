import { NextResponse, type NextRequest } from "next/server"
import {
  buildOAuthReturnUrl,
  exchangeZhihuAuthorizationCode,
  getOrCreateZhihuOAuthSession,
  isPublicHttpsRequest,
  setZhihuOAuthError,
  verifyZhihuOAuthState,
  ZhihuOAuthFlowError,
} from "../../lib/zhihu-oauth"

function noStore(response: NextResponse) {
  response.headers.set("Cache-Control", "no-store")
  response.headers.set("Pragma", "no-cache")
  response.headers.set("Referrer-Policy", "no-referrer")
  return response
}

export async function GET(request: NextRequest) {
  if (!isPublicHttpsRequest(request)) {
    const session = await getOrCreateZhihuOAuthSession(request)
    setZhihuOAuthError(session, "PUBLIC_HTTPS_REQUIRED", "知乎 OAuth 回调只能由公网 HTTPS 地址完成。")
    return noStore(NextResponse.redirect(buildOAuthReturnUrl(request, session, "error"), 302))
  }

  const session = await getOrCreateZhihuOAuthSession(request)
  const code = request.nextUrl.searchParams.get("authorization_code")
    || request.nextUrl.searchParams.get("code")
  const returnedState = request.nextUrl.searchParams.get("state")

  if (!code) {
    setZhihuOAuthError(session, "CODE_MISSING", "知乎授权回调缺少一次性授权码，请重新连接。")
    return noStore(NextResponse.redirect(buildOAuthReturnUrl(request, session, "error"), 302))
  }

  const stateCheck = verifyZhihuOAuthState(session, returnedState)
  if (!stateCheck.ok) {
    setZhihuOAuthError(session, "STATE_MISMATCH", "授权请求已失效，请重新连接知乎。")
    return noStore(NextResponse.redirect(buildOAuthReturnUrl(request, session, "error"), 302))
  }

  try {
    const authorization = await exchangeZhihuAuthorizationCode(code)
    session.token = authorization.token
    session.profile = undefined
    session.expiresAt = authorization.expiresAt
    session.stateVerified = stateCheck.verified
    session.error = null
    return noStore(NextResponse.redirect(buildOAuthReturnUrl(request, session, "success"), 302))
  } catch (error) {
    if (error instanceof ZhihuOAuthFlowError) {
      setZhihuOAuthError(session, error.code, error.message)
    } else {
      setZhihuOAuthError(session, "OAUTH_FAILED", "知乎账号连接失败，请稍后重新尝试。")
    }
    return noStore(NextResponse.redirect(buildOAuthReturnUrl(request, session, "error"), 302))
  }
}
