/** 腾讯云 COS 存储配置接口：读取脱敏状态、保存及清除。 */
import { z } from 'zod'
import { clearCosConfig, loadCosConfig, maskValue, saveCosConfig } from '../_lib/cos.ts'
import { json, parseBody, route } from '../_lib/route.ts'

const saveSchema = z.object({
  secretId: z.string().trim().min(6, 'SecretId 过短').max(200),
  secretKey: z.string().trim().min(6, 'SecretKey 过短').max(200),
  bucket: z.string().trim().min(3, 'Bucket 名称不合法').max(128),
  region: z.string().trim().min(3, 'Region 不合法').max(64),
})

export default route({
  GET: async (_req, res) => {
    const config = await loadCosConfig()
    if (!config) {
      json(res, 200, {
        configured: false,
        secretIdPreview: null,
        secretKeyPreview: null,
        bucket: null,
        region: null,
        source: 'none',
      })
      return
    }
    json(res, 200, {
      configured: true,
      secretIdPreview: maskValue(config.secretId),
      secretKeyPreview: maskValue(config.secretKey),
      bucket: config.bucket,
      region: config.region,
      source: config.source,
    })
  },

  POST: async (req, res) => {
    const input = parseBody(req, saveSchema)
    await saveCosConfig(input)
    json(res, 200, {
      configured: true,
      secretIdPreview: maskValue(input.secretId),
      secretKeyPreview: maskValue(input.secretKey),
      bucket: input.bucket,
      region: input.region,
      source: 'db',
    })
  },

  DELETE: async (_req, res) => {
    await clearCosConfig()
    json(res, 200, { ok: true })
  },
})
