// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { extractOccurredTime } from '../../server/_lib/dedupe.ts'
import { nowTimeInAppZone } from '../../server/_lib/period.ts'

const NOW = new Date('2026-12-28T07:53:32.000Z') // 北京时间 15:53:32
const TZ = 'Asia/Shanghai'

describe('extractOccurredTime', () => {
  test('忽略优惠券有效期等未来截止时间，不把它当成交易时间', () => {
    const ocrText = [
      '15:53',
      '〈订早许情',
      'L 待使用',
      '请在 2027-01-04 23:59（含）前到店消费',
      '汉堡王【工作日限定】果香鸡排堡4件套',
      '实付¥14.89>',
    ].join('\n')
    expect(extractOccurredTime(ocrText, '2026-12-28', NOW, TZ)).toBeNull()
    expect(nowTimeInAppZone(NOW, TZ)).toBe('15:53:32')
  })

  test('优先取明确的支付/交易时间标签', () => {
    const ocrText = '请在 2027-01-04 23:59（含）前到店消费\n支付时间\n2026-12-28 14:59:48'
    expect(extractOccurredTime(ocrText, '2026-12-28', NOW, TZ)).toBe('14:59:48')
  })

  test('兼容中文年月日无空格格式与历史日期', () => {
    const later = new Date('2026-12-27T06:00:00.000Z')
    expect(extractOccurredTime('2026年12月25日18:15:46', '2026-12-25', later, TZ)).toBe('18:15:46')
  })

  test('拒绝晚于当前时间的交易时间和与交易日期不符的时间', () => {
    expect(extractOccurredTime('交易时间 2026-12-28 23:59:00', '2026-12-28', NOW, TZ)).toBeNull()
    expect(extractOccurredTime('2026-12-27 10:00:00', '2026-12-28', NOW, TZ)).toBeNull()
  })
})
