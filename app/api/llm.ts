// 共享的大模型调用：主模型失败（429 限流 / 5xx / 超时 / 网络异常）时，
// 自动用同一把 key 切换到备用免费模型重试一次。
// glm-4.5-flash 已实测：同 key 可调、response_format=json_object 输出合法。
const CHAT_URL = "https://open.bigmodel.cn/api/paas/v4/chat/completions"
const PRIMARY_MODEL = "glm-4-flash"
const FALLBACK_MODEL = "glm-4.5-flash"

export type ChatMessage = { role: string; content: string }
export type ChatParams = {
  messages: ChatMessage[]
  temperature: number
  maxTokens: number
  timeoutMs: number
}
export type ChatResult = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any
  model: string
}

async function requestOnce(model: string, params: ChatParams, apiKey: string) {
  // 备用模型 glm-4.5-flash 是推理模型，会先消耗 token 输出 reasoning_content 再给正文。
  // 若沿用主模型的小预算（如相关性审查的 160），推理会把预算耗尽导致 content 为空。
  // 因此对备用模型设一个保底预算，确保它有余量吐出合法 JSON。
  const maxTokens = model === FALLBACK_MODEL ? Math.max(params.maxTokens, 640) : params.maxTokens
  const response = await fetch(CHAT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: params.messages,
      temperature: params.temperature,
      max_tokens: maxTokens,
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(params.timeoutMs),
  })
  if (!response.ok) {
    throw new Error(`${model} HTTP ${response.status}`)
  }
  return response.json()
}

// 从模型返回的文本中提取首个结构完整的 JSON 对象。
// 兼容模型在 JSON 前后附带说明文字、以及结尾多出闭合括号的情况。
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const text = String(raw || "")
  const start = text.indexOf("{")
  if (start < 0) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === "\"") inString = false
      continue
    }
    if (char === "\"") inString = true
    else if (char === "{") depth += 1
    else if (char === "}") {
      depth -= 1
      if (depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(start, index + 1))
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed
        } catch {
          return null
        }
      }
    }
  }
  return null
}

export async function callChatJson(params: ChatParams): Promise<ChatResult | null> {
  const apiKey = process.env.ZHIPU_API_KEY
  if (!apiKey) return null
  for (const model of [PRIMARY_MODEL, FALLBACK_MODEL]) {
    try {
      const data = await requestOnce(model, params, apiKey)
      if (model === FALLBACK_MODEL) console.warn("[llm] 主模型不可用，本次已由 glm-4.5-flash 备用模型完成")
      return { data, model }
    } catch (error) {
      console.warn(`[llm] ${model} 调用失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return null
}
