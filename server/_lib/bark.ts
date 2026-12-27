/** 轻量 Bark 推送客户端：支持自部署 Bark 与官方 api.day.app，通过 JSON POST 发送以支持合并长消息。 */
import { eq } from 'drizzle-orm'
import { appSettings } from '../../db/schema.ts'
import { db } from './db.ts'

export const BARK_SETTINGS_KEY = 'bark_config'

export interface BarkConfig {
  serverUrl: string
  deviceKey: string
  group: string
  sound: string
  enabled: boolean
}

export interface BarkPublicConfig {
  configured: boolean
  enabled: boolean
  serverUrl: string
  deviceKeyPreview: string | null
  group: string
  sound: string
}

export interface BarkPushPayload {
  title: string
  body: string
  group?: string
  sound?: string
  url?: string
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
  enabled?: boolean
}): { serverUrl: string; deviceKey: string; group: string; sound: string; enabled: boolean } {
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

  const pathSegs = parsed.pathname.split('/').filter(Boolean)
  if (!deviceKey && pathSegs.length === 1) {
    deviceKey = pathSegs[0]!
  } else if (pathSegs.length > 0 && pathSegs[pathSegs.length - 1] !== 'push') {
    if (deviceKey) {
      serverUrl = `${serverUrl}/${pathSegs.join('/')}`
    } else {
      deviceKey = pathSegs[pathSegs.length - 1]!
      if (pathSegs.length > 1) {
        serverUrl = `${serverUrl}/${pathSegs.slice(0, -1).join('/')}`
      }
    }
  }

  return {
    serverUrl: serverUrl.replace(/\/+$/, ''),
    deviceKey,
    group: (input.group ?? '拾贝记账').trim() || '拾贝记账',
    sound: (input.sound ?? '').trim(),
    enabled: input.enabled ?? true,
  }
}

export async function loadBarkConfig(): Promise<BarkConfig | null> {
  const [row] = await db()
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, BARK_SETTINGS_KEY))
    .limit(1)

  if (!row) return null
  try {
    const parsed = JSON.parse(row.value) as Partial<BarkConfig>
    if (!parsed.serverUrl || !parsed.deviceKey) return null
    return {
      serverUrl: String(parsed.serverUrl).replace(/\/+$/, ''),
      deviceKey: String(parsed.deviceKey),
      group: String(parsed.group ?? '拾贝记账').trim() || '拾贝记账',
      sound: String(parsed.sound ?? '').trim(),
      enabled: parsed.enabled !== false,
    }
  } catch {
    return null
  }
}

export async function saveBarkConfig(config: BarkConfig): Promise<void> {
  const value = JSON.stringify(config)
  await db()
    .insert(appSettings)
    .values({ key: BARK_SETTINGS_KEY, value })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value, updatedAt: new Date() },
    })
}

export async function clearBarkConfig(): Promise<void> {
  await db().delete(appSettings).where(eq(appSettings.key, BARK_SETTINGS_KEY))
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
    }
  }
  return {
    configured: true,
    enabled: config.enabled,
    serverUrl: config.serverUrl,
    deviceKeyPreview: maskBarkKey(config.deviceKey),
    group: config.group,
    sound: config.sound,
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
