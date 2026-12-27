<script setup lang="ts">
/** 设置页：外观主题切换与节日限定自动换肤开关。 */
import { Check, Sparkles } from '@lucide/vue'
import { computed } from 'vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { useTheme } from '@/lib/themes'

const { themes, themeId, autoSeasonal, setTheme, setAutoSeasonal, isThemeInSeason, activeSeasonalTheme } = useTheme()

const inSeasonTheme = computed(() => activeSeasonalTheme())
</script>

<template>
  <div>
    <div class="flex items-baseline justify-between gap-3">
      <h2 class="font-mono text-[0.9375rem] font-medium text-ink">外观主题</h2>
      <span v-if="inSeasonTheme" class="flex items-center gap-1 text-[0.75rem] text-stamp">
        <Sparkles :size="12" aria-hidden="true" />
        {{ inSeasonTheme.name }}进行中
      </span>
    </div>

    <div class="pt-3">
      <ReceiptRule variant="solid" />
    </div>

    <div class="mt-3.5 grid grid-cols-2 gap-2.5">
      <button
        v-for="theme in themes"
        :key="theme.id"
        type="button"
        class="relative flex flex-col gap-2 rounded-[var(--radius-control)] border p-2.5 text-left transition-colors"
        :class="themeId === theme.id ? 'border-ink bg-paper-sunk' : 'border-rule bg-paper active:bg-paper-sunk'"
        :aria-pressed="themeId === theme.id"
        @click="setTheme(theme.id)"
      >
        <div class="flex items-center justify-between gap-2">
          <!-- 迷你小票色卡 -->
          <div
            class="flex h-6 w-11 items-center justify-center rounded-[3px] border border-black/15"
            :style="{ backgroundColor: theme.preview.counter }"
            aria-hidden="true"
          >
            <div
              class="flex h-4 w-7 items-center justify-between border border-black/10 px-1"
              :style="{ backgroundColor: theme.preview.paper }"
            >
              <span class="h-[2px] w-2.5 rounded-full" :style="{ backgroundColor: theme.preview.ink }" />
              <span class="h-1.5 w-1.5 rounded-full" :style="{ backgroundColor: theme.preview.stamp }" />
            </div>
          </div>

          <span
            v-if="themeId === theme.id"
            class="flex h-4 w-4 items-center justify-center rounded-full bg-ink text-paper"
            aria-hidden="true"
          >
            <Check :size="10" :stroke-width="3" />
          </span>
          <span
            v-else-if="theme.seasonal"
            class="rounded-full border border-rule px-1.5 py-0.5 text-[0.625rem] leading-none"
            :class="isThemeInSeason(theme) ? 'border-stamp text-stamp' : 'text-ink-faint'"
          >
            {{ theme.seasonal.label }}
          </span>
        </div>

        <div>
          <p class="text-[0.8125rem] leading-tight font-medium text-ink">{{ theme.name }}</p>
          <p class="mt-0.5 text-[0.6875rem] leading-tight text-ink-faint">{{ theme.description }}</p>
        </div>
      </button>
    </div>

    <div class="mt-3.5 flex items-center justify-between gap-3 border-t border-rule-soft pt-3">
      <div class="min-w-0">
        <p class="text-[0.8125rem] text-ink">节日期间自动换肤</p>
        <p class="mt-0.5 text-[0.6875rem] text-ink-faint">仅在节日日期区间临时切换，平时保持所选主题</p>
      </div>
      <button
        type="button"
        role="switch"
        :aria-checked="autoSeasonal"
        class="relative h-6 w-10 shrink-0 rounded-full border transition-colors"
        :class="autoSeasonal ? 'border-ink bg-ink' : 'border-rule bg-paper-sunk'"
        @click="setAutoSeasonal(!autoSeasonal)"
      >
        <span
          class="block h-4 w-4 rounded-full transition-transform"
          :class="autoSeasonal ? 'translate-x-4.5 bg-paper' : 'translate-x-0.5 bg-ink-faint'"
        />
      </button>
    </div>
  </div>
</template>
