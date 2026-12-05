export type Mode = "single" | "compare" | "premortem"

export type ModeInfo = {
  id: Mode
  index: string
  name: string
  description: string
  icon: string
  question: string
  hook: string       // 一句钩子文案：让人一眼看懂这是一种独立玩法
  tagline: string    // 玩法标签（英文 + 中文）
  outcome: string    // 玩完会拿到什么
  bestFor: string    // 适合什么样的犹豫
}

export const MODES: ModeInfo[] = [
  {
    id: "single", index: "01", name: "单案对质",
    description: "一个决定，三轮质疑，找到最关键的验证动作",
    icon: "⚖", question: "你正在考虑什么决定？",
    hook: "一个决定，被三位证人追问三轮，逼出一个能执行的动作。",
    tagline: "THE CROSS-EXAMINATION · 交叉质询",
    outcome: "你会拿到：7 天最小实验 + 停止条件",
    bestFor: "适合：想清楚了却不敢拍板",
  },
  {
    id: "compare", index: "02", name: "二选一",
    description: "让经验分别支持 A / B，再找出反转条件",
    icon: "⚔", question: "你在哪两个选项之间犹豫？",
    hook: "同一段经历，先替 A 说话，再替 B 说话，最后逼出让你翻盘的条件。",
    tagline: "THE FORK IN THE ROAD · 两条路",
    outcome: "你会拿到：同尺比较 + 反转条件",
    bestFor: "适合：两条路都想要、都不敢放",
  },
  {
    id: "premortem", index: "03", name: "事前验尸",
    description: "假设一年后已经失败，倒推死因和早期信号",
    icon: "🔍", question: "哪件事值得做一次事前验尸？",
    hook: "先宣判你一年后失败了，再倒着查：到底死在哪一步。",
    tagline: "THE PRE-MORTEM · 逆向验尸",
    outcome: "你会拿到：首要死因 + 早期信号",
    bestFor: "适合：总觉得哪里不对、说不上来",
  },
]

export const PRESETS: { label: string; mode: Mode; decision: string; focusQuestion?: string; reason: string; constraint: string; options?: string[] }[] = [
  {
    label: "休学做出海 AI 工具",
    mode: "single",
    decision: "我想休学一年，全职做一款面向海外用户的 AI 工具",
    focusQuestion: "我该先验证多少真实付费用户，再决定要不要休学？",
    reason: "海外用户付费意愿更高，我也有独立开发能力",
    constraint: "最多能承受一年时间和 5 万元投入，不能接受无法复学",
  },
  {
    label: "大厂 offer 还是初创团队",
    mode: "compare",
    decision: "毕业后，我应该选择大厂 offer，还是加入早期 AI 创业团队",
    focusQuestion: "哪条路更适合我现在的成长目标和经济压力？",
    reason: "大厂更稳定，初创团队可能带来更快成长",
    constraint: "需要承担房租，希望两年内形成不可替代的能力",
    options: ["先去大厂，在成熟体系里积累", "加入初创团队，承担更高不确定性"],
  },
  {
    label: "辞职考研的事前验尸",
    mode: "premortem",
    decision: "我准备辞职，脱产半年备考计算机研究生",
    focusQuestion: "我需要先达到什么备考成绩，才值得辞职脱产？",
    reason: "学历提升能帮助我转向算法岗位，目前工作成长有限",
    constraint: "存款只够支撑半年，不能接受既没考上又失去职业连续性",
  },
]

export const isValidMode = (value: string | string[] | undefined): value is Mode =>
  typeof value === "string" && MODES.some((item) => item.id === value)
