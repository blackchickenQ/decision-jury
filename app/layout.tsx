import type { Metadata } from "next"
import type { ReactNode } from "react"
import "./globals.css"
import "./decision-edition.css"

export const metadata: Metadata = {
  title: "问定 · 决策陪审团｜先开庭，再决定",
  description: "用知乎上的真实经历核对你的判断，找出什么证据会让你改主意。",
}

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-CN" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  )
}
