/** 图片识图记账接口：接收账单截图 base64，先调用百度 OCR 提取文字，再交由已启用的 AI 渠道解析入账。 */
import { z } from 'zod'
import { transactions } from '../../db/schema.ts'
import { loadActiveAiChannel, loadActiveCatalog } from '../_lib/ai-channels.ts'
import { readSession, verifyAccessKey } from '../_lib/auth.ts'
import { recognizeImageWithBaiduOcr } from '../_lib/baidu-ocr.ts'
import { uploadReceiptImageToCos } from '../_lib/cos.ts'
import { db } from '../_lib/db.ts'
import {
  extractOccurredTime,
  extractOrderNo,
  findDuplicateTransaction,
  formatDuplicateSummary,
  setTransactionOcrMeta,
} from '../_lib/dedupe.ts'
import { buildOcrSummary, extractBillFromOcr } from '../_lib/ocr-bill.ts'
import { nowTimeInAppZone, todayInAppZone } from '../_lib/period.ts'
import { loadTransaction } from '../_lib/queries.ts'
import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess } from '../_lib/rate-limit.ts'
import { ApiError, json, parseBody, route, type ApiRequest, type ApiResponse } from '../_lib/route.ts'

const ocrImageSchema = z.object({
  imageBase64: z.string().trim().min(20, '请上传有效的图片'),
  dryRun: z.boolean().optional().default(false),
  allowDuplicate: z.boolean().optional().default(false),
})

function extractHeaderApiKey(req: ApiRequest): string | null {
  const authorization = req.headers.authorization
  if (typeof authorization === 'string') {
    const match = authorization.match(/^Bearer\s+(.+)$/i)
    if (match?.[1]?.trim()) return match[1].trim()
  }
  const headerKey = req.headers['x-api-key']
  const single = Array.isArray(headerKey) ? headerKey[0] : headerKey
  if (typeof single === 'string' && single.trim()) return single.trim()
  return null
}

async function authenticate(req: ApiRequest, res: ApiResponse): Promise<void> {
  const apiKey = extractHeaderApiKey(req)
  if (apiKey !== null) {
    assertLoginAllowed(req)
    const ok = await verifyAccessKey(apiKey)
    if (!ok) {
      recordLoginFailure(req)
      throw new ApiError(401, '访问密钥无效', 'unauthorized')
    }
    recordLoginSuccess(req)
    return
  }
  const session = await readSession(req, res)
  if (!session) {
    throw new ApiError(401, '需要先登录或携带有效的访问密钥', 'unauthorized')
  }
}

export default route(
  {
    POST: async (req, res) => {
      await authenticate(req, res)
      const input = parseBody(req, ocrImageSchema)

      const activeChannel = await loadActiveAiChannel()
      if (!activeChannel) {
        throw new ApiError(400, '尚未在设置中配置并启用 AI 渠道。', 'ai_not_configured')
      }

      const ocrText = await recognizeImageWithBaiduOcr(input.imageBase64)
      const orderNo = extractOrderNo(ocrText)
      const { categories: activeCategories, accounts: activeAccounts } = await loadActiveCatalog()
      const today = todayInAppZone()

      const parsed = await extractBillFromOcr(
        {
          ocrText,
          today,
          categories: activeCategories,
          accounts: activeAccounts,
        },
        { channel: activeChannel },
      )
      const occurredTime = extractOccurredTime(ocrText, parsed.occurredOn) ?? nowTimeInAppZone()

      const dup = await findDuplicateTransaction({
        kind: parsed.kind,
        amountCents: parsed.amountCents,
        occurredOn: parsed.occurredOn,
        categoryId: parsed.kind === 'transfer' ? null : parsed.categoryId,
        accountId: parsed.accountId,
        note: parsed.note,
        externalOrderNo: orderNo,
      })

      if (input.dryRun) {
        const summary = dup
          ? `${dup.reason === 'order_no' ? '该订单已记账' : '疑似重复'}（${formatDuplicateSummary(dup)}）`
          : buildOcrSummary(parsed, false)
        json(res, 200, {
          saved: false,
          duplicate: Boolean(dup),
          duplicateReason: dup?.reason ?? null,
          orderNo,
          ocrText,
          transaction: null,
          parsed,
          summary,
        })
        return
      }

      if (dup && (dup.reason === 'order_no' || !input.allowDuplicate)) {
        const prefix = dup.reason === 'order_no' ? '该订单已记账，未重复写入' : '疑似重复账目'
        json(res, dup.reason === 'order_no' ? 200 : 409, {
          saved: false,
          duplicate: true,
          duplicateReason: dup.reason,
          orderNo,
          ocrText,
          transaction: null,
          parsed,
          summary: `${prefix}：${formatDuplicateSummary(dup)}`,
          error: `${prefix}：${formatDuplicateSummary(dup)}`,
          code: dup.reason === 'order_no' ? 'duplicate_order' : 'possible_duplicate',
        })
        return
      }

      const [created] = await db()
        .insert(transactions)
        .values({
          kind: parsed.kind,
          amountCents: parsed.amountCents,
          occurredOn: parsed.occurredOn,
          categoryId: parsed.kind === 'transfer' ? null : parsed.categoryId,
          accountId: parsed.accountId,
          toAccountId: parsed.kind === 'transfer' ? parsed.toAccountId : null,
          note: parsed.note,
        })
        .returning({ id: transactions.id })

      if (!created) throw new ApiError(500, '账目写入失败', 'insert_failed')

      // 非阻塞上传账单原图至腾讯云 COS（失败不影响入账）
      let receiptImageKey: string | null = null
      try {
        receiptImageKey = await uploadReceiptImageToCos(created.id, parsed.occurredOn, input.imageBase64)
      } catch (err) {
        console.warn('[ocr-image] COS 上传失败（不影响记账）:', err instanceof Error ? err.message : err)
      }

      await setTransactionOcrMeta(created.id, {
        externalOrderNo: orderNo,
        occurredTime,
        ocrRawText: ocrText,
        receiptImageKey,
      })

      const dto = await loadTransaction(created.id)
      if (!dto) throw new ApiError(500, '账目写入失败', 'insert_failed')

      json(res, 201, {
        saved: true,
        duplicate: false,
        orderNo,
        ocrText,
        transaction: dto,
        parsed,
        summary: buildOcrSummary(parsed, true),
      })
    },
  },
  { auth: false, errorSummary: (message) => `识图记账失败：${message}` },
)
