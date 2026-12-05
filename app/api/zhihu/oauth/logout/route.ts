import { NextResponse, type NextRequest } from "next/server"
import { deleteZhihuOAuthSession, getOrCreateZhihuOAuthSession } from "../../../../lib/zhihu-oauth"

export async function POST(request: NextRequest) {
  await getOrCreateZhihuOAuthSession(request)
  await deleteZhihuOAuthSession()
  return NextResponse.json({ ok: true }, {
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
    },
  })
}
