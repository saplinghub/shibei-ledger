/** 轻量 Bark 推送客户端：支持自部署 Bark 与官方 api.day.app，通过 JSON POST 发送以支持合并长消息。 */
import { sql } from './db.ts'

export const BARK_SETTINGS_KEY = 'bark_config'

export interface BarkConfig {
  serverUrl: string
  deviceKey: string
  group: string
  sound: string
  icon: string
  enabled: boolean
}

export interface BarkPublicConfig {
  configured: boolean
  enabled: boolean
  serverUrl: string
  deviceKeyPreview: string | null
  group: string
  sound: string
  icon: string
}

export interface BarkPushPayload {
  title: string
  body: string
  group?: string
  sound?: string
  icon?: string
  url?: string
}

function defaultBarkIcon(): string {
  const origin = process.env.APP_PUBLIC_URL?.replace(/\/+$/, '') || ''
  return origin ? `${origin}/icons/icon-192.png` : ''
}

export function maskBarkKey(key: string): string {
  const trimmed = key.trim()
  if (!trimmed) return ''
  if (trimmed.length <= 6) return '••••'
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-3)}`
}

/**
 * 解析用户粘贴的 Bark 地址，兼容：
 * 1) https://bark.example.com/DEVICE_KEY
 * 2) serverUrl="https://bark.example.com" + deviceKey="DEVICE_KEY"
 */
export function normalizeBarkConfig(input: {
  serverUrl: string
  deviceKey?: string
  group?: string
  sound?: string
  icon?: string
  enabled?: boolean
}): BarkConfig {
  const rawUrl = input.serverUrl.trim().replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('Bark 服务地址必须是合法的 http(s) 地址')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Bark 服务地址必须是 http 或 https')
  }

  let serverUrl = `${parsed.protocol}//${parsed.host}`
  let deviceKey = (input.deviceKey ?? '').trim()

  // 如果用户误填了 64 位 APNs hex token 而 URL 里本身带了短 key，优先用 URL 里的短 key
  const pathSegs = parsed.pathname.split('/').filter(Boolean)
  const isHexApnsToken = /^[0-9a-f]{64}$/i.test(deviceKey)
  if ((!deviceKey || isHexApnsToken) && pathSegs.length >= 1 && pathSegs[0] !== 'push') {
    // 兼容直接粘贴 Bark App 示例链接 https://host/KEY/title/body?group=...
    deviceKey = pathSegs[0]!
  } else if (pathSegs.length > 0 && pathSegs[pathSegs.length - 1] !== 'push') {
    if (deviceKey) {
      serverUrl = `${serverUrl}/${pathSegs.join('/')}`
    } else {
      deviceKey = pathSegs[0]!
    }
  }

  return {
    serverUrl: serverUrl.replace(/\/+$/, ''),
    deviceKey,
    group: (input.group ?? '拾贝记账').trim() || '拾贝记账',
    sound: (input.sound ?? '').trim(),
    icon: (input.icon ?? '').trim(),
    enabled: input.enabled ?? true,
  }
}

export async function loadBarkConfig(): Promise<BarkConfig | null> {
  const rows = await sql()`
    SELECT value FROM app_settings WHERE key = ${BARK_SETTINGS_KEY} LIMIT 1
  `
  const row = rows[0]
  if (!row?.value) return null
  try {
    const parsed = JSON.parse(String(row.value)) as Partial<BarkConfig>
    if (!parsed.serverUrl || !parsed.deviceKey) return null
    return {
      serverUrl: String(parsed.serverUrl).replace(/\/+$/, ''),
      deviceKey: String(parsed.deviceKey),
      group: String(parsed.group ?? '拾贝记账').trim() || '拾贝记账',
      sound: String(parsed.sound ?? '').trim(),
      icon: String(parsed.icon ?? '').trim(),
      enabled: parsed.enabled !== false,
    }
  } catch {
    return null
  }
}

export async function saveBarkConfig(config: BarkConfig): Promise<void> {
  const value = JSON.stringify(config)
  await sql()`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (${BARK_SETTINGS_KEY}, ${value}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `
}

export async function clearBarkConfig(): Promise<void> {
  await sql()`DELETE FROM app_settings WHERE key = ${BARK_SETTINGS_KEY}`
}

export function toBarkPublicConfig(config: BarkConfig | null): BarkPublicConfig {
  if (!config) {
    return {
      configured: false,
      enabled: false,
      serverUrl: '',
      deviceKeyPreview: null,
      group: '拾贝记账',
      sound: '',
      icon: defaultBarkIcon(),
    }
  }
  return {
    configured: true,
    enabled: config.enabled,
    serverUrl: config.serverUrl,
    deviceKeyPreview: maskBarkKey(config.deviceKey),
    group: config.group,
    sound: config.sound,
    icon: config.icon || defaultBarkIcon(),
  }
}

export async function sendBarkPush(config: BarkConfig, payload: BarkPushPayload): Promise<void> {
  const endpoint = `${config.serverUrl.replace(/\/+$/, '')}/push`
  const body: Record<string, unknown> = {
    device_key: config.deviceKey,
    title: payload.title,
    body: payload.body,
    group: payload.group ?? config.group,
  }
  const sound = payload.sound ?? config.sound
  if (sound) body.sound = sound
  const icon = payload.icon || config.icon || defaultBarkIcon()
  if (icon) body.icon = icon
  if (payload.url) body.url = payload.url

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Bark 返回 HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`)
    }
    const json = (await res.json().catch(() => null)) as { code?: number; message?: string } | null
    if (json && typeof json.code === 'number' && json.code !== 200) {
      throw new Error(`Bark 推送失败: ${json.message ?? json.code}`)
    }
  } finally {
    clearTimeout(timer)
  }
}
