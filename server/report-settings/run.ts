/** 手动触发一次统计报告（支持单个或多个类型合并 Bark 推送）。 */
import { z } from 'zod'
import { executeReports } from '../_lib/reports.ts'
import { json, parseBody, route } from '../_lib/route.ts'

const runSchema = z.object({
  kinds: z.array(z.enum(['daily', 'weekly', 'monthly', 'quarterly'])).min(1).max(4),
  sendBark: z.boolean().default(true),
})

export default route({
  POST: async (req, res) => {
    const input = parseBody(req, runSchema)
    const result = await executeReports(input.kinds, {
      force: true,
      sendBark: input.sendBark,
    })
    json(res, 200, result)
  },
})
