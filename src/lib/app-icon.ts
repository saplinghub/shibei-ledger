/** 桌面图标定制：提供 5 套「贝」字风格图标与本地上传图片支持，动态生成 PNG 更新 favicon 与 apple-touch-icon。 */
import { ref } from 'vue'

export interface IconPreset {
  id: string
  name: string
  bg: string
  fg: string
}

export const ICON_PRESETS: readonly IconPreset[] = [
  { id: 'ink', name: '经典墨黑', bg: '#0A0A0A', fg: '#FCFAF6' },
  { id: 'paper', name: '暖白纸', bg: '#FCFAF6', fg: '#0A0A0A' },
  { id: 'kraft', name: '复古牛皮', bg: '#7A4B26', fg: '#F8F1E4' },
  { id: 'mint', name: '薄荷墨绿', bg: '#1B6B50', fg: '#F4FAF7' },
  { id: 'spring', name: '新春朱红', bg: '#B83227', fg: '#FDF7F0' },
] as const

const STORAGE_ICON_KEY = 'shibei.app-icon'
const STORAGE_CUSTOM_KEY = 'shibei.app-icon.custom'

const selectedIconId = ref<string>('ink')
const customDataUrl = ref<string | null>(null)

function drawPresetPng(preset: IconPreset, size = 180): string {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return '/icons/apple-touch-icon.png'

  ctx.fillStyle = preset.bg
  ctx.fillRect(0, 0, size, size)

  const scale = size / 512
  ctx.strokeStyle = preset.fg
  ctx.lineWidth = 26 * scale
  ctx.lineCap = 'butt'
  ctx.lineJoin = 'miter'

  ctx.beginPath()
  // 与 public/icon.svg 完全一致的「贝」字几何笔画
  ctx.moveTo(186 * scale, 312 * scale)
  ctx.lineTo(186 * scale, 172 * scale)
  ctx.lineTo(326 * scale, 172 * scale)
  ctx.lineTo(326 * scale, 312 * scale)
  ctx.moveTo(220 * scale, 224 * scale)
  ctx.lineTo(292 * scale, 224 * scale)
  ctx.moveTo(220 * scale, 274 * scale)
  ctx.lineTo(292 * scale, 274 * scale)
  ctx.moveTo(256 * scale, 312 * scale)
  ctx.lineTo(216 * scale, 370 * scale)
  ctx.moveTo(256 * scale, 312 * scale)
  ctx.lineTo(296 * scale, 370 * scale)
  ctx.stroke()

  return canvas.toDataURL('image/png')
}

function updateLinkTag(rel: string, href: string, type?: string): void {
  let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (!link) {
    link = document.createElement('link')
    link.rel = rel
    document.head.appendChild(link)
  }
  if (type) link.type = type
  link.href = href
}

function applyIcon(id: string, dataUrl?: string | null): void {
  if (typeof document === 'undefined') return
  if (id === 'custom' && dataUrl) {
    updateLinkTag('apple-touch-icon', dataUrl, 'image/png')
    updateLinkTag('icon', dataUrl, 'image/png')
    return
  }
  if (id === 'ink') {
    updateLinkTag('apple-touch-icon', '/icons/apple-touch-icon.png', 'image/png')
    updateLinkTag('icon', '/favicon.svg', 'image/svg+xml')
    return
  }
  const preset = ICON_PRESETS.find((item) => item.id === id)
  if (!preset) return
  const pngUrl = drawPresetPng(preset, 180)
  updateLinkTag('apple-touch-icon', pngUrl, 'image/png')
  updateLinkTag('icon', pngUrl, 'image/png')
}

export function selectIconPreset(id: string): void {
  selectedIconId.value = id
  applyIcon(id, id === 'custom' ? customDataUrl.value : null)
  try {
    localStorage.setItem(STORAGE_ICON_KEY, id)
  } catch {
    // ignore
  }
}

export function setCustomIcon(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('无法解析该图片'))
      img.onload = () => {
        const size = 180
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('浏览器不支持画布生成'))
          return
        }
        // 居中裁剪为正方形
        const side = Math.min(img.width, img.height)
        const sx = (img.width - side) / 2
        const sy = (img.height - side) / 2
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
        const dataUrl = canvas.toDataURL('image/png')
        customDataUrl.value = dataUrl
        selectedIconId.value = 'custom'
        applyIcon('custom', dataUrl)
        try {
          localStorage.setItem(STORAGE_CUSTOM_KEY, dataUrl)
          localStorage.setItem(STORAGE_ICON_KEY, 'custom')
        } catch {
          // ignore quota error
        }
        resolve(dataUrl)
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

export function initAppIcon(): void {
  try {
    const savedId = localStorage.getItem(STORAGE_ICON_KEY)
    const savedCustom = localStorage.getItem(STORAGE_CUSTOM_KEY)
    if (savedCustom) customDataUrl.value = savedCustom
    if (savedId && (savedId === 'custom' ? Boolean(savedCustom) : ICON_PRESETS.some((p) => p.id === savedId))) {
      selectedIconId.value = savedId
      applyIcon(savedId, savedCustom)
    }
  } catch {
    // ignore
  }
}

export function useAppIcon() {
  return {
    presets: ICON_PRESETS,
    selectedIconId,
    customDataUrl,
    selectIconPreset,
    setCustomIcon,
  }
}
