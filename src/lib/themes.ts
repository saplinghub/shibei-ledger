/** 主题定义与运行时切换：通过 <html data-theme="..."> 驱动 CSS 语义变量，并同步状态栏颜色。 */
import { ref } from 'vue'

export type ThemeId = 'receipt' | 'kraft' | 'mint' | 'midnight' | 'spring'

export interface ThemeMeta {
  id: ThemeId
  name: string
  description: string
  /** 预览色板（仅用于设置页色卡展示，真实渲染由 CSS 变量决定） */
  preview: {
    counter: string
    paper: string
    ink: string
    stamp: string
  }
  isDark?: boolean
  seasonal?: {
    start: string // MM-DD
    end: string // MM-DD
    label: string
  }
}

export const THEMES: readonly ThemeMeta[] = [
  {
    id: 'receipt',
    name: '经典小票',
    description: '暖白热敏纸 · 炭黑墨',
    preview: { counter: '#e8e8e8', paper: '#fcfaf6', ink: '#0a0a0a', stamp: '#0a0a0a' },
  },
  {
    id: 'kraft',
    name: '牛皮纸',
    description: '复古档案纸 · 深褐墨',
    preview: { counter: '#d8cbb8', paper: '#f4ead8', ink: '#2c1f14', stamp: '#7a4b26' },
  },
  {
    id: 'mint',
    name: '薄荷商店',
    description: '清冷青灰底 · 墨绿字',
    preview: { counter: '#d7e4df', paper: '#f4faf7', ink: '#10261f', stamp: '#1b6b50' },
  },
  {
    id: 'midnight',
    name: '深夜打印',
    description: '深炭灰台面 · 柔和白',
    preview: { counter: '#121315', paper: '#1c1e22', ink: '#eceae4', stamp: '#d4a359' },
    isDark: true,
  },
  {
    id: 'spring',
    name: '新春限定',
    description: '微暖宣纸 · 朱砂印章',
    preview: { counter: '#e6d8cf', paper: '#fdf7f0', ink: '#241412', stamp: '#b83227' },
    seasonal: { start: '01-20', end: '02-20', label: '节日限定' },
  },
] as const

const STORAGE_THEME_KEY = 'shibei.theme'
const STORAGE_AUTO_SEASONAL_KEY = 'shibei.theme.auto-seasonal'

const currentThemeId = ref<ThemeId>('receipt')
const autoSeasonal = ref(false)

function isValidThemeId(value: string | null): value is ThemeId {
  return THEMES.some((theme) => theme.id === value)
}

function todayMonthDay(): string {
  const now = new Date()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${m}-${d}`
}

export function isThemeInSeason(theme: ThemeMeta, mmdd = todayMonthDay()): boolean {
  if (!theme.seasonal) return false
  const { start, end } = theme.seasonal
  if (start <= end) return mmdd >= start && mmdd <= end
  // 支持跨年区间（如 12-20 ~ 01-05）
  return mmdd >= start || mmdd <= end
}

export function activeSeasonalTheme(mmdd = todayMonthDay()): ThemeMeta | null {
  return THEMES.find((theme) => isThemeInSeason(theme, mmdd)) ?? null
}

function getThemeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0]!
}

function applyDomTheme(id: ThemeId): void {
  if (typeof document === 'undefined') return
  const meta = getThemeMeta(id)
  const root = document.documentElement
  if (id === 'receipt') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', id)
  root.classList.toggle('dark', Boolean(meta.isDark))

  const themeColorMeta = document.querySelector('meta[name="theme-color"]')
  if (themeColorMeta) themeColorMeta.setAttribute('content', meta.preview.counter)

  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]')
  if (colorSchemeMeta) colorSchemeMeta.setAttribute('content', meta.isDark ? 'dark' : 'light')
}

export function setTheme(id: ThemeId): void {
  currentThemeId.value = id
  applyDomTheme(id)
  try {
    localStorage.setItem(STORAGE_THEME_KEY, id)
  } catch {
    // 隐私模式下忽略写入失败
  }
}

export function setAutoSeasonal(enabled: boolean): void {
  autoSeasonal.value = enabled
  try {
    localStorage.setItem(STORAGE_AUTO_SEASONAL_KEY, enabled ? '1' : '0')
  } catch {
    // ignore
  }
  if (enabled) {
    const seasonal = activeSeasonalTheme()
    if (seasonal) {
      applyDomTheme(seasonal.id)
      return
    }
  }
  applyDomTheme(currentThemeId.value)
}

export function initTheme(): void {
  let saved: string | null = null
  let savedAuto = false
  try {
    saved = localStorage.getItem(STORAGE_THEME_KEY)
    savedAuto = localStorage.getItem(STORAGE_AUTO_SEASONAL_KEY) === '1'
  } catch {
    // ignore
  }

  currentThemeId.value = isValidThemeId(saved) ? saved : 'receipt'
  autoSeasonal.value = savedAuto

  const seasonal = savedAuto ? activeSeasonalTheme() : null
  applyDomTheme(seasonal ? seasonal.id : currentThemeId.value)
}

export function useTheme() {
  return {
    themes: THEMES,
    themeId: currentThemeId,
    autoSeasonal,
    setTheme,
    setAutoSeasonal,
    isThemeInSeason,
    activeSeasonalTheme,
  }
}
