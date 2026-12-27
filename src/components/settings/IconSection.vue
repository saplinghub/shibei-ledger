<script setup lang="ts">
/** 设置页：自定义桌面（PWA 主屏幕）图标。 */
import { Check, Upload } from '@lucide/vue'
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { useAppIcon } from '@/lib/app-icon'

const { presets, selectedIconId, customDataUrl, selectIconPreset, setCustomIcon } = useAppIcon()
const fileInput = ref<HTMLInputElement | null>(null)

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    await setCustomIcon(file)
    toast.success('图标已更新，请在 Safari 重新「添加到主屏幕」生效')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '设置图标失败')
  } finally {
    input.value = ''
  }
}
</script>

<template>
  <div>
    <h2 class="font-mono text-[0.9375rem] font-medium text-ink">桌面图标</h2>

    <div class="pt-3">
      <ReceiptRule variant="solid" />
    </div>

    <div class="mt-3.5 grid grid-cols-5 gap-2">
      <button
        v-for="preset in presets"
        :key="preset.id"
        type="button"
        class="flex flex-col items-center gap-1.5"
        :aria-pressed="selectedIconId === preset.id"
        @click="selectIconPreset(preset.id)"
      >
        <span
          class="relative flex h-11 w-11 items-center justify-center rounded-[10px] border transition-transform active:scale-95"
          :class="selectedIconId === preset.id ? 'border-ink ring-2 ring-ink/30' : 'border-rule'"
          :style="{ backgroundColor: preset.bg }"
        >
          <svg viewBox="0 0 512 512" class="h-8 w-8" aria-hidden="true">
            <g fill="none" :stroke="preset.fg" stroke-width="32" stroke-linecap="butt" stroke-linejoin="miter">
              <path d="M186 312V172h140v140" />
              <path d="M220 224h72" />
              <path d="M220 274h72" />
              <path d="M256 312l-40 58" />
              <path d="M256 312l40 58" />
            </g>
          </svg>
          <span
            v-if="selectedIconId === preset.id"
            class="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-ink text-paper"
          >
            <Check :size="10" :stroke-width="3" />
          </span>
        </span>
        <span class="text-[0.625rem] leading-none text-ink-soft">{{ preset.name }}</span>
      </button>
    </div>

    <div class="mt-3.5 flex items-center gap-2.5 border-t border-rule-soft pt-3">
      <img
        v-if="customDataUrl"
        :src="customDataUrl"
        alt="自定义图标预览"
        class="h-10 w-10 shrink-0 rounded-[9px] border"
        :class="selectedIconId === 'custom' ? 'border-ink ring-2 ring-ink/30' : 'border-rule'"
        @click="selectIconPreset('custom')"
      />
      <button
        type="button"
        class="flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-rule bg-paper px-3 py-2 text-[0.8125rem] text-ink transition-colors hover:border-ink active:bg-paper-sunk"
        @click="fileInput?.click()"
      >
        <Upload :size="14" aria-hidden="true" />
        {{ customDataUrl ? '更换自定义图片' : '上传自定义图标' }}
      </button>
      <input
        ref="fileInput"
        type="file"
        accept="image/*"
        class="hidden"
        @change="onFileChange"
      />
    </div>

    <p class="mt-2.5 text-[0.6875rem] leading-relaxed text-ink-faint">
      iOS 会在「添加到主屏幕」时固化图标：选好后用 Safari 点分享 → 重新「添加到主屏幕」即可；旧图标不会自动变化。
    </p>
  </div>
</template>
