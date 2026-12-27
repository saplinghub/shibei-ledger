/** 定时统计与 Bark 推送配置接口。 */
import { z } from 'zod'
import {
  clearBarkConfig,
  loadBarkConfig,
  normalizeBarkConfig,
  saveBarkConfig,
  toBarkPublicConfig,
} from '../_lib/bark.ts'
import {
  loadReportSchedules,
  sanitizeSchedules,
  saveReportSchedules,
} from '../_lib/reports.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'

const ruleSchema = z.object({
  enabled: z.boolean(),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  dayOfWeek: z.number().int().min(1).max(7).optional(),
  dayOfMonth: z.number().int().min(1).max(28).optional(),
  quarterMode: z.enum(['start', 'end']).optional(),
  useAi: z.boolean().default(true),
})

const saveSchema = z.object({
  bark: z
    .object({
      serverUrl: z.string().trim().min(1, '请填写 Bark 服务地址或完整推送链接').max(500),
      deviceKey: z.string().trim().max(200).optional(),
      group: z.string().trim().max(40).optional(),
      sound: z.string().trim().max(40).optional(),
      icon: z.string().trim().max(500).optional(),
      enabled: z.boolean().optional(),
    })
    .optional(),
  schedules: z
    .object({
      daily: ruleSchema,
      weekly: ruleSchema,
      monthly: ruleSchema,
      quarterly: ruleSchema,
    })
    .optional(),
})

export default route({
  GET: async (_req, res) => {
    const [bark, schedules] = await Promise.all([loadBarkConfig(), loadReportSchedules()])
    json(res, 200, {
      bark: toBarkPublicConfig(bark),
      schedules,
    })
  },

  POST: async (req, res) => {
    const input = parseBody(req, saveSchema)
    let bark = await loadBarkConfig()
    let schedules = await loadReportSchedules()

    if (input.bark) {
      let normalized: ReturnType<typeof normalizeBarkConfig>
      try {
        normalized = normalizeBarkConfig({
          serverUrl: input.bark.serverUrl,
          deviceKey: input.bark.deviceKey,
          group: input.bark.group,
          sound: input.bark.sound,
          icon: input.bark.icon,
          enabled: input.bark.enabled,
        })
      } catch (err) {
        throw new ApiError(400, err instanceof Error ? err.message : 'Bark 配置无效', 'invalid_bark')
      }

      // 如果前端留空 deviceKey 且已有同域名历史 Key，则保留原 Key
      if (!normalized.deviceKey && bark && bark.serverUrl === normalized.serverUrl) {
        normalized.deviceKey = bark.deviceKey
      }
      if (!normalized.deviceKey) {
        throw new ApiError(400, '请填写 Device Key（或直接粘贴含 Key 的完整 Bark 链接）', 'missing_bark_key')
      }

      await saveBarkConfig(normalized)
      bark = normalized
    }

    if (input.schedules) {
      const next = sanitizeSchedules(input.schedules)
      await saveReportSchedules(next)
      schedules = next
    }

    json(res, 200, {
      bark: toBarkPublicConfig(bark),
      schedules,
    })
  },

  DELETE: async (_req, res) => {
    await clearBarkConfig()
    const schedules = await loadReportSchedules()
    json(res, 200, {
      bark: toBarkPublicConfig(null),
      schedules,
    })
  },
})
