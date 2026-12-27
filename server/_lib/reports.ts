/** 定时统计报告引擎：支持每日/每周/每月/每季度统计、AI 分析点评、同刻任务合并 Bark 推送及历史留档。 */
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { appSettings } from '../../db/schema.ts'
import { generateAiText } from './ai.ts'
import { loadActiveAiChannel } from './ai-channels.ts'
import { loadBarkConfig, sendBarkPush } from './bark.ts'
import { db, sql } from './db.ts'

export const REPORT_SCHEDULES_KEY = 'report_schedules'
const REPORT_TIME_ZONE = process.env.APP_TIME_ZONE ?? 'Asia/Shanghai'

export type ReportKind = 'daily' | 'weekly' | 'monthly' | 'quarterly'

export interface ReportScheduleRule {
  enabled: boolean
  /** 0-23（Asia/Shanghai） */
  hour: number
  /** 0-59 */
  minute: number
  /** 每周：1=周一 .. 7=周日 */
  dayOfWeek?: number
  /** 每月：1-28 */
  dayOfMonth?: number
  /** 每季度：start=季度首日，end=季度末日 */
  quarterMode?: 'start' | 'end'
  /** 是否调用已启用的 AI 渠道生成点评 */
  useAi: boolean
}

export interface ReportSchedulesConfig {
  daily: ReportScheduleRule
  weekly: ReportScheduleRule
  monthly: ReportScheduleRule
  quarterly: ReportScheduleRule
}

export interface ReportTopCategory {
  name: string
  amountCents: number
}

export interface ReportLogDto {
  id: string
  periodKey: string
  kind: ReportKind
  rangeFrom: string
  rangeTo: string
  expenseCents: number
  incomeCents: number
  txnCount: number
  topCategories: ReportTopCategory[]
  aiAnalysis: string | null
  barkSent: boolean
  barkError: string | null
  batchKey: string | null
  createdAt: string
}

export const KIND_LABELS: Record<ReportKind, string> = {
  daily: '每日统计',
  weekly: '每周统计',
  monthly: '每月统计',
  quarterly: '每季度统计',
}

export const DEFAULT_REPORT_SCHEDULES: ReportSchedulesConfig = {
  daily: { enabled: false, hour: 22, minute: 0, useAi: true },
  weekly: { enabled: false, hour: 9, minute: 0, dayOfWeek: 1, useAi: true },
  monthly: { enabled: false, hour: 9, minute: 0, dayOfMonth: 1, useAi: true },
  quarterly: { enabled: false, hour: 9, minute: 0, quarterMode: 'start', useAi: true },
}

let tableEnsured = false
let schedulerRunning = false

/** 幂等建表，零停机兼容现有数据库。 */
export async function ensureReportLogsTable(): Promise<void> {
  if (tableEnsured) return
  await sql`
    CREATE TABLE IF NOT EXISTS report_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      period_key text NOT NULL,
      kind text NOT NULL,
      range_from date NOT NULL,
      range_to date NOT NULL,
      expense_cents bigint NOT NULL DEFAULT 0,
      income_cents bigint NOT NULL DEFAULT 0,
      txn_count integer NOT NULL DEFAULT 0,
      top_categories text NOT NULL DEFAULT '[]',
      ai_analysis text,
      bark_sent boolean NOT NULL DEFAULT false,
      bark_error text,
      batch_key text,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS report_logs_kind_period_unique
    ON report_logs (kind, period_key)
  `
  tableEnsured = true
}

export function sanitizeSchedules(raw: Partial<ReportSchedulesConfig> | null | undefined): ReportSchedulesConfig {
  const clamp = (val: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(val)
    if (!Number.isFinite(n)) return fallback
    return Math.min(max, Math.max(min, Math.trunc(n)))
  }

  const d = raw?.daily
  const w = raw?.weekly
  const m = raw?.monthly
  const q = raw?.quarterly

  return {
    daily: {
      enabled: Boolean(d?.enabled),
      hour: clamp(d?.hour, 0, 23, DEFAULT_REPORT_SCHEDULES.daily.hour),
      minute: clamp(d?.minute, 0, 59, DEFAULT_REPORT_SCHEDULES.daily.minute),
      useAi: d?.useAi !== false,
    },
    weekly: {
      enabled: Boolean(w?.enabled),
      hour: clamp(w?.hour, 0, 23, DEFAULT_REPORT_SCHEDULES.weekly.hour),
      minute: clamp(w?.minute, 0, 59, DEFAULT_REPORT_SCHEDULES.weekly.minute),
      dayOfWeek: clamp(w?.dayOfWeek, 1, 7, 1),
      useAi: w?.useAi !== false,
    },
    monthly: {
      enabled: Boolean(m?.enabled),
      hour: clamp(m?.hour, 0, 23, DEFAULT_REPORT_SCHEDULES.monthly.hour),
      minute: clamp(m?.minute, 0, 59, DEFAULT_REPORT_SCHEDULES.monthly.minute),
      dayOfMonth: clamp(m?.dayOfMonth, 1, 28, 1),
      useAi: m?.useAi !== false,
    },
    quarterly: {
      enabled: Boolean(q?.enabled),
      hour: clamp(q?.hour, 0, 23, DEFAULT_REPORT_SCHEDULES.quarterly.hour),
      minute: clamp(q?.minute, 0, 59, DEFAULT_REPORT_SCHEDULES.quarterly.minute),
      quarterMode: q?.quarterMode === 'end' ? 'end' : 'start',
      useAi: q?.useAi !== false,
    },
  }
}

export async function loadReportSchedules(): Promise<ReportSchedulesConfig> {
  const [row] = await db()
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, REPORT_SCHEDULES_KEY))
    .limit(1)
  if (!row) return { ...DEFAULT_REPORT_SCHEDULES }
  try {
    return sanitizeSchedules(JSON.parse(row.value) as Partial<ReportSchedulesConfig>)
  } catch {
    return { ...DEFAULT_REPORT_SCHEDULES }
  }
}

export async function saveReportSchedules(config: ReportSchedulesConfig): Promise<void> {
  const value = JSON.stringify(config)
  await db()
    .insert(appSettings)
    .values({ key: REPORT_SCHEDULES_KEY, value })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value, updatedAt: new Date() },
    })
}

interface LocalDateParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  /** 1=周一 .. 7=周日 */
  weekday: number
}

function getLocalParts(now = new Date()): LocalDateParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: REPORT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  })
  const parts = fmt.formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  }
  const hourRaw = Number(get('hour'))
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(get('minute')),
    weekday: weekdayMap[get('weekday')] ?? 1,
  }
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function fmtDate(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`
}

function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function addDays(y: number, m: number, d: number, delta: number): string {
  const dt = new Date(Date.UTC(y, m - 1, d + delta))
  return fmtDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

function isoWeekKey(y: number, m: number, d: number): string {
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay() || 7
  dt.setUTCDate(dt.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil((((dt.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7)
  return `${dt.getUTCFullYear()}-W${pad(weekNo)}`
}

export function resolvePeriodRange(
  kind: ReportKind,
  parts: LocalDateParts,
  quarterMode: 'start' | 'end' = 'start',
): { periodKey: string; from: string; to: string; label: string } {
  const { year, month, day, weekday } = parts

  if (kind === 'daily') {
    const key = fmtDate(year, month, day)
    return { periodKey: key, from: key, to: key, label: `${month}月${day}日` }
  }

  if (kind === 'weekly') {
    // 统计上一自然周（周一~周日）
    const endOffset = -weekday
    const startOffset = endOffset - 6
    const from = addDays(year, month, day, startOffset)
    const to = addDays(year, month, day, endOffset)
    const dt = new Date(`${from}T00:00:00Z`)
    const key = isoWeekKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
    return { periodKey: key, from, to, label: `${from.slice(5)}~${to.slice(5)}` }
  }

  if (kind === 'monthly') {
    // 统计上一个自然月
    let py = year
    let pm = month - 1
    if (pm < 1) {
      pm = 12
      py -= 1
    }
    const from = fmtDate(py, pm, 1)
    const to = fmtDate(py, pm, lastDayOfMonth(py, pm))
    return { periodKey: `${py}-${pad(pm)}`, from, to, label: `${py}年${pm}月` }
  }

  // quarterly
  const currentQuarter = Math.floor((month - 1) / 3) + 1
  if (quarterMode === 'end') {
    const startM = (currentQuarter - 1) * 3 + 1
    const endM = startM + 2
    const from = fmtDate(year, startM, 1)
    const to = fmtDate(year, endM, lastDayOfMonth(year, endM))
    return { periodKey: `${year}-Q${currentQuarter}`, from, to, label: `${year}年Q${currentQuarter}` }
  }

  // 季度开始统计上一季度
  let qy = year
  let qn = currentQuarter - 1
  if (qn < 1) {
    qn = 4
    qy -= 1
  }
  const startM = (qn - 1) * 3 + 1
  const endM = startM + 2
  const from = fmtDate(qy, startM, 1)
  const to = fmtDate(qy, endM, lastDayOfMonth(qy, endM))
  return { periodKey: `${qy}-Q${qn}`, from, to, label: `${qy}年Q${qn}` }
}

function isRuleDue(kind: ReportKind, rule: ReportScheduleRule, parts: LocalDateParts): boolean {
  if (!rule.enabled) return false
  if (parts.hour !== rule.hour || parts.minute !== rule.minute) return false

  if (kind === 'daily') return true
  if (kind === 'weekly') return parts.weekday === (rule.dayOfWeek ?? 1)
  if (kind === 'monthly') return parts.day === (rule.dayOfMonth ?? 1)

  // quarterly
  if (rule.quarterMode === 'end') {
    const isQuarterEndMonth = parts.month === 3 || parts.month === 6 || parts.month === 9 || parts.month === 12
    return isQuarterEndMonth && parts.day === lastDayOfMonth(parts.year, parts.month)
  }
  const isQuarterStartMonth = parts.month === 1 || parts.month === 4 || parts.month === 7 || parts.month === 10
  return isQuarterStartMonth && parts.day === 1
}

function formatYuan(cents: number): string {
  return (cents / 100).toFixed(2)
}

interface ComputedReport {
  kind: ReportKind
  periodKey: string
  rangeFrom: string
  rangeTo: string
  label: string
  expenseCents: number
  incomeCents: number
  txnCount: number
  topCategories: ReportTopCategory[]
  aiAnalysis: string | null
  sectionText: string
}

async function computeReport(
  kind: ReportKind,
  parts: LocalDateParts,
  rule: ReportScheduleRule,
): Promise<ComputedReport> {
  const range = resolvePeriodRange(kind, parts, rule.quarterMode ?? 'start')

  const [totalsRow] = await sql`
    SELECT
      COALESCE(SUM(CASE WHEN kind = 'expense' THEN amount_cents ELSE 0 END), 0)::bigint AS expense_cents,
      COALESCE(SUM(CASE WHEN kind = 'income' THEN amount_cents ELSE 0 END), 0)::bigint AS income_cents,
      COUNT(*)::int AS txn_count
    FROM transactions
    WHERE occurred_on >= ${range.from}::date
      AND occurred_on <= ${range.to}::date
  `

  const topRows = await sql`
    SELECT
      COALESCE(p.name || '>' || c.name, c.name, '未分类') AS name,
      SUM(t.amount_cents)::bigint AS amount_cents
    FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN categories p ON p.id = c.parent_id
    WHERE t.kind = 'expense'
      AND t.occurred_on >= ${range.from}::date
      AND t.occurred_on <= ${range.to}::date
    GROUP BY COALESCE(p.name || '>' || c.name, c.name, '未分类')
    ORDER BY SUM(t.amount_cents) DESC
    LIMIT 5
  `

  const expenseCents = Number(totalsRow?.expense_cents ?? 0)
  const incomeCents = Number(totalsRow?.income_cents ?? 0)
  const txnCount = Number(totalsRow?.txn_count ?? 0)
  const topCategories: ReportTopCategory[] = topRows.map((r) => ({
    name: String(r.name),
    amountCents: Number(r.amount_cents),
  }))

  let aiAnalysis: string | null = null
  if (rule.useAi && txnCount > 0) {
    try {
      const channel = await loadActiveAiChannel()
      if (channel) {
        const topText = topCategories.length
          ? topCategories.map((c) => `${c.name} ¥${formatYuan(c.amountCents)}`).join('、')
          : '无'
        aiAnalysis = await generateAiText({
          channel: {
            protocol: channel.protocol,
            baseUrl: channel.baseUrl,
            apiKey: channel.apiKey,
            model: channel.model,
          },
          messages: [
            {
              role: 'system',
              content: '你是简洁、温暖且克制的个人记账分析助手。基于用户统计数据给出一句简短点评与一条可执行建议，总字数控制在 90 字以内，不要使用 Markdown 标题。',
            },
            {
              role: 'user',
              content: `周期：${KIND_LABELS[kind]}（${range.label}）\n笔数：${txnCount} 笔\n支出：¥${formatYuan(expenseCents)}\n收入：¥${formatYuan(incomeCents)}\n结余：¥${formatYuan(incomeCents - expenseCents)}\n主要支出分类：${topText}`,
            },
          ],
          temperature: 0.4,
          maxOutputTokens: 200,
          timeoutMs: 20_000,
        })
      }
    } catch (err) {
      console.warn(`[reports] ${kind} AI 分析失败（已跳过）:`, err instanceof Error ? err.message : err)
    }
  }

  const lines = [
    `【${KIND_LABELS[kind]} · ${range.label}】`,
    `支出 ¥${formatYuan(expenseCents)} · 收入 ¥${formatYuan(incomeCents)}（${txnCount} 笔）`,
  ]
  if (topCategories.length > 0) {
    const topBrief = topCategories.slice(0, 3).map((c) => `${c.name} ¥${formatYuan(c.amountCents)}`).join(' / ')
    lines.push(`TOP：${topBrief}`)
  }
  if (aiAnalysis) {
    lines.push(`AI：${aiAnalysis}`)
  }

  return {
    kind,
    periodKey: range.periodKey,
    rangeFrom: range.from,
    rangeTo: range.to,
    label: range.label,
    expenseCents,
    incomeCents,
    txnCount,
    topCategories,
    aiAnalysis,
    sectionText: lines.join('\n'),
  }
}

async function hasReportLog(kind: ReportKind, periodKey: string): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM report_logs WHERE kind = ${kind} AND period_key = ${periodKey} LIMIT 1
  `
  return rows.length > 0
}

/**
 * 执行指定类型统计报告（可合并成一条 Bark 推送）。
 * force=true 时允许手动重新生成并覆盖同周期留档。
 */
export async function executeReports(
  kinds: ReportKind[],
  options: { force?: boolean; sendBark?: boolean; now?: Date } = {},
): Promise<{ logs: ReportLogDto[]; merged: boolean; barkSent: boolean; barkError: string | null }> {
  await ensureReportLogsTable()
  const schedules = await loadReportSchedules()
  const parts = getLocalParts(options.now)
  const targetKinds: ReportKind[] = []

  for (const kind of kinds) {
    const range = resolvePeriodRange(kind, parts, schedules[kind].quarterMode ?? 'start')
    if (!options.force && (await hasReportLog(kind, range.periodKey))) {
      continue
    }
    targetKinds.push(kind)
  }

  if (targetKinds.length === 0) {
    return { logs: [], merged: false, barkSent: false, barkError: null }
  }

  const computed: ComputedReport[] = []
  for (const kind of targetKinds) {
    computed.push(await computeReport(kind, parts, schedules[kind]))
  }

  const batchKey = randomUUID()
  const shouldSendBark = options.sendBark !== false
  let barkSent = false
  let barkError: string | null = null

  if (shouldSendBark) {
    const barkConfig = await loadBarkConfig()
    if (barkConfig && barkConfig.enabled) {
      const title =
        computed.length === 1
          ? `拾贝记账 · ${KIND_LABELS[computed[0]!.kind]}`
          : `拾贝记账 · ${computed.length}项合并统计`
      const body = computed.map((c) => c.sectionText).join('\n\n')
      const baseOrigin = process.env.APP_PUBLIC_URL?.replace(/\/+$/, '') || ''
      const url = baseOrigin ? `${baseOrigin}/stats` : undefined
      try {
        await sendBarkPush(barkConfig, { title, body, url })
        barkSent = true
      } catch (err) {
        barkError = err instanceof Error ? err.message : 'Bark 推送失败'
        console.warn('[reports] Bark 推送失败:', barkError)
      }
    } else if (options.force) {
      barkError = barkConfig ? 'Bark 推送已停用' : '尚未配置 Bark 推送'
    }
  }

  const saved: ReportLogDto[] = []
  for (const r of computed) {
    const [row] = await sql`
      INSERT INTO report_logs (
        period_key, kind, range_from, range_to,
        expense_cents, income_cents, txn_count,
        top_categories, ai_analysis, bark_sent, bark_error, batch_key
      ) VALUES (
        ${r.periodKey}, ${r.kind}, ${r.rangeFrom}::date, ${r.rangeTo}::date,
        ${r.expenseCents}, ${r.incomeCents}, ${r.txnCount},
        ${JSON.stringify(r.topCategories)}, ${r.aiAnalysis}, ${barkSent}, ${barkError}, ${batchKey}
      )
      ON CONFLICT (kind, period_key) DO UPDATE SET
        range_from = EXCLUDED.range_from,
        range_to = EXCLUDED.range_to,
        expense_cents = EXCLUDED.expense_cents,
        income_cents = EXCLUDED.income_cents,
        txn_count = EXCLUDED.txn_count,
        top_categories = EXCLUDED.top_categories,
        ai_analysis = EXCLUDED.ai_analysis,
        bark_sent = EXCLUDED.bark_sent,
        bark_error = EXCLUDED.bark_error,
        batch_key = EXCLUDED.batch_key,
        created_at = now()
      RETURNING *
    `
    if (row) saved.push(rowToDto(row))
  }

  return { logs: saved, merged: computed.length > 1, barkSent, barkError }
}

/** 供 standalone.ts 每分钟调度调用，同一分钟到期任务会自动合并推送且带互斥锁防并发冲突。 */
export async function tickScheduledReports(): Promise<void> {
  if (schedulerRunning) return
  schedulerRunning = true
  try {
    const schedules = await loadReportSchedules()
    const parts = getLocalParts(new Date())
    const dueKinds = (['daily', 'weekly', 'monthly', 'quarterly'] as ReportKind[]).filter((kind) =>
      isRuleDue(kind, schedules[kind], parts),
    )
    if (dueKinds.length === 0) return

    const result = await executeReports(dueKinds, { force: false, sendBark: true })
    if (result.logs.length > 0) {
      console.info('[reports] 定时统计完成:', {
        kinds: result.logs.map((l) => l.kind),
        merged: result.merged,
        barkSent: result.barkSent,
        barkError: result.barkError,
      })
    }
  } catch (err) {
    console.error('[reports] 定时统计执行异常:', err)
  } finally {
    schedulerRunning = false
  }
}

function rowToDto(row: Record<string, unknown>): ReportLogDto {
  let topCategories: ReportTopCategory[] = []
  try {
    const parsed = JSON.parse(String(row.top_categories ?? '[]')) as ReportTopCategory[]
    if (Array.isArray(parsed)) topCategories = parsed
  } catch {
    topCategories = []
  }
  const created = row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at ?? '')
  return {
    id: String(row.id),
    periodKey: String(row.period_key),
    kind: String(row.kind) as ReportKind,
    rangeFrom: String(row.range_from).slice(0, 10),
    rangeTo: String(row.range_to).slice(0, 10),
    expenseCents: Number(row.expense_cents ?? 0),
    incomeCents: Number(row.income_cents ?? 0),
    txnCount: Number(row.txn_count ?? 0),
    topCategories,
    aiAnalysis: row.ai_analysis ? String(row.ai_analysis) : null,
    barkSent: Boolean(row.bark_sent),
    barkError: row.bark_error ? String(row.bark_error) : null,
    batchKey: row.batch_key ? String(row.batch_key) : null,
    createdAt: created,
  }
}

export async function listReportLogs(limit = 20): Promise<ReportLogDto[]> {
  await ensureReportLogsTable()
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)))
  const rows = await sql`
    SELECT * FROM report_logs ORDER BY created_at DESC LIMIT ${safeLimit}
  `
  return rows.map((r) => rowToDto(r))
}
