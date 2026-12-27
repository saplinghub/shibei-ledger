/** 查询定时统计历史留档，便于复盘。 */
import { listReportLogs } from '../_lib/reports.ts'
import { json, queryParam, route } from '../_lib/route.ts'

export default route({
  GET: async (req, res) => {
    const rawLimit = Number(queryParam(req, 'limit') ?? 20)
    const limit = Number.isFinite(rawLimit) ? rawLimit : 20
    const logs = await listReportLogs(limit)
    json(res, 200, { logs })
  },
})
