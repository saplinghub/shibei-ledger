/** 延迟创建 PostgreSQL 连接池客户端（pg + drizzle-orm/node-postgres），兼容原有 sql() 模板标签与 Drizzle 查询。 */
import { Pool, types } from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { schema } from '../../db/schema.ts'
import { databaseUrl } from './env.ts'

// 确保 PostgreSQL date (OID 1082) 按 'YYYY-MM-DD' 字符串返回，避免 JS Date 时区偏移。
types.setTypeParser(1082, (value: string) => value)

export type SqlRow = Record<string, unknown>
export type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<SqlRow[]>
export type Database = NodePgDatabase<typeof schema>

let cachedPool: Pool | undefined
let cachedSql: Sql | undefined
let cachedDb: Database | undefined

/** 共享连接池实例 */
export function pool(): Pool {
  if (!cachedPool) {
    cachedPool = new Pool({
      connectionString: databaseUrl(),
      max: 10,
      idleTimeoutMillis: 30_000,
    })
  }
  return cachedPool
}

/** 原生 SQL 标签模板，自动转换为参数化查询并返回 rows 数组。 */
export function sql(): Sql {
  if (!cachedSql) {
    cachedSql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      let text = strings[0] ?? ''
      for (let i = 0; i < values.length; i += 1) {
        text += `$${i + 1}${strings[i + 1] ?? ''}`
      }
      const result = await pool().query(text, values)
      return result.rows as SqlRow[]
    }
  }
  return cachedSql
}

/** Drizzle 实例（带 schema，故有 db.query.* 的类型推导） */
export function db(): Database {
  cachedDb ??= drizzle(pool(), { schema })
  return cachedDb
}

/** 优雅关闭连接池 */
export async function closeDbClients(): Promise<void> {
  const current = cachedPool
  cachedPool = undefined
  cachedSql = undefined
  cachedDb = undefined
  if (current) await current.end()
}

/** 供测试或热重载使用 */
export function resetDbClients(): void {
  void closeDbClients()
}

/** 沿 cause 链读取 SQLSTATE，兼容 Drizzle 包装的驱动错误。 */
export function pgErrorCode(err: unknown): string | undefined {
  let current: unknown = err

  for (let depth = 0; depth < 5 && current != null; depth += 1) {
    if (typeof current !== 'object') return undefined

    const code = (current as { code?: unknown }).code
    // SQLSTATE 前两位须为数字，避免误识别 Node errno。
    if (typeof code === 'string' && /^[0-9]{2}[0-9A-Z]{3}$/.test(code)) return code

    current = (current as { cause?: unknown }).cause
  }

  return undefined
}

/** 同时识别 RESTRICT 与 NO ACTION 的引用约束错误。 */
export function isReferenceViolation(err: unknown): boolean {
  const code = pgErrorCode(err)
  return code === '23001' || code === '23503'
}

/** 唯一约束违例：同级重名 */
export function isUniqueViolation(err: unknown): boolean {
  return pgErrorCode(err) === '23505'
}

/** CHECK 约束违例：写入了不满足形态要求的数据 */
export function isCheckViolation(err: unknown): boolean {
  return pgErrorCode(err) === '23514'
}
