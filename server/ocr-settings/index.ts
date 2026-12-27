/** 百度 OCR 配置接口：读取脱敏状态、保存及清除 Key。 */
import { z } from 'zod'
import {
  clearBaiduOcrConfig,
  loadBaiduOcrConfig,
  maskSecret,
  saveBaiduOcrConfig,
} from '../_lib/baidu-ocr.ts'
import { json, parseBody, route } from '../_lib/route.ts'

const saveSchema = z.object({
  apiKey: z.string().trim().min(6, 'API Key 过短').max(200),
  secretKey: z.string().trim().min(6, 'Secret Key 过短').max(200),
})

export default route({
  GET: async (_req, res) => {
    const config = await loadBaiduOcrConfig()
    if (!config) {
      json(res, 200, {
        configured: false,
        apiKeyPreview: null,
        secretKeyPreview: null,
        source: 'none',
      })
      return
    }
    json(res, 200, {
      configured: true,
      apiKeyPreview: maskSecret(config.apiKey),
      secretKeyPreview: maskSecret(config.secretKey),
      source: config.source,
    })
  },

  POST: async (req, res) => {
    const input = parseBody(req, saveSchema)
    await saveBaiduOcrConfig(input.apiKey, input.secretKey)
    json(res, 200, {
      configured: true,
      apiKeyPreview: maskSecret(input.apiKey),
      secretKeyPreview: maskSecret(input.secretKey),
      source: 'db',
    })
  },

  DELETE: async (_req, res) => {
    await clearBaiduOcrConfig()
    json(res, 200, { ok: true })
  },
})
