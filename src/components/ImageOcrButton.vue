<script setup lang="ts">
/** 快捷打开全局识图记账弹窗的图标按钮。 */
import { ScanLine } from '@lucide/vue'
import { openImageOcr } from '@/composables/useImageOcr'
</script>

<template>
  <button
    type="button"
    class="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-rule bg-paper text-ink-soft transition-colors hover:border-ink hover:text-ink active:bg-paper-sunk"
    aria-label="识图记账"
    title="识图记账（百度 OCR）"
    @click="openImageOcr"
  >
    <ScanLine :size="15" :stroke-width="2" aria-hidden="true" />
  </button>
</template>
