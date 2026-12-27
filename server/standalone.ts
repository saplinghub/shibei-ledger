/** 独立 Node.js 生产服务入口：同时托管前端 dist/ 静态资源、/api 接口与每日凌晨 1:00 周期账补记。 */
import { createReadStream, existsSync, statSync } from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import apiHandler from './router.ts'
import { runCronJobs } from './_lib/cron-jobs.ts'
import { closeDbClients } from './_lib/db.ts'
import { tickScheduledReports } from './_lib/reports.ts'

const ROOT = path.resolve(import.meta.dirname, '..')
const DIST_DIR = path.join(ROOT, 'dist')
const PORT = Number.parseInt(process.env.PORT ?? '3000', 10)
const HOST = process.env.HOST ?? '0.0.0.0'
const MAX_BODY_BYTES = 6 * 1024 * 1024

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    const key = part.slice(0, eq).trim()
    if (!key) continue
    const raw = part.slice(eq + 1).trim()
    try {
      cookies[key] = decodeURIComponent(raw)
    } catch {
      cookies[key] = raw
    }
  }
  return cookies
}

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined
  const raw = await readRawBody(req)
  if (raw.length === 0) return undefined
  const text = raw.toString('utf8')
  const type = String(req.headers['content-type'] ?? '')
  if (type.includes('application/json')) {
    try {
      return JSON.parse(text) as unknown
    } catch {
      return undefined
    }
  }
  if (type.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(text))
  }
  return text
}

function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): void {
  const decoded = (() => {
    try {
      return decodeURIComponent(pathname)
    } catch {
      return '/'
    }
  })()

  // 防目录穿越
  const safePath = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '')
  let filePath = path.join(DIST_DIR, safePath)

  const existsAsFile = existsSync(filePath) && statSync(filePath).isFile()
  if (!existsAsFile) {
    // 非静态资源扩展名回退到 SPA index.html
    if (path.extname(safePath) !== '') {
      res.statusCode = 404
      res.setHeader('content-type', 'text/plain; charset=utf-8')
      res.end('Not Found')
      return
    }
    filePath = path.join(DIST_DIR, 'index.html')
  }

  if (!filePath.startsWith(DIST_DIR) || !existsSync(filePath)) {
    res.statusCode = 404
    res.end('Not Found')
    return
  }

  const ext = path.extname(filePath).toLowerCase()
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream'
  const isAsset = pathname.startsWith('/assets/')
  const isHtml = ext === '.html' || path.basename(filePath) === 'sw.js'

  res.statusCode = 200
  res.setHeader('content-type', contentType)
  if (isAsset) {
    res.setHeader('cache-control', 'public, max-age=31536000, immutable')
  } else if (isHtml) {
    res.setHeader('cache-control', 'no-cache')
  } else {
    res.setHeader('cache-control', 'public, max-age=604800')
  }

  if (req.method === 'HEAD') {
    res.end()
    return
  }
  createReadStream(filePath).pipe(res)
}

function scheduleDailyCron(): NodeJS.Timeout {
  const tz = process.env.APP_TIME_ZONE ?? 'Asia/Shanghai'
  const now = new Date()
  // 计算下一个北京时间 01:00（UTC 17:00）
  const next = new Date(now)
  next.setUTCHours(17, 0, 0, 0)
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1)
  }
  const delay = next.getTime() - now.getTime()
  console.info(`[cron] 已启用进程内定时补记（${tz} 每日 01:00），下次执行：${next.toISOString()}`)

  return setTimeout(() => {
    void (async () => {
      try {
        const jobs = await runCronJobs()
        console.info('[cron] 每日定时补记完成:', JSON.stringify(jobs))
      } catch (err) {
        console.error('[cron] 每日定时补记失败:', err)
      } finally {
        cronTimer = scheduleDailyCron()
      }
    })()
  }, delay)
}

let cronTimer: NodeJS.Timeout | undefined
let reportTimer: NodeJS.Timeout | undefined

const server = http.createServer((req, res) => {
  const pathname = (req.url ?? '/').split('?')[0] ?? '/'

  if (pathname === '/api' || pathname.startsWith('/api/')) {
    void (async () => {
      try {
        const augmented = req as IncomingMessage & Record<string, unknown>
        augmented.cookies = parseCookies(req.headers.cookie)
        augmented.body = await readBody(req)
        await apiHandler(augmented, res)
      } catch (err) {
        console.error('[server] API 处理失败:', err)
        if (!res.headersSent) {
          res.statusCode = 500
          res.setHeader('content-type', 'application/json; charset=utf-8')
        }
        if (!res.writableEnded) res.end(JSON.stringify({ error: '服务器内部错误', code: 'internal_error' }))
      }
    })()
    return
  }

  serveStatic(req, res, pathname)
})

server.listen(PORT, HOST, () => {
  console.info(`[shibei-ledger] 服务已启动: http://${HOST}:${PORT}`)
  cronTimer = scheduleDailyCron()
  reportTimer = setInterval(() => {
    void tickScheduledReports()
  }, 60_000)
  reportTimer.unref()
  console.info('[reports] 已启用定时统计调度（每 60s 检测一次，同刻任务自动合并 Bark 推送）')
})

async function shutdown(signal: string): Promise<void> {
  console.info(`[shibei-ledger] 收到 ${signal}，正在关闭...`)
  if (cronTimer) clearTimeout(cronTimer)
  if (reportTimer) clearInterval(reportTimer)
  server.close(() => {
    void closeDbClients().finally(() => process.exit(0))
  })
  setTimeout(() => process.exit(1), 10_000).unref()
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
