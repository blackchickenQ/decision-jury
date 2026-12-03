import { callChatJson } from "../llm"

type CaseFile = {
  decision?: string
  reason?: string
  constraint?: string
  mode?: string
}

type Focus = {
  coreUnknown: string
  why: string
  ignore: string[]
}

function fallbackFocus(caseFile: CaseFile): Focus {
  const decision = caseFile.decision || "这个决定"
  const reason = caseFile.reason || "当前判断"
  return {
    coreUnknown: `「${reason}」是否真的会转化为可观察的行动或付费？`,
    why: `它直接决定「${decision}」是否值得继续投入，而不是只证明想法听起来合理。`,
    ignore: ["长期市场天花板", "一次性投入是否显得勇敢", "没有行为证据的行业预测"],
  }
}

export async function POST(req: Request) {
  let caseFile: CaseFile = {}
  try {
    const body = await req.json()
    caseFile = body.caseFile || {}
    if (!String(caseFile.decision || "").trim()) {
      return Response.json({ error: "缺少要审理的决定" }, { status: 400 })
    }

    const fallback = fallbackFocus(caseFile)
    if (!process.env.ZHIPU_API_KEY) {
      return Response.json({ focus: fallback, warning: "模型暂不可用，当前使用规则生成的审理焦点。" })
    }

    const systemPrompt = `你是决策陪审团的审题员。你的任务不是给建议，而是从用户的决定中找出本轮唯一值得验证的核心未知。

只输出 JSON：
{
  "coreUnknown": "一个可以通过行动观察或证伪的问题，45 字以内",
  "why": "为什么这个未知最可能改变决定，50 字以内",
  "ignore": ["本轮暂时不讨论的问题，最多 3 条"]
}

要求：
1. coreUnknown 必须是一个具体问题，不能写“是否可行”“如何成功”这类空泛表述。
2. 优先验证用户最依赖的理由是否成立于现实行为，其次才是长期上限。
3. 本轮只允许一个核心未知，不要把成本、能力、需求、长期发展全部塞进去。`

    const generated = await callChatJson({
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `【决定】${caseFile.decision || ""}
【最依赖的理由或最担心的失败】${caseFile.reason || "未提供"}
【底线或限制】${caseFile.constraint || "未提供"}`,
        },
      ],
      temperature: 0.1,
      maxTokens: 260,
      timeoutMs: 15000,
    })
    if (!generated) return Response.json({ focus: fallback })

    const raw = String(generated.data.choices?.[0]?.message?.content || "").replace(/```json|```/g, "").trim()
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const coreUnknown = typeof parsed.coreUnknown === "string" ? parsed.coreUnknown.trim() : ""
    const why = typeof parsed.why === "string" ? parsed.why.trim() : ""
    const ignore = Array.isArray(parsed.ignore)
      ? parsed.ignore.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 3)
      : []
    if (!coreUnknown || !why) return Response.json({ focus: fallback })

    return Response.json({
      focus: {
        coreUnknown: coreUnknown.slice(0, 80),
        why: why.slice(0, 100),
        ignore: ignore.length ? ignore : fallback.ignore,
      },
    })
  } catch {
    return Response.json({ focus: fallbackFocus(caseFile) })
  }
}
