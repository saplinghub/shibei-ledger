/** 腾讯云 COS 私有存储客户端（基于 node:crypto 的零依赖 V5 签名实现），配置存 app_settings 表或环境变量。 */
import { createHash, createHmac } from 'node:crypto'
import { sql } from './db.ts'
import { ApiError } from './http.ts'

const KEY_SECRET_ID = 'cos_secret_id'
const KEY_SECRET_KEY = 'cos_secret_key'
const KEY_BUCKET = 'cos_bucket'
const KEY_REGION = 'cos_region'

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

export function maskValue(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length <= 8) return '••••'
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`
}

export interface CosConfig {
  secretId: string
  secretKey: string
  bucket: string
  region: string
  source: 'db' | 'env'
}

export async function loadCosConfig(): Promise<CosConfig | null> {
  await ensureSettingsTable()
  const rows = (await sql()`
    select key, value from app_settings
    where key in (${KEY_SECRET_ID}, ${KEY_SECRET_KEY}, ${KEY_BUCKET}, ${KEY_REGION})
  `) as Array<{ key: string; value: string }>

  const map = new Map(rows.map((r) => [r.key, r.value.trim()]))
  const dbId = map.get(KEY_SECRET_ID)
  const dbKey = map.get(KEY_SECRET_KEY)
  const dbBucket = map.get(KEY_BUCKET)
  const dbRegion = map.get(KEY_REGION)
  if (dbId && dbKey && dbBucket && dbRegion) {
    return { secretId: dbId, secretKey: dbKey, bucket: dbBucket, region: dbRegion, source: 'db' }
  }

  const envId = process.env.COS_SECRET_ID?.trim()
  const envKey = process.env.COS_SECRET_KEY?.trim()
  const envBucket = process.env.COS_BUCKET?.trim()
  const envRegion = process.env.COS_REGION?.trim()
  if (envId && envKey && envBucket && envRegion) {
    return { secretId: envId, secretKey: envKey, bucket: envBucket, region: envRegion, source: 'env' }
  }

  return null
}

export async function saveCosConfig(config: {
  secretId: string
  secretKey: string
  bucket: string
  region: string
}): Promise<void> {
  await ensureSettingsTable()
  const pairs: Array<[string, string]> = [
    [KEY_SECRET_ID, config.secretId.trim()],
    [KEY_SECRET_KEY, config.secretKey.trim()],
    [KEY_BUCKET, config.bucket.trim()],
    [KEY_REGION, config.region.trim()],
  ]
  for (const [k, v] of pairs) {
    await sql()`
      insert into app_settings (key, value, updated_at)
      values (${k}, ${v}, now())
      on conflict (key) do update set value = excluded.value, updated_at = now()
    `
  }
}

export async function clearCosConfig(): Promise<void> {
  await ensureSettingsTable()
  await sql()`
    delete from app_settings
    where key in (${KEY_SECRET_ID}, ${KEY_SECRET_KEY}, ${KEY_BUCKET}, ${KEY_REGION})
  `
}

function sha1Hex(input: string): string {
  return createHash('sha1').update(input, 'utf8').digest('hex')
}

function hmacSha1Hex(key: string, data: string): string {
  return createHmac('sha1', key).update(data, 'utf8').digest('hex')
}

function buildCosAuthorization(
  config: CosConfig,
  method: string,
  pathname: string,
  headersToSign: Record<string, string>,
): string {
  const now = Math.floor(Date.now() / 1000)
  const keyTime = `${now - 60};${now + 600}`

  const headerEntries = Object.entries(headersToSign)
    .map(([k, v]) => [k.toLowerCase(), encodeURIComponent(v.trim())] as const)
    .sort((a, b) => a[0].localeCompare(b[0]))

  const headerList = headerEntries.map(([k]) => k).join(';')
  const httpHeaders = headerEntries.map(([k, v]) => `${k}=${v}`).join('&')

  const httpString = `${method.toLowerCase()}\n${pathname}\n\n${httpHeaders}\n`
  const signKey = hmacSha1Hex(config.secretKey, keyTime)
  const stringToSign = `sha1\n${keyTime}\n${sha1Hex(httpString)}\n`
  const signature = hmacSha1Hex(signKey, stringToSign)

  return [
    'q-sign-algorithm=sha1',
    `q-ak=${config.secretId}`,
    `q-sign-time=${keyTime}`,
    `q-key-time=${keyTime}`,
    `q-header-list=${headerList}`,
    'q-url-param-list=',
    `q-signature=${signature}`,
  ].join('&')
}

function cosHost(config: CosConfig): string {
  return `${config.bucket}.cos.${config.region}.myqcloud.com`
}

function normalizeObjectKey(key: string): string {
  return `/${key.replace(/^\/+/, '')}`
}

export async function uploadReceiptImageToCos(
  txnId: string,
  occurredOn: string,
  rawBase64: string,
): Promise<string | null> {
  const config = await loadCosConfig()
  if (!config) return null

  const mimeMatch = rawBase64.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/)
  const contentType = mimeMatch?.[1] ?? 'image/jpeg'
  const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg'
  const cleaned = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim()
  const buffer = Buffer.from(cleaned, 'base64')
  if (buffer.length === 0) return null

  const datePart = /^\d{4}-\d{2}/.test(occurredOn) ? occurredOn.slice(0, 7).replace('-', '/') : 'misc'
  const objectKey = `receipts/${datePart}/${txnId}.${ext}`
  const pathname = normalizeObjectKey(objectKey)
  const host = cosHost(config)
  const auth = buildCosAuthorization(config, 'PUT', pathname, {
    host,
    'content-type': contentType,
  })

  const response = await fetch(`https://${host}${pathname}`, {
    method: 'PUT',
    headers: {
      Host: host,
      'Content-Type': contentType,
      Authorization: auth,
    },
    body: buffer,
    signal: AbortSignal.timeout(15_000),
  })

  if (!response.ok) {
    const errText = await response.text().catch(() => '')
    throw new Error(`COS 上传失败（HTTP ${response.status}）：${errText.slice(0, 160)}`)
  }

  return objectKey
}

export async function fetchReceiptImageFromCos(objectKey: string): Promise<{
  buffer: Buffer
  contentType: string
}> {
  const config = await loadCosConfig()
  if (!config) {
    throw new ApiError(400, '尚未配置腾讯云 COS', 'cos_not_configured')
  }

  const pathname = normalizeObjectKey(objectKey)
  const host = cosHost(config)
  const auth = buildCosAuthorization(config, 'GET', pathname, { host })

  const response = await fetch(`https://${host}${pathname}`, {
    method: 'GET',
    headers: {
      Host: host,
      Authorization: auth,
    },
    signal: AbortSignal.timeout(15_000),
  })

  if (response.status === 404) {
    throw new ApiError(404, '账单原图不存在或已被删除', 'receipt_not_found')
  }
  if (!response.ok) {
    throw new ApiError(502, `读取 COS 图片失败（HTTP ${response.status}）`, 'cos_error')
  }

  const arrayBuffer = await response.arrayBuffer()
  const contentType = response.headers.get('content-type') ?? 'image/jpeg'
  return { buffer: Buffer.from(arrayBuffer), contentType }
}

export async function deleteReceiptImageFromCos(objectKey: string): Promise<void> {
  const config = await loadCosConfig()
  if (!config) return

  const pathname = normalizeObjectKey(objectKey)
  const host = cosHost(config)
  const auth = buildCosAuthorization(config, 'DELETE', pathname, { host })
  await fetch(`https://${host}${pathname}`, {
    method: 'DELETE',
    headers: { Host: host, Authorization: auth },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {})
}
