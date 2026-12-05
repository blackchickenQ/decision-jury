import { NextResponse, type NextRequest } from "next/server"
import {
  getAuthorizedZhihuToken,
  getOrCreateZhihuOAuthSession,
  getZhihuOAuthSettings,
  isPublicHttpsRequest,
} from "../../../../lib/zhihu-oauth"

export async function GET(request: NextRequest) {
  const session = await getOrCreateZhihuOAuthSession(request)
  const settings = getZhihuOAuthSettings()
  const loginAvailable = settings.configured && isPublicHttpsRequest(request)
  const token = getAuthorizedZhihuToken(session)

  return NextResponse.json({
    configured: settings.configured,
    callbackConfigured: settings.callbackConfigured,
    loginAvailable,
    authorized: Boolean(token),
    expiresAt: session.expiresAt ? new Date(session.expiresAt).toISOString() : null,
    stateVerified: session.stateVerified,
    error: session.error,
  }, {
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
