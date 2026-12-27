/** 修改与删除账目，支持安全变更类型（支出/收入/转账）。 */
import { eq } from 'drizzle-orm'
import { transactions } from '../../db/schema.ts'
import { db } from '../_lib/db.ts'
import { loadTransaction } from '../_lib/queries.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { pathId, transactionUpdateSchema } from '../_lib/validators.ts'

export default route({
  GET: async (req, res) => {
    const id = pathId(req)
    const dto = await loadTransaction(id)
    if (!dto) throw new ApiError(404, '找不到了，可能已经被删除', 'transaction_not_found')
    json(res, 200, { transaction: dto })
  },

  PATCH: async (req, res) => {
    const id = pathId(req)
    const input = parseBody(req, transactionUpdateSchema)

    const [existing] = await db()
      .select({
        id: transactions.id,
        kind: transactions.kind,
        accountId: transactions.accountId,
        toAccountId: transactions.toAccountId,
      })
      .from(transactions)
      .where(eq(transactions.id, id))

    if (!existing) throw new ApiError(404, '找不到了，可能已经被删除', 'transaction_not_found')

    const nextKind = input.kind ?? existing.kind
    const kindChanged = nextKind !== existing.kind
    const isTransfer = nextKind === 'transfer'
    const patch: Partial<typeof transactions.$inferInsert> = { updatedAt: new Date() }

    if (kindChanged) patch.kind = nextKind
    if (input.amountCents !== undefined) patch.amountCents = input.amountCents
    if (input.occurredOn !== undefined) patch.occurredOn = input.occurredOn
    if (input.note !== undefined) patch.note = input.note
    if (input.accountId !== undefined) patch.accountId = input.accountId ?? null

    if (isTransfer) {
      patch.categoryId = null
      const nextTo = input.toAccountId !== undefined ? input.toAccountId : existing.toAccountId
      if (nextTo == null) {
        throw new ApiError(400, '转账必须有一个转入账户', 'missing_to_account')
      }
      const nextFrom = input.accountId !== undefined ? input.accountId : existing.accountId
      if (nextFrom == null) {
        throw new ApiError(400, '转账必须有一个转出账户', 'missing_account')
      }
      patch.toAccountId = nextTo
      if (nextFrom === nextTo) {
        throw new ApiError(400, '转账的转出与转入账户必须是两个不同的账户', 'same_account')
      }
    } else {
      patch.toAccountId = null
      if (input.categoryId !== undefined) {
        patch.categoryId = input.categoryId ?? null
      } else if (kindChanged) {
        // 切换收支类型且未传入新分类时，清空旧分类避免外键类型冲突
        patch.categoryId = null
      }
    }

    await db().update(transactions).set(patch).where(eq(transactions.id, id))

    json(res, 200, { transaction: await loadTransaction(id) })
  },

  DELETE: async (req, res) => {
    const id = pathId(req)

    const [existing] = await db()
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.id, id))

    if (!existing) throw new ApiError(404, '找不到了，可能已经被删除', 'transaction_not_found')

    await db().delete(transactions).where(eq(transactions.id, id))
    json(res, 200, { ok: true })
  },
})
