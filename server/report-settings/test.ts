/** 发送一条 Bark 测试推送，验证地址与 Device Key 是否可用。 */
import { loadBarkConfig, sendBarkPush } from '../_lib/bark.ts'
import { ApiError, json, route } from '../_lib/route.ts'

export default route({
  POST: async (_req, res) => {
    const config = await loadBarkConfig()
    if (!config) {
      throw new ApiError(400, '请先保存 Bark 推送配置。', 'bark_not_configured')
    }
    try {
      await sendBarkPush(config, {
        title: '拾贝记账 · 测试通知',
        body: 'Bark 推送配置成功！后续定时统计将通过此通道送达。',
      })
    } catch (err) {
      throw new ApiError(502, err instanceof Error ? err.message : 'Bark 推送失败', 'bark_send_failed')
    }
    json(res, 200, { ok: true })
  },
})
