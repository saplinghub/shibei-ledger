<script setup lang="ts">
/** 设置页：配置百度智能云通用文字识别（标准版）API Key 与 Secret Key。 */
import { Trash2 } from '@lucide/vue'
import { onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'

interface OcrSettingsState {
  configured: boolean
  apiKeyPreview: string | null
  secretKeyPreview: string | null
  source: 'db' | 'env' | 'none'
}

const state = ref<OcrSettingsState | null>(null)
const apiKey = ref('')
const secretKey = ref('')
const saving = ref(false)
const clearing = ref(false)

async function load(): Promise<void> {
  try {
    state.value = await api.get<OcrSettingsState>('/api/ocr-settings')
  } catch {
    state.value = null
  }
}

async function save(): Promise<void> {
  if (!apiKey.value.trim() || !secretKey.value.trim()) {
    toast.error('请填写完整的 API Key 和 Secret Key')
    return
  }
  saving.value = true
  try {
    state.value = await api.post<OcrSettingsState>('/api/ocr-settings', {
      apiKey: apiKey.value.trim(),
      secretKey: secretKey.value.trim(),
    })
    apiKey.value = ''
    secretKey.value = ''
    toast.success('百度 OCR 配置已保存')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

async function clear(): Promise<void> {
  clearing.value = true
  try {
    await api.delete('/api/ocr-settings')
    await load()
    toast.success('已清除数据库中的百度 OCR 配置')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '清除失败')
  } finally {
    clearing.value = false
  }
}

onMounted(() => void load())
</script>

<template>
  <div>
    <div class="flex items-baseline justify-between gap-3">
      <h2 class="font-mono text-[0.9375rem] font-medium text-ink">百度 OCR 识图</h2>
      <span
        v-if="state"
        class="text-[0.75rem]"
        :class="state.configured ? 'text-ink' : 'text-ink-faint'"
      >
        {{ state.configured ? (state.source === 'env' ? '已由环境变量配置' : '已配置') : '未配置' }}
      </span>
    </div>

    <div class="pt-3">
      <ReceiptRule variant="solid" />
    </div>

    <div v-if="state?.configured" class="mt-3 flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-3 py-2 text-[0.75rem]">
      <div class="min-w-0 space-y-0.5 font-mono text-ink-soft">
        <p class="truncate">AK: {{ state.apiKeyPreview }}</p>
        <p class="truncate">SK: {{ state.secretKeyPreview }}</p>
      </div>
      <button
        v-if="state.source === 'db'"
        type="button"
        class="flex shrink-0 items-center gap-1 text-[0.75rem] text-ink-faint hover:text-ink"
        :disabled="clearing"
        @click="clear"
      >
        <Trash2 :size="13" aria-hidden="true" />
        清除
      </button>
    </div>

    <form class="mt-3 space-y-2.5" @submit.prevent="save">
      <input
        v-model="apiKey"
        type="text"
        autocomplete="off"
        placeholder="输入百度 OCR API Key"
        class="w-full rounded-[var(--radius-control)] border border-rule bg-paper px-3 py-2 font-mono text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
      <input
        v-model="secretKey"
        type="password"
        autocomplete="off"
        placeholder="输入百度 OCR Secret Key"
        class="w-full rounded-[var(--radius-control)] border border-rule bg-paper px-3 py-2 font-mono text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
      <Button type="submit" variant="outline" size="sm" class="w-full" :disabled="saving">
        {{ saving ? '正在保存…' : state?.configured ? '更新密钥' : '保存配置' }}
      </Button>
    </form>

    <p class="mt-2.5 text-[0.6875rem] leading-relaxed text-ink-faint">
      在百度智能云「文字识别」创建应用并领取免费额度包，将 API Key 与 Secret Key 填入上方即可配合「识图记账」使用（结果直接交给已启用的 AI 渠道解析）。
    </p>
  </div>
</template>
