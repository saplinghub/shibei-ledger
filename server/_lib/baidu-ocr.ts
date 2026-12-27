/** 百度智能云通用文字识别（标准版）客户端：支持数据库配置与环境变量回退，内存缓存 access_token。 */
import { sql } from './db.ts'
import { ApiError } from './http.ts'

const KEY_API = 'baidu_ocr_api_key'
const KEY_SECRET = 'baidu_ocr_secret_key'

const TOKEN_URL = 'https://aip.baidubce.com/oauth/2.0/token'
const OCR_URL = 'https://aip.baidubce.com/rest/2.0/ocr/v1/general_basic'

let cachedToken: { token: string; apiKey: string; expiresAt: number } | null = null
let tableEnsured = false

async function ensureSettingsTable(): Promise<void> {
  if (tableEnsured) return
  await sql()`
    create table if not exists app_settings (
      key text primary key,
      value text not null,
      updated_at timestamptz not null default now()
    )
  `
  tableEnsured = true
}

export function maskSecret(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length <= 8) return '••••'
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`
}

export interface BaiduOcrConfig {
  apiKey: string
  secretKey: string
  source: 'db' | 'env'
}

export async function loadBaiduOcrConfig(): Promise<BaiduOcrConfig | null> {
  await ensureSettingsTable()
  const rows = (await sql()`
    select key, value from app_settings where key in (${KEY_API}, ${KEY_SECRET})
  `) as Array<{ key: string; value: string }>

  const map = new Map(rows.map((r) => [r.key, r.value.trim()]))
  const dbApi = map.get(KEY_API)
  const dbSecret = map.get(KEY_SECRET)
  if (dbApi && dbSecret) {
    return { apiKey: dbApi, secretKey: dbSecret, source: 'db' }
  }

  const envApi = process.env.BAIDU_OCR_API_KEY?.trim()
  const envSecret = process.env.BAIDU_OCR_SECRET_KEY?.trim()
  if (envApi && envSecret) {
    return { apiKey: envApi, secretKey: envSecret, source: 'env' }
  }

  return null
}

export async function saveBaiduOcrConfig(apiKey: string, secretKey: string): Promise<void> {
  await ensureSettingsTable()
  await sql()`
    insert into app_settings (key, value, updated_at)
    values (${KEY_API}, ${apiKey.trim()}, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `
  await sql()`
    insert into app_settings (key, value, updated_at)
    values (${KEY_SECRET}, ${secretKey.trim()}, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `
  cachedToken = null
}

export async function clearBaiduOcrConfig(): Promise<void> {
  await ensureSettingsTable()
  await sql()`delete from app_settings where key in (${KEY_API}, ${KEY_SECRET})`
  cachedToken = null
}

async function getAccessToken(config: BaiduOcrConfig): Promise<string> {
  const now = Date.now()
  if (cachedToken && cachedToken.apiKey === config.apiKey && cachedToken.expiresAt > now) {
    return cachedToken.token
  }

  const params = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: config.apiKey,
    client_secret: config.secretKey,
  })
  const response = await fetch(`${TOKEN_URL}?${params.toString()}`, {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
  })
  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string
    expires_in?: number
    error_description?: string
    error?: string
  }

  if (!response.ok || !data.access_token) {
    const detail = data.error_description || data.error || `HTTP ${response.status}`
    throw new ApiError(502, `百度 OCR 鉴权失败：${detail}`, 'baidu_ocr_error')
  }

  const ttlMs = Math.max(60, (data.expires_in ?? 2592000) - 300) * 1000
  cachedToken = {
    token: data.access_token,
    apiKey: config.apiKey,
    expiresAt: now + ttlMs,
  }
  return data.access_token
}

export async function recognizeImageWithBaiduOcr(rawBase64: string): Promise<string> {
  const config = await loadBaiduOcrConfig()
  if (!config) {
    throw new ApiError(400, '尚未在设置中配置百度 OCR 的 API Key / Secret Key。', 'baidu_ocr_not_configured')
  }

  const cleaned = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim()
  if (!cleaned) {
    throw new ApiError(400, '图片内容不能为空', 'invalid_input')
  }

  const token = await getAccessToken(config)
  const body = new URLSearchParams({ image: cleaned })
  const response = await fetch(`${OCR_URL}?access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  })

  const data = (await response.json().catch(() => ({}))) as {
    words_result?: Array<{ words?: string }>
    error_code?: number
    error_msg?: string
  }

  if (data.error_code) {
    // token 过期/失效时清掉缓存方便下次重试
    if (data.error_code === 110 || data.error_code === 111) cachedToken = null
    throw new ApiError(502, `百度 OCR 识别失败（${data.error_code}）：${data.error_msg ?? '未知错误'}`, 'baidu_ocr_error')
  }

  if (!response.ok) {
    throw new ApiError(502, `百度 OCR 接口异常（HTTP ${response.status}）`, 'baidu_ocr_error')
  }

  const lines = (data.words_result ?? [])
    .map((item) => item.words?.trim() ?? '')
    .filter(Boolean)

  if (lines.length === 0) {
    throw new ApiError(422, '未从图片中识别到有效文字，请确认截屏清晰。', 'ocr_empty')
  }

  return lines.join('\n')
}
