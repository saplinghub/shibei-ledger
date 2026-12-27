<script setup lang="ts">
/** 识图记账弹窗：支持选择图片或 Ctrl+V 粘贴账单截图，自动压缩后走百度 OCR + AI 解析入账。 */
import { ScanLine, Upload, X } from '@lucide/vue'
import { onUnmounted, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/api'
import { useLedgerStore } from '@/stores/ledger'

interface OcrImageResult {
  saved: boolean
  ocrText: string
  summary: string
}

const ledger = useLedgerStore()
const open = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const previewUrl = ref<string | null>(null)
const compressedBase64 = ref<string | null>(null)
const loading = ref(false)
const result = ref<OcrImageResult | null>(null)
const error = ref<string | null>(null)

function openDialog(): void {
  open.value = true
  result.value = null
  error.value = null
}

function closeDialog(): void {
  open.value = false
  previewUrl.value = null
  compressedBase64.value = null
  result.value = null
  error.value = null
}

function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('无法解析该图片'))
      img.onload = () => {
        const maxWidth = 1600
        const scale = img.width > maxWidth ? maxWidth / img.width : 1
        const w = Math.round(img.width * scale)
        const h = Math.round(img.height * scale)
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('浏览器不支持图片处理'))
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.85))
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

async function handleFile(file: File): Promise<void> {
  result.value = null
  error.value = null
  try {
    const dataUrl = await compressImage(file)
    previewUrl.value = dataUrl
    compressedBase64.value = dataUrl
  } catch (err) {
    error.value = err instanceof Error ? err.message : '图片处理失败'
  }
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void handleFile(file)
  input.value = ''
}

function onPaste(event: ClipboardEvent): void {
  if (!open.value) return
  const items = event.clipboardData?.items
  if (!items) return
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) {
        event.preventDefault()
        void handleFile(file)
        return
      }
    }
  }
}

async function submit(dryRun: boolean): Promise<void> {
  if (!compressedBase64.value) return
  loading.value = true
  error.value = null
  try {
    const res = await apiFetch<OcrImageResult>('/api/transactions/ocr-image', {
      method: 'POST',
      body: JSON.stringify({ imageBase64: compressedBase64.value, dryRun }),
      signal: AbortSignal.timeout(30_000),
    })
    result.value = res
    if (res.saved) {
      ledger.touch()
      toast.success(res.summary)
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '识图记账失败，请稍后重试。'
  } finally {
    loading.value = false
  }
}

watch(open, (val) => {
  if (val) window.addEventListener('paste', onPaste)
  else window.removeEventListener('paste', onPaste)
})
onUnmounted(() => window.removeEventListener('paste', onPaste))
</script>

<template>
  <button
    type="button"
    class="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-rule bg-paper text-ink-soft transition-colors hover:border-ink hover:text-ink active:bg-paper-sunk"
    aria-label="识图记账"
    title="识图记账（百度 OCR）"
    @click="openDialog"
  >
    <ScanLine :size="15" :stroke-width="2" aria-hidden="true" />
  </button>

  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="识图记账"
      @click.self="closeDialog"
    >
      <div class="max-h-[88dvh] w-full max-w-[26rem] overflow-y-auto">
        <ReceiptPaper>
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-mono text-[0.9375rem] font-medium text-ink">识图记账（百度 OCR）</h2>
            <button
              type="button"
              class="flex h-7 w-7 items-center justify-center text-ink-faint hover:text-ink"
              aria-label="关闭"
              @click="closeDialog"
            >
              <X :size="16" />
            </button>
          </div>
          <div class="pt-3">
            <ReceiptRule variant="solid" />
          </div>

          <div
            class="mt-3.5 flex flex-col items-center justify-center gap-2 rounded-[var(--radius-control)] border border-dashed border-rule bg-paper-sunk p-4 text-center"
            @click="fileInput?.click()"
          >
            <img
              v-if="previewUrl"
              :src="previewUrl"
              alt="待识别截图"
              class="max-h-52 rounded border border-rule object-contain"
            />
            <template v-else>
              <Upload :size="20" class="text-ink-faint" aria-hidden="true" />
              <p class="text-[0.8125rem] text-ink-soft">点击选择账单截图</p>
              <p class="text-[0.6875rem] text-ink-faint">电脑端可直接按 Ctrl+V 粘贴截图</p>
            </template>
          </div>
          <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="onFileChange" />

          <div v-if="previewUrl" class="mt-3 grid grid-cols-2 gap-2">
            <Button variant="outline" size="sm" :disabled="loading" @click="submit(true)">
              {{ loading ? '识别中…' : '预览识别' }}
            </Button>
            <Button size="sm" :disabled="loading || Boolean(result?.saved)" @click="submit(false)">
              {{ result?.saved ? '已入账' : loading ? '识别中…' : '识别并记账' }}
            </Button>
          </div>

          <p v-if="error" class="alert mt-3 text-[0.8125rem] leading-relaxed">{{ error }}</p>

          <div v-if="result" class="mt-3 space-y-2 border-t border-rule-soft pt-3">
            <p class="text-[0.875rem] font-medium text-ink">{{ result.summary }}</p>
            <details class="text-[0.75rem] text-ink-soft">
              <summary class="cursor-pointer">查看百度 OCR 识别文字</summary>
              <pre class="mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap rounded bg-paper-sunk p-2 font-mono text-[0.6875rem]">{{ result.ocrText }}</pre>
            </details>
          </div>
        </ReceiptPaper>
      </div>
    </div>
  </Teleport>
</template>
