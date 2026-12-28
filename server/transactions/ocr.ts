/** iOS 快捷指令 OCR 自动记账接口：接收原始 OCR 文本，调用已启用的 AI 渠道解析并落库。 */
import type { OcrTransactionResponse } from '../../shared/contracts.ts'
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
import {
  buildOcrSummary,
  extractBillFromOcr,
} from '../_lib/ocr-bill.ts'
import { nowTimeInAppZone, todayInAppZone } from '../_lib/period.ts'
import { loadTransaction } from '../_lib/queries.ts'
import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess } from '../_lib/rate-limit.ts'
import { ApiError, json, parseBody, route, type ApiRequest, type ApiResponse } from '../_lib/route.ts'
import { ocrTransactionCreateSchema } from '../_lib/validators.ts'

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

/** 支持 Bearer / X-Api-Key（供 iOS 快捷指令）或已登录会话 Cookie。 */
async function authenticateOcrRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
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
      await authenticateOcrRequest(req, res)

      // 兼容 iOS 快捷指令直接发送 text/plain 纯文本或标准 JSON 对象。
      if (typeof req.body === 'string') {
        req.body = { ocrText: req.body }
      }
      const rawBody =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null
      console.info('[transactions:ocr:req]', {
        contentType: String(req.headers['content-type'] ?? ''),
        contentLength: String(req.headers['content-length'] ?? ''),
        userAgent: String(req.headers['user-agent'] ?? '').slice(0, 120),
        bodyType: typeof req.body,
        bodyKeys: rawBody ? Object.keys(rawBody) : [],
        ocrTextLen: typeof rawBody?.ocrText === 'string' ? rawBody.ocrText.length : 0,
        imageBase64Type: rawBody ? typeof rawBody.imageBase64 : 'undefined',
        imageBase64Len: typeof rawBody?.imageBase64 === 'string' ? rawBody.imageBase64.length : 0,
      })
      const input = parseBody(req, ocrTransactionCreateSchema)

      const activeChannel = await loadActiveAiChannel()
      if (!activeChannel) {
        throw new ApiError(400, '尚未在设置中配置并启用 AI 渠道。', 'ai_not_configured')
      }

      const { categories: activeCategories, accounts: activeAccounts } = await loadActiveCatalog()
      const today = todayInAppZone()

      // 混合 OCR：优先使用手机本地 ocrText；若为空或解析失败且附带 imageBase64，自动兜底调用百度 OCR
      let usedOcrSource: 'local' | 'baidu' = 'local'
      let finalOcrText = input.ocrText
      let parsed: Awaited<ReturnType<typeof extractBillFromOcr>>

      const parseWithText = (ocrText: string) =>
        extractBillFromOcr(
          {
            ocrText,
            today,
            categories: activeCategories,
            accounts: activeAccounts,
            overrideOccurredOn: input.occurredOn,
            overrideAccountId: input.accountId,
            defaultAccountId: input.defaultAccountId,
          },
          { channel: activeChannel },
        )

      if (finalOcrText.length > 0) {
        try {
          parsed = await parseWithText(finalOcrText)
        } catch (localErr) {
          if (!input.imageBase64) throw localErr
          console.warn('[transactions:ocr] 本地 OCR 解析未成功，尝试百度 OCR 兜底:', localErr instanceof Error ? localErr.message : localErr)
          finalOcrText = await recognizeImageWithBaiduOcr(input.imageBase64)
          usedOcrSource = 'baidu'
          parsed = await parseWithText(finalOcrText)
        }
      } else {
        finalOcrText = await recognizeImageWithBaiduOcr(input.imageBase64!)
        usedOcrSource = 'baidu'
        parsed = await parseWithText(finalOcrText)
      }

      const orderNo = extractOrderNo(finalOcrText)
      const occurredTime = extractOccurredTime(finalOcrText, parsed.occurredOn) ?? nowTimeInAppZone()

      if (input.dryRun) {
        const dup = await findDuplicateTransaction({
          kind: parsed.kind,
          amountCents: parsed.amountCents,
          occurredOn: parsed.occurredOn,
          categoryId: parsed.kind === 'transfer' ? null : parsed.categoryId,
          accountId: parsed.accountId,
          note: parsed.note,
          externalOrderNo: orderNo,
        })
        const summary = dup
          ? `${dup.reason === 'order_no' ? '该订单已记账' : '疑似重复'}（${formatDuplicateSummary(dup)}）`
          : buildOcrSummary(parsed, false)
        json(res, 200, {
          saved: false,
          ocrSource: usedOcrSource,
          duplicate: Boolean(dup),
          duplicateReason: dup?.reason ?? null,
          orderNo,
          transaction: null,
          parsed,
          summary,
        })
        return
      }

      // iOS 快捷指令无交互场景：订单号精准去重强制拦截；疑似重复默认拦截（除非显式 allowDuplicate）
      const dup = await findDuplicateTransaction({
        kind: parsed.kind,
        amountCents: parsed.amountCents,
        occurredOn: parsed.occurredOn,
        categoryId: parsed.kind === 'transfer' ? null : parsed.categoryId,
        accountId: parsed.accountId,
        note: parsed.note,
        externalOrderNo: orderNo,
      })
      if (dup && (dup.reason === 'order_no' || !input.allowDuplicate)) {
        const prefix = dup.reason === 'order_no' ? '该订单已记账，未重复写入' : '疑似重复，未重复记账'
        json(res, 200, {
          saved: false,
          ocrSource: usedOcrSource,
          duplicate: true,
          duplicateReason: dup.reason,
          orderNo,
          transaction: null,
          parsed,
          summary: `${prefix}：${formatDuplicateSummary(dup)}`,
        })
        return
      }

      const [created] = await db()
        .insert(transactions)
        .values({
          id: input.id,
          kind: parsed.kind,
          amountCents: parsed.amountCents,
          occurredOn: parsed.occurredOn,
          categoryId: parsed.kind === 'transfer' ? null : parsed.categoryId,
          accountId: parsed.accountId,
          toAccountId: parsed.kind === 'transfer' ? parsed.toAccountId : null,
          note: parsed.note,
        })
        .onConflictDoNothing({ target: transactions.id })
        .returning({ id: transactions.id })

      if (!created && !input.id) {
        throw new ApiError(500, '账目写入失败', 'insert_failed')
      }

      if (created) {
        // 非阻塞上传截图至腾讯云 COS（失败不影响入账）
        let receiptImageKey: string | null = null
        if (input.imageBase64) {
          try {
            receiptImageKey = await uploadReceiptImageToCos(created.id, parsed.occurredOn, input.imageBase64)
          } catch (err) {
            console.warn('[transactions:ocr] COS 上传失败（不影响记账）:', err instanceof Error ? err.message : err)
          }
        }
        await setTransactionOcrMeta(created.id, {
          externalOrderNo: orderNo,
          occurredTime,
          ocrRawText: finalOcrText,
          receiptImageKey,
        })
      }

      const dto = await loadTransaction(created?.id ?? input.id!)
      if (!dto) {
        throw new ApiError(500, '账目写入失败', 'insert_failed')
      }

      console.info('[transactions:ocr]', {
        ocrSource: usedOcrSource,
        hasImage: Boolean(input.imageBase64),
        imageChars: input.imageBase64?.length ?? 0,
        kind: parsed.kind,
        amountCents: parsed.amountCents,
        occurredOn: parsed.occurredOn,
        dateFallback: parsed.dateFallback,
        confidence: parsed.confidence,
        created: Boolean(created),
      })

      const payload: OcrTransactionResponse = {
        saved: true,
        transaction: dto,
        parsed,
        summary: buildOcrSummary(parsed, true) + (usedOcrSource === 'baidu' ? '（百度兜底）' : ''),
      }
      json(res, created ? 201 : 200, payload)
    },
  },
  { auth: false, errorSummary: (message) => `记账失败：${message}` },
)
