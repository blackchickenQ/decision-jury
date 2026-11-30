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
      max_tokens: params.maxTokens,
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(params.timeoutMs),
  })
  if (!response.ok) {
    throw new Error(`${model} HTTP ${response.status}`)
  }
  return response.json()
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
