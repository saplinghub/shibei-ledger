/** 账目查重：第一层按外部订单号（external_order_no）精准去重，第二层按同日同额同备注或同分类账户做兜底软查重。 */
import { sql } from './db.ts'
import { appZoneNowParts } from './period.ts'

export interface DuplicateHit {
  id: string
  kind: string
  amountCents: number
  occurredOn: string
  categoryName: string | null
  accountName: string | null
  note: string
  externalOrderNo: string | null
  reason: 'order_no' | 'similar'
}

export interface DedupeCandidate {
  kind: string
  amountCents: number
  occurredOn: string
  categoryId?: string | null
  accountId?: string | null
  note?: string | null
  externalOrderNo?: string | null
}

let columnEnsured = false

export async function ensureExternalOrderColumn(): Promise<void> {
  if (columnEnsured) return
  await sql()`alter table transactions add column if not exists external_order_no text`
  await sql()`alter table transactions add column if not exists occurred_time text`
  await sql()`alter table transactions add column if not exists ocr_raw_text text`
  await sql()`alter table transactions add column if not exists receipt_image_key text`
  await sql()`
    create unique index if not exists txn_external_order_no_unique
      on transactions (external_order_no)
      where external_order_no is not null
  `
  columnEnsured = true
}

/** 归一化备注：去除空白和常见标点，转小写 */
export function normalizeNote(note: string | null | undefined): string {
  return (note ?? '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim()
}

/** 从原始 OCR 文本中提取微信/支付宝/京东/淘宝等常见交易单号或订单编号（兼容双栏 OCR 换行分离） */
export function extractOrderNo(ocrText: string): string | null {
  const patterns = [
    /(?:交易单号|订单编号|订单号|商户单号|支付单号|流水号|商家订单号)[：:\s]*([A-Za-z0-9-]{10,48})/i,
  ]
  for (const re of patterns) {
    const match = ocrText.match(re)
    const raw = match?.[1]?.replace(/^-+|-+$/g, '').trim()
    if (raw && /\d{6,}/.test(raw)) {
      return raw.slice(0, 64)
    }
  }

  // 双栏 OCR 回退：字段名和值分开排列时，优先匹配独立的 20~36 位纯数字交易单号（微信/支付宝常见长度）
  const lines = ocrText.split(/\r?\n/).map((line) => line.trim())
  const longNumeric = lines.find((line) => /^\d{20,36}$/.test(line))
  if (longNumeric) return longNumeric

  // 次优：独立行 16~32 位且至少含 12 位数字（避免误抓普通英文）
  const mediumNumeric = lines.find((line) => /^\d{16,19}$/.test(line))
  if (mediumNumeric) return mediumNumeric

  return null
}

export function formatDuplicateSummary(hit: DuplicateHit): string {
  const kindLabel = hit.kind === 'income' ? '收入' : hit.kind === 'transfer' ? '转账' : '支出'
  const yuan = (hit.amountCents / 100).toFixed(2)
  const parts = [`${hit.occurredOn}`, `${kindLabel} ¥${yuan}`]
  if (hit.categoryName) parts.push(hit.categoryName)
  if (hit.note) parts.push(hit.note.slice(0, 24))
  return parts.join(' · ')
}

export async function findDuplicateTransaction(candidate: DedupeCandidate): Promise<DuplicateHit | null> {
  await ensureExternalOrderColumn()

  // 第一层：外部订单号精准去重
  const orderNo = candidate.externalOrderNo?.trim()
  if (orderNo) {
    const exactRows = (await sql()`
      select
        t.id,
        t.kind,
        t.amount_cents,
        t.occurred_on::text as occurred_on,
        t.note,
        t.external_order_no,
        c.name as category_name,
        a.name as account_name
      from transactions t
      left join categories c on c.id = t.category_id
      left join accounts a on a.id = t.account_id
      where t.external_order_no = ${orderNo}
      limit 1
    `) as Array<Record<string, unknown>>

    const row = exactRows[0]
    if (row) {
      return {
        id: String(row.id),
        kind: String(row.kind),
        amountCents: Number(row.amount_cents),
        occurredOn: String(row.occurred_on),
        categoryName: row.category_name ? String(row.category_name) : null,
        accountName: row.account_name ? String(row.account_name) : null,
        note: String(row.note ?? ''),
        externalOrderNo: row.external_order_no ? String(row.external_order_no) : null,
        reason: 'order_no',
      }
    }
  }

  // 第二层：同类型 + 同金额 + 同日期 兜底软查重
  const rows = (await sql()`
    select
      t.id,
      t.kind,
      t.amount_cents,
      t.occurred_on::text as occurred_on,
      t.category_id,
      t.account_id,
      t.note,
      t.external_order_no,
      c.name as category_name,
      a.name as account_name
    from transactions t
    left join categories c on c.id = t.category_id
    left join accounts a on a.id = t.account_id
    where t.kind = ${candidate.kind}
      and t.amount_cents = ${candidate.amountCents}
      and t.occurred_on = ${candidate.occurredOn}::date
    order by t.created_at desc
    limit 20
  `) as Array<Record<string, unknown>>

  const normCandidate = normalizeNote(candidate.note)

  for (const row of rows) {
    const normExisting = normalizeNote(row.note ? String(row.note) : '')
    const sameNote = normCandidate !== '' && normExisting !== '' && normCandidate === normExisting
    const sameCatAndAcc =
      Boolean(candidate.categoryId) &&
      row.category_id === candidate.categoryId &&
      (candidate.accountId ?? null) === (row.account_id ?? null)

    if (sameNote || sameCatAndAcc) {
      return {
        id: String(row.id),
        kind: String(row.kind),
        amountCents: Number(row.amount_cents),
        occurredOn: String(row.occurred_on),
        categoryName: row.category_name ? String(row.category_name) : null,
        accountName: row.account_name ? String(row.account_name) : null,
        note: String(row.note ?? ''),
        externalOrderNo: row.external_order_no ? String(row.external_order_no) : null,
        reason: 'similar',
      }
    }
  }

  return null
}

/** 有效期/券截止时间等上下文里的时间不是交易时间，必须排除。 */
const EXPIRY_LINE_RE = /(?:请在|有效期|过期|截止|前到店消费|前使用|前消费|可使用至|券码|限时|到期)/
const DATED_TIME_RE = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?\s*(\d{1,2}:\d{2}(?::\d{2})?)/g
const LABELED_TIME_RE = /(?:支付时间|交易时间|付款时间|到账时间|下单时间|完成时间)[^\d]{0,12}(?:(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?\s*)?(\d{1,2}:\d{2}(?::\d{2})?)/gi

/** 从原始 OCR 文本中提取真实交易时分秒；无效或未来时间返回 null，由调用方回退到记账时间。 */
export function extractOccurredTime(
  ocrText: string,
  occurredOn?: string | null,
  now: Date = new Date(),
  timeZone: string = process.env.APP_TIME_ZONE ?? 'Asia/Shanghai',
): string | null {
  const expectedDate = occurredOn?.trim() || null
  const nowParts = appZoneNowParts(now, timeZone)
  const nowEpoch = Date.parse(`${nowParts.date}T${nowParts.time}Z`)
  const cleanText = ocrText.split(/\r?\n/).filter((line) => !EXPIRY_LINE_RE.test(line)).join('\n')

  const accept = (dateKey: string | null, rawTime: string): string | null => {
    if (!dateKey) return null
    if (expectedDate ? dateKey !== expectedDate : dateKey > nowParts.date) return null
    const time = normalizeTime(rawTime)
    const [h, m] = time.split(':').map(Number) as [number, number]
    if (h > 23 || m > 59) return null
    // 允许 60 秒时钟误差，但不接受晚于当前时间的「交易时间」
    if (Date.parse(`${dateKey}T${time}Z`) > nowEpoch + 60_000) return null
    return time
  }

  const dateFromMatch = (y?: string, m?: string, d?: string) =>
    y && m && d ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : (expectedDate ?? nowParts.date)

  // 优先取明确的支付/交易时间标签
  for (const match of cleanText.matchAll(LABELED_TIME_RE)) {
    const time = accept(dateFromMatch(match[1], match[2], match[3]), match[4] ?? '')
    if (time) return time
  }
  // 其次取与交易日期一致的 «YYYY-MM-DD HH:MM[:SS]»
  for (const match of cleanText.matchAll(DATED_TIME_RE)) {
    const time = accept(dateFromMatch(match[1], match[2], match[3]), match[4] ?? '')
    if (time) return time
  }
  return null
}

function normalizeTime(raw: string): string {
  const parts = raw.split(':')
  const h = (parts[0] ?? '00').padStart(2, '0')
  const m = (parts[1] ?? '00').padStart(2, '0')
  const s = (parts[2] ?? '00').padStart(2, '0')
  return `${h}:${m}:${s}`
}

export async function setTransactionOcrMeta(
  txnId: string,
  meta: {
    externalOrderNo?: string | null
    occurredTime?: string | null
    ocrRawText?: string | null
    receiptImageKey?: string | null
  },
): Promise<void> {
  await ensureExternalOrderColumn()
  await sql()`
    update transactions
    set
      external_order_no = coalesce(${meta.externalOrderNo ?? null}, external_order_no),
      occurred_time = coalesce(${meta.occurredTime ?? null}, occurred_time),
      ocr_raw_text = coalesce(${meta.ocrRawText ?? null}, ocr_raw_text),
      receipt_image_key = coalesce(${meta.receiptImageKey ?? null}, receipt_image_key)
    where id = ${txnId}
  `
}

export async function setTransactionExternalOrderNo(txnId: string, orderNo: string | null): Promise<void> {
  if (!orderNo) return
  await setTransactionOcrMeta(txnId, { externalOrderNo: orderNo })
}
