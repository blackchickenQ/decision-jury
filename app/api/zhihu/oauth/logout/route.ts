import { NextResponse } from "next/server"
import { deleteZhihuOAuthSession } from "../../../../lib/zhihu-oauth"

export async function POST() {
  await deleteZhihuOAuthSession()
  return NextResponse.json({ ok: true }, {
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
    },
  })
}
