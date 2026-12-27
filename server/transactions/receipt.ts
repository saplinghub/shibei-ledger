/** 鉴权代理读取某笔交易的私有 COS 账单原图。 */
import { eq } from 'drizzle-orm'
import { transactions } from '../../db/schema.ts'
import { fetchReceiptImageFromCos } from '../_lib/cos.ts'
import { db } from '../_lib/db.ts'
import { ApiError, route } from '../_lib/route.ts'
import { pathId } from '../_lib/validators.ts'

export default route({
  GET: async (req, res) => {
    const id = pathId(req)
    const [row] = await db()
      .select({ receiptImageKey: transactions.receiptImageKey })
      .from(transactions)
      .where(eq(transactions.id, id))
      .limit(1)

    if (!row || !row.receiptImageKey) {
      throw new ApiError(404, '这笔账目没有关联的账单原图', 'receipt_not_found')
    }

    const { buffer, contentType } = await fetchReceiptImageFromCos(row.receiptImageKey)
    res.statusCode = 200
    res.setHeader('content-type', contentType)
    res.setHeader('cache-control', 'private, max-age=3600')
    res.setHeader('content-length', buffer.length)
    res.end(buffer)
  },
})
