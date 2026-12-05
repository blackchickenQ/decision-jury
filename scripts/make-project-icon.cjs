/* eslint-disable @typescript-eslint/no-require-imports */
const sharp = require("sharp")

const SIZE = 1024

const backgroundSvg = `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0A66FF"/>
      <stop offset="1" stop-color="#003B8E"/>
    </linearGradient>
    <pattern id="grid" width="64" height="64" patternUnits="userSpaceOnUse">
      <path d="M64 0H0V64" fill="none" stroke="#FFFFFF" stroke-opacity="0.06" stroke-width="2"/>
    </pattern>
  </defs>
  <rect width="1024" height="1024" rx="224" fill="url(#g)"/>
  <rect width="1024" height="1024" rx="224" fill="url(#grid)"/>
  <circle cx="512" cy="500" r="410" fill="#FFFFFF" fill-opacity="0.10"/>
  <circle cx="512" cy="500" r="330" fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="8"/>
  <path d="M326 852 L698 852" stroke="#FF5A67" stroke-width="28" stroke-linecap="round" opacity="0.96"/>
</svg>`

async function main() {
  const fox = await sharp("public/characters/liukanshan.png")
    .resize(790, 790, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()

  await sharp(Buffer.from(backgroundSvg))
    .composite([{ input: fox, left: 117, top: 82 }])
    .png({ compressionLevel: 9 })
    .toFile("public/project-icon.png")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
