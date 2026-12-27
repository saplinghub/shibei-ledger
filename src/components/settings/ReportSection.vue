<script setup lang="ts">
/** 设置页：定时统计与 Bark 主动推送（支持每日/每周/每月/每季度、AI 分析点评、同刻自动合并及历史复盘）。 */
import { Bell, ChevronDown, Play, Send, Trash2 } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { formatYuanWithSymbol } from '@/lib/money'

type ReportKind = 'daily' | 'weekly' | 'monthly' | 'quarterly'

interface BarkPublicConfig {
  configured: boolean
  enabled: boolean
  serverUrl: string
  deviceKeyPreview: string | null
  group: string
  sound: string
  icon: string
}

interface ReportScheduleRule {
  enabled: boolean
  hour: number
  minute: number
  dayOfWeek?: number
  dayOfMonth?: number
  quarterMode?: 'start' | 'end'
  useAi: boolean
}

interface ReportSchedulesConfig {
  daily: ReportScheduleRule
  weekly: ReportScheduleRule
  monthly: ReportScheduleRule
  quarterly: ReportScheduleRule
}

interface ReportLogDto {
  id: string
  periodKey: string
  kind: ReportKind
  rangeFrom: string
  rangeTo: string
  expenseCents: number
  incomeCents: number
  txnCount: number
  topCategories: Array<{ name: string; amountCents: number }>
  aiAnalysis: string | null
  barkSent: boolean
  barkError: string | null
  batchKey: string | null
  createdAt: string
}

const KIND_LABELS: Record<ReportKind, string> = {
  daily: '每日统计',
  weekly: '每周统计',
  monthly: '每月统计',
  quarterly: '每季度统计',
}

const WEEKDAYS = [
  { value: 1, label: '周一' },
  { value: 2, label: '周二' },
  { value: 3, label: '周三' },
  { value: 4, label: '周四' },
  { value: 5, label: '周五' },
  { value: 6, label: '周六' },
  { value: 7, label: '周日' },
]

const barkState = ref<BarkPublicConfig | null>(null)
const barkUrl = ref('')
const barkKey = ref('')
const barkGroup = ref('拾贝记账')
const barkIcon = ref('')
const barkEnabled = ref(true)

const schedules = ref<ReportSchedulesConfig>({
  daily: { enabled: false, hour: 22, minute: 0, useAi: true },
  weekly: { enabled: false, hour: 9, minute: 0, dayOfWeek: 1, useAi: true },
  monthly: { enabled: false, hour: 9, minute: 0, dayOfMonth: 1, useAi: true },
  quarterly: { enabled: false, hour: 9, minute: 0, quarterMode: 'start', useAi: true },
})

const logs = ref<ReportLogDto[]>([])
const logsOpen = ref(false)
const savingBark = ref(false)
const testingBark = ref(false)
const clearingBark = ref(false)
const savingSchedules = ref(false)
const runningKind = ref<ReportKind | 'all' | null>(null)
const barkFeedback = ref<{ ok: boolean; text: string } | null>(null)
const runFeedback = ref<{ ok: boolean; text: string } | null>(null)

function nowTimeLabel(): string {
  const dt = new Date()
  return `${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`
}

const enabledCount = computed(() =>
  (['daily', 'weekly', 'monthly', 'quarterly'] as ReportKind[]).filter(
    (k) => schedules.value[k].enabled,
  ).length,
)

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function getTimeStr(rule: ReportScheduleRule): string {
  return `${pad(rule.hour)}:${pad(rule.minute)}`
}

function setTimeStr(rule: ReportScheduleRule, value: string): void {
  const [h, m] = value.split(':')
  const hour = Number(h)
  const minute = Number(m)
  if (Number.isFinite(hour) && hour >= 0 && hour <= 23) rule.hour = hour
  if (Number.isFinite(minute) && minute >= 0 && minute <= 59) rule.minute = minute
}

async function loadAll(): Promise<void> {
  try {
    const res = await api.get<{ bark: BarkPublicConfig; schedules: ReportSchedulesConfig }>(
      '/api/report-settings',
    )
    barkState.value = res.bark
    barkUrl.value = res.bark.serverUrl || ''
    barkGroup.value = res.bark.group || '拾贝记账'
    barkIcon.value = res.bark.icon || ''
    barkEnabled.value = res.bark.configured ? res.bark.enabled : true
    schedules.value = res.schedules
  } catch {
    // 忽略初次加载失败，允许用户重试
  }
  await loadLogs()
}

async function loadLogs(): Promise<void> {
  try {
    const res = await api.get<{ logs: ReportLogDto[] }>('/api/report-logs?limit=15')
    logs.value = res.logs
  } catch {
    logs.value = []
  }
}

async function saveBark(): Promise<void> {
  if (!barkUrl.value.trim()) {
    toast.error('请填写 Bark 推送地址（可直接粘贴完整链接）')
    return
  }
  savingBark.value = true
  try {
    const res = await api.post<{ bark: BarkPublicConfig; schedules: ReportSchedulesConfig }>(
      '/api/report-settings',
      {
        bark: {
          serverUrl: barkUrl.value.trim(),
          deviceKey: barkKey.value.trim() || undefined,
          group: barkGroup.value.trim() || '拾贝记账',
          icon: barkIcon.value.trim(),
          enabled: barkEnabled.value,
        },
      },
    )
    barkState.value = res.bark
    barkUrl.value = res.bark.serverUrl
    barkKey.value = ''
    toast.success('Bark 推送配置已保存')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '保存 Bark 配置失败')
  } finally {
    savingBark.value = false
  }
}

async function testBark(): Promise<void> {
  testingBark.value = true
  barkFeedback.value = null
  try {
    await api.post('/api/report-settings/test', {})
    const msg = `✓ ${nowTimeLabel()} 测试通知发送成功，请查看手机 Bark`
    barkFeedback.value = { ok: true, text: msg }
    toast.success('测试通知已发送，请查看手机 Bark')
  } catch (err) {
    const detail = err instanceof Error ? err.message : '发送测试通知失败'
    barkFeedback.value = { ok: false, text: `✗ ${nowTimeLabel()} 发送失败：${detail}` }
    toast.error(detail)
  } finally {
    testingBark.value = false
  }
}

async function clearBark(): Promise<void> {
  clearingBark.value = true
  try {
    const res = await api.delete<{ bark: BarkPublicConfig }>('/api/report-settings')
    barkState.value = res.bark
    barkUrl.value = ''
    barkKey.value = ''
    toast.success('已清除 Bark 配置')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '清除失败')
  } finally {
    clearingBark.value = false
  }
}

async function saveSchedules(): Promise<void> {
  savingSchedules.value = true
  try {
    const res = await api.post<{ schedules: ReportSchedulesConfig }>('/api/report-settings', {
      schedules: schedules.value,
    })
    schedules.value = res.schedules
    toast.success('定时统计规则已保存')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '保存规则失败')
  } finally {
    savingSchedules.value = false
  }
}

async function runNow(kinds: ReportKind[], label: string): Promise<void> {
  runningKind.value = kinds.length > 1 ? 'all' : kinds[0]!
  runFeedback.value = null
  try {
    const res = await api.post<{
      logs: ReportLogDto[]
      merged: boolean
      barkSent: boolean
      barkError: string | null
    }>('/api/report-settings/run', { kinds, sendBark: true })
    await loadLogs()
    logsOpen.value = true
    if (res.barkSent) {
      const msg = `✓ ${nowTimeLabel()} ${label}已生成并推送 Bark${res.merged ? '（已合并）' : ''}`
      runFeedback.value = { ok: true, text: msg }
      toast.success(msg)
    } else if (res.barkError) {
      const msg = `△ ${nowTimeLabel()} ${label}已生成留档，但推送失败：${res.barkError}`
      runFeedback.value = { ok: false, text: msg }
      toast.error(msg)
    } else {
      const msg = `✓ ${nowTimeLabel()} ${label}已生成留档`
      runFeedback.value = { ok: true, text: msg }
      toast.success(msg)
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : '执行失败'
    runFeedback.value = { ok: false, text: `✗ ${nowTimeLabel()} ${label}执行失败：${detail}` }
    toast.error(detail)
  } finally {
    runningKind.value = null
  }
}

function formatCreatedAt(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return `${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`
}

onMounted(() => void loadAll())
</script>

<template>
  <div>
    <div class="flex items-baseline justify-between gap-3">
      <h2 class="font-mono text-[0.9375rem] font-medium text-ink">定时统计 &amp; Bark 推送</h2>
      <span class="text-[0.75rem]" :class="barkState?.configured ? 'text-ink' : 'text-ink-faint'">
        {{ barkState?.configured ? `已启用 ${enabledCount} 项规则` : '未配置 Bark' }}
      </span>
    </div>

    <div class="pt-3">
      <ReceiptRule variant="solid" />
    </div>

    <!-- 1. Bark 配置 -->
    <div class="mt-3 space-y-2.5">
      <div class="flex items-center gap-1.5 text-[0.75rem] font-medium text-ink-soft">
        <Bell :size="13" aria-hidden="true" />
        <span>Bark 推送通道</span>
      </div>

      <p v-if="barkState?.configured" class="text-[0.75rem] leading-relaxed text-ink-faint">
        当前密钥：<span class="font-mono text-ink-soft">{{ barkState.deviceKeyPreview }}</span>
        （留空 Device Key 可保留原密钥）
      </p>

      <input
        v-model="barkUrl"
        type="url"
        placeholder="Bark 地址或完整链接（如 https://bark.example.com/KEY）"
        class="w-full rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-3 py-2 text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
      <div class="grid grid-cols-2 gap-2">
        <input
          v-model="barkKey"
          type="password"
          placeholder="推送短 Key（选填）"
          class="min-w-0 rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-3 py-2 text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
        />
        <input
          v-model="barkGroup"
          type="text"
          placeholder="分组名（默认 拾贝记账）"
          class="min-w-0 rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-3 py-2 text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
        />
      </div>
      <input
        v-model="barkIcon"
        type="url"
        placeholder="推送图标 URL（选填，默认拾贝记账图标）"
        class="w-full rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-3 py-2 text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
      <p class="text-[0.6875rem] leading-relaxed text-ink-faint">
        提示：直接粘贴 Bark 示例链接即可自动提取短 Key（勿填 64 位长 APNs Token）。
      </p>

      <div class="flex flex-wrap items-center gap-2">
        <Button size="sm" :disabled="savingBark" @click="saveBark">
          {{ savingBark ? '保存中…' : '保存 Bark' }}
        </Button>
        <Button
          v-if="barkState?.configured"
          size="sm"
          variant="outline"
          :disabled="testingBark"
          @click="testBark"
        >
          <Send :size="13" aria-hidden="true" />
          {{ testingBark ? '发送中…' : '发测试通知' }}
        </Button>
        <Button
          v-if="barkState?.configured"
          size="sm"
          variant="ghost"
          class="text-ink-faint hover:text-ink"
          :disabled="clearingBark"
          aria-label="清除 Bark 配置"
          @click="clearBark"
        >
          <Trash2 :size="14" aria-hidden="true" />
        </Button>
      </div>
      <p
        v-if="barkFeedback"
        class="rounded-[var(--radius-control)] border px-2.5 py-1.5 text-[0.75rem] leading-relaxed"
        :class="barkFeedback.ok ? 'border-ink/30 bg-paper-sunk text-ink' : 'border-red-300 bg-red-50/70 text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300'"
      >
        {{ barkFeedback.text }}
      </p>
    </div>

    <div class="my-4">
      <ReceiptRule variant="perf" />
    </div>

    <!-- 2. 定时规则 -->
    <div class="space-y-2.5">
      <p class="text-[0.75rem] leading-relaxed text-ink-soft">
        同一分钟到期的多个统计任务会<strong>自动合并为一条 Bark 通知</strong>，避免消息轰炸；每周期仅执行一次，不会冲突。
      </p>

      <!-- 每日 -->
      <div class="rounded-[var(--radius-control)] border border-rule bg-paper-sunk/60 p-3">
        <div class="flex items-center justify-between gap-2">
          <label class="flex items-center gap-2 text-[0.8125rem] font-medium text-ink">
            <input v-model="schedules.daily.enabled" type="checkbox" class="accent-ink" />
            每日统计（当日花费）
          </label>
          <button
            type="button"
            class="flex items-center gap-1 text-[0.75rem] text-ink-soft hover:text-ink disabled:opacity-40"
            :disabled="runningKind !== null"
            @click="runNow(['daily'], '每日统计')"
          >
            <Play :size="11" aria-hidden="true" />
            {{ runningKind === 'daily' ? '生成中' : '试跑' }}
          </button>
        </div>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-[0.75rem]">
          <input
            type="time"
            :value="getTimeStr(schedules.daily)"
            class="num rounded-[var(--radius-control)] border border-rule bg-paper px-2 py-1 text-ink focus:border-ink focus:outline-none"
            @input="setTimeStr(schedules.daily, ($event.target as HTMLInputElement).value)"
          />
          <label class="flex items-center gap-1 text-ink-soft">
            <input v-model="schedules.daily.useAi" type="checkbox" class="accent-ink" />
            AI 点评
          </label>
        </div>
      </div>

      <!-- 每周 -->
      <div class="rounded-[var(--radius-control)] border border-rule bg-paper-sunk/60 p-3">
        <div class="flex items-center justify-between gap-2">
          <label class="flex items-center gap-2 text-[0.8125rem] font-medium text-ink">
            <input v-model="schedules.weekly.enabled" type="checkbox" class="accent-ink" />
            每周统计（上一周）
          </label>
          <button
            type="button"
            class="flex items-center gap-1 text-[0.75rem] text-ink-soft hover:text-ink disabled:opacity-40"
            :disabled="runningKind !== null"
            @click="runNow(['weekly'], '每周统计')"
          >
            <Play :size="11" aria-hidden="true" />
            {{ runningKind === 'weekly' ? '生成中' : '试跑' }}
          </button>
        </div>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-[0.75rem]">
          <select
            v-model.number="schedules.weekly.dayOfWeek"
            class="rounded-[var(--radius-control)] border border-rule bg-paper px-2 py-1 text-ink focus:border-ink focus:outline-none"
          >
            <option v-for="w in WEEKDAYS" :key="w.value" :value="w.value">{{ w.label }}</option>
          </select>
          <input
            type="time"
            :value="getTimeStr(schedules.weekly)"
            class="num rounded-[var(--radius-control)] border border-rule bg-paper px-2 py-1 text-ink focus:border-ink focus:outline-none"
            @input="setTimeStr(schedules.weekly, ($event.target as HTMLInputElement).value)"
          />
          <label class="flex items-center gap-1 text-ink-soft">
            <input v-model="schedules.weekly.useAi" type="checkbox" class="accent-ink" />
            AI 点评
          </label>
        </div>
      </div>

      <!-- 每月 -->
      <div class="rounded-[var(--radius-control)] border border-rule bg-paper-sunk/60 p-3">
        <div class="flex items-center justify-between gap-2">
          <label class="flex items-center gap-2 text-[0.8125rem] font-medium text-ink">
            <input v-model="schedules.monthly.enabled" type="checkbox" class="accent-ink" />
            每月统计（上个月）
          </label>
          <button
            type="button"
            class="flex items-center gap-1 text-[0.75rem] text-ink-soft hover:text-ink disabled:opacity-40"
            :disabled="runningKind !== null"
            @click="runNow(['monthly'], '每月统计')"
          >
            <Play :size="11" aria-hidden="true" />
            {{ runningKind === 'monthly' ? '生成中' : '试跑' }}
          </button>
        </div>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-[0.75rem]">
          <select
            v-model.number="schedules.monthly.dayOfMonth"
            class="num rounded-[var(--radius-control)] border border-rule bg-paper px-2 py-1 text-ink focus:border-ink focus:outline-none"
          >
            <option v-for="d in 28" :key="d" :value="d">每月 {{ d }} 号</option>
          </select>
          <input
            type="time"
            :value="getTimeStr(schedules.monthly)"
            class="num rounded-[var(--radius-control)] border border-rule bg-paper px-2 py-1 text-ink focus:border-ink focus:outline-none"
            @input="setTimeStr(schedules.monthly, ($event.target as HTMLInputElement).value)"
          />
          <label class="flex items-center gap-1 text-ink-soft">
            <input v-model="schedules.monthly.useAi" type="checkbox" class="accent-ink" />
            AI 点评
          </label>
        </div>
      </div>

      <!-- 每季度 -->
      <div class="rounded-[var(--radius-control)] border border-rule bg-paper-sunk/60 p-3">
        <div class="flex items-center justify-between gap-2">
          <label class="flex items-center gap-2 text-[0.8125rem] font-medium text-ink">
            <input v-model="schedules.quarterly.enabled" type="checkbox" class="accent-ink" />
            每季度统计
          </label>
          <button
            type="button"
            class="flex items-center gap-1 text-[0.75rem] text-ink-soft hover:text-ink disabled:opacity-40"
            :disabled="runningKind !== null"
            @click="runNow(['quarterly'], '每季度统计')"
          >
            <Play :size="11" aria-hidden="true" />
            {{ runningKind === 'quarterly' ? '生成中' : '试跑' }}
          </button>
        </div>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-[0.75rem]">
          <select
            v-model="schedules.quarterly.quarterMode"
            class="rounded-[var(--radius-control)] border border-rule bg-paper px-2 py-1 text-ink focus:border-ink focus:outline-none"
          >
            <option value="start">季度开始（1/4/7/10月1日）</option>
            <option value="end">季度结束（3/6/9/12月末日）</option>
          </select>
          <input
            type="time"
            :value="getTimeStr(schedules.quarterly)"
            class="num rounded-[var(--radius-control)] border border-rule bg-paper px-2 py-1 text-ink focus:border-ink focus:outline-none"
            @input="setTimeStr(schedules.quarterly, ($event.target as HTMLInputElement).value)"
          />
          <label class="flex items-center gap-1 text-ink-soft">
            <input v-model="schedules.quarterly.useAi" type="checkbox" class="accent-ink" />
            AI 点评
          </label>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2 pt-1">
        <Button size="sm" :disabled="savingSchedules" @click="saveSchedules">
          {{ savingSchedules ? '保存中…' : '保存定时规则' }}
        </Button>
        <Button
          size="sm"
          variant="outline"
          :disabled="runningKind !== null"
          @click="runNow(['daily', 'weekly'], '日+周合并统计')"
        >
          {{ runningKind === 'all' ? '执行中…' : '测试合并推送（日+周）' }}
        </Button>
      </div>
      <p
        v-if="runFeedback"
        class="rounded-[var(--radius-control)] border px-2.5 py-1.5 text-[0.75rem] leading-relaxed"
        :class="runFeedback.ok ? 'border-ink/30 bg-paper-sunk text-ink' : 'border-red-300 bg-red-50/70 text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300'"
      >
        {{ runFeedback.text }}
      </p>
    </div>

    <!-- 3. 历史记录复盘 -->
    <div class="mt-4 border-t border-rule-soft pt-3">
      <button
        type="button"
        class="flex w-full items-center justify-between text-[0.8125rem] font-medium text-ink-soft hover:text-ink"
        @click="logsOpen = !logsOpen; if (logsOpen) void loadLogs()"
      >
        <span>统计记录复盘（最近 {{ logs.length }} 条）</span>
        <ChevronDown
          :size="15"
          class="transition-transform"
          :class="logsOpen ? 'rotate-180' : ''"
          aria-hidden="true"
        />
      </button>

      <div v-if="logsOpen" class="mt-2.5 space-y-2">
        <p v-if="logs.length === 0" class="text-[0.75rem] text-ink-faint">
          暂无统计记录，点击任意规则的「试跑」即可生成。
        </p>
        <article
          v-for="item in logs"
          :key="item.id"
          class="rounded-[var(--radius-control)] border border-rule bg-paper-sunk/50 p-2.5 text-[0.75rem]"
        >
          <div class="flex items-baseline justify-between gap-2">
            <span class="font-medium text-ink">{{ KIND_LABELS[item.kind] }} · {{ item.periodKey }}</span>
            <span class="num text-ink-faint">{{ formatCreatedAt(item.createdAt) }}</span>
          </div>
          <p class="num mt-1 text-ink-soft">
            支出 -{{ formatYuanWithSymbol(item.expenseCents) }} · 收入 +{{ formatYuanWithSymbol(item.incomeCents) }} · {{ item.txnCount }} 笔
            <span class="ml-1" :class="item.barkSent ? 'text-ink' : 'text-ink-faint'">
              {{ item.barkSent ? '· 已推送' : '· 未推送' }}
            </span>
          </p>
          <p v-if="item.aiAnalysis" class="mt-1.5 leading-relaxed text-ink">
            AI：{{ item.aiAnalysis }}
          </p>
          <p v-if="item.barkError" class="mt-1 text-ink-faint">
            推送提示：{{ item.barkError }}
          </p>
        </article>
      </div>
    </div>
  </div>
</template>
