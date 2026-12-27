<script setup lang="ts">
/** 设置页：配置腾讯云 COS 私有存储桶用于自动归档账单截图。 */
import { Trash2 } from '@lucide/vue'
import { onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'

interface CosSettingsState {
  configured: boolean
  secretIdPreview: string | null
  secretKeyPreview: string | null
  bucket: string | null
  region: string | null
  source: 'db' | 'env' | 'none'
}

const state = ref<CosSettingsState | null>(null)
const secretId = ref('')
const secretKey = ref('')
const bucket = ref('')
const region = ref('')
const saving = ref(false)
const clearing = ref(false)

async function load(): Promise<void> {
  try {
    state.value = await api.get<CosSettingsState>('/api/cos-settings')
    if (state.value.bucket && !bucket.value) bucket.value = state.value.bucket
    if (state.value.region && !region.value) region.value = state.value.region
  } catch {
    state.value = null
  }
}

async function save(): Promise<void> {
  if (!secretId.value.trim() || !secretKey.value.trim() || !bucket.value.trim() || !region.value.trim()) {
    toast.error('请填写完整的 SecretId、SecretKey、Bucket 和 Region')
    return
  }
  saving.value = true
  try {
    state.value = await api.post<CosSettingsState>('/api/cos-settings', {
      secretId: secretId.value.trim(),
      secretKey: secretKey.value.trim(),
      bucket: bucket.value.trim(),
      region: region.value.trim(),
    })
    secretId.value = ''
    secretKey.value = ''
    toast.success('腾讯云 COS 配置已保存')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

async function clear(): Promise<void> {
  clearing.value = true
  try {
    await api.delete('/api/cos-settings')
    bucket.value = ''
    region.value = ''
    await load()
    toast.success('已清除数据库中的 COS 配置')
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
      <h2 class="font-mono text-[0.9375rem] font-medium text-ink">账单图片存储（COS）</h2>
      <span
        v-if="state"
        class="text-[0.75rem]"
        :class="state.configured ? 'text-ink' : 'text-ink-faint'"
      >
        {{ state.configured ? (state.source === 'env' ? '已由环境变量配置' : '已启用') : '未配置' }}
      </span>
    </div>

    <div class="pt-3">
      <ReceiptRule variant="solid" />
    </div>

    <div v-if="state?.configured" class="mt-3 flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-3 py-2 text-[0.75rem]">
      <div class="min-w-0 space-y-0.5 font-mono text-ink-soft">
        <p class="truncate">Bucket: {{ state.bucket }} ({{ state.region }})</p>
        <p class="truncate">ID: {{ state.secretIdPreview }} · KEY: {{ state.secretKeyPreview }}</p>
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
        v-model="secretId"
        type="text"
        autocomplete="off"
        placeholder="SecretId"
        class="w-full rounded-[var(--radius-control)] border border-rule bg-paper px-3 py-2 font-mono text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
      <input
        v-model="secretKey"
        type="password"
        autocomplete="off"
        placeholder="SecretKey"
        class="w-full rounded-[var(--radius-control)] border border-rule bg-paper px-3 py-2 font-mono text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
      />
      <div class="grid grid-cols-2 gap-2">
        <input
          v-model="bucket"
          type="text"
          autocomplete="off"
          placeholder="Bucket 名称"
          class="w-full rounded-[var(--radius-control)] border border-rule bg-paper px-3 py-2 font-mono text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
        />
        <input
          v-model="region"
          type="text"
          autocomplete="off"
          placeholder="Region（如 ap-shanghai）"
          class="w-full rounded-[var(--radius-control)] border border-rule bg-paper px-3 py-2 font-mono text-[0.8125rem] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
        />
      </div>
      <Button type="submit" variant="outline" size="sm" class="w-full" :disabled="saving">
        {{ saving ? '正在保存…' : state?.configured ? '更新配置' : '保存配置' }}
      </Button>
    </form>

    <p class="mt-2.5 text-[0.6875rem] leading-relaxed text-ink-faint">
      务必使用<strong>私有读写</strong>存储桶。识图记账时原图将自动归档，查看时经服务端鉴权代理读取，避免隐私外泄。
    </p>
  </div>
</template>
