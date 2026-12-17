import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const publicDir = path.resolve('public')
await mkdir(publicDir, { recursive: true })

function iconSvg({ rounded = true, fullBleed = false } = {}) {
  const rx = rounded ? 112 : 0
  const inset = fullBleed ? 1.18 : 1
  const transform = fullBleed
    ? 'translate(256 256) scale(0.82) translate(-256 -256)'
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#7465FF"/>
        <stop offset="1" stop-color="#3F30E8"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="${rx}" fill="url(#bg)"/>
    <g transform="${transform}">
      <rect x="112" y="280" width="72" height="120" rx="24" fill="#FFFFFF" fill-opacity="${0.72 * inset - (inset - 1)}"/>
      <rect x="220" y="216" width="72" height="184" rx="24" fill="#FFFFFF" fill-opacity="${0.9 * inset - (inset - 1)}"/>
      <rect x="328" y="144" width="72" height="256" rx="24" fill="#FFB35C"/>
    </g>
  </svg>`
}

const rounded = Buffer.from(iconSvg())
const full = Buffer.from(iconSvg({ rounded: false }))
const maskable = Buffer.from(iconSvg({ rounded: false, fullBleed: true }))

await sharp(rounded).resize(192, 192).png().toFile(path.join(publicDir, 'pwa-192x192.png'))
await sharp(rounded).resize(512, 512).png().toFile(path.join(publicDir, 'pwa-512x512.png'))
await sharp(maskable).resize(512, 512).png().toFile(path.join(publicDir, 'pwa-maskable-512x512.png'))
await sharp(full).resize(180, 180).png().toFile(path.join(publicDir, 'apple-touch-icon.png'))
console.log('PWA icons generated in public/')
