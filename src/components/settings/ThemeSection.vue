<script setup lang="ts">
/** 设置页：界面风格（经典小票 / 柔和纸感 / 现代卡片）、配色方案与节日限定自动换肤。 */
import { Check, Sparkles } from '@lucide/vue'
import { computed } from 'vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { useTheme, type UiStyleMeta } from '@/lib/themes'

const {
  uiStyles,
  uiStyleId,
  setUiStyle,
  themes,
  themeId,
  autoSeasonal,
  setTheme,
  setAutoSeasonal,
  isThemeInSeason,
  activeSeasonalTheme,
} = useTheme()

const inSeasonTheme = computed(() => activeSeasonalTheme())
const classicThemes = computed(() => themes.filter((t) => t.group !== 'modern'))
const modernThemes = computed(() => themes.filter((t) => t.group === 'modern'))

function pickStyle(style: UiStyleMeta): void {
  const prev = uiStyleId.value
  setUiStyle(style.id)
  // 从经典风格首次切到现代卡片且仍使用默认纯黑配色时，顺手搭配推荐的蜜蜂琥珀色
  if (style.suggestedTheme && prev === 'receipt' && themeId.value === 'receipt') {
    setTheme(style.suggestedTheme)
  }
}
</script>

<template>
  <div>
    <div class="flex items-baseline justify-between gap-3">
      <h2 class="font-mono text-[0.9375rem] font-medium text-ink">外观与风格</h2>
      <span v-if="inSeasonTheme" class="flex items-center gap-1 text-[0.75rem] text-stamp">
        <Sparkles :size="12" aria-hidden="true" />
        {{ inSeasonTheme.name }}进行中
      </span>
    </div>

    <div class="pt-3">
      <ReceiptRule variant="solid" />
    </div>

    <!-- 界面风格选择（布局、圆角、字体、导航形态） -->
    <div class="mt-3.5">
      <p class="text-[0.75rem] font-medium text-ink-soft">界面风格</p>
      <div class="mt-2 grid grid-cols-3 gap-2">
        <button
          v-for="style in uiStyles"
          :key="style.id"
          type="button"
          class="relative flex flex-col gap-2 rounded-[var(--radius-control)] border p-2 text-left transition-colors"
          :class="uiStyleId === style.id ? 'border-ink bg-paper-sunk' : 'border-rule bg-paper active:bg-paper-sunk'"
          :aria-pressed="uiStyleId === style.id"
          @click="pickStyle(style)"
        >
          <!-- 迷你结构线框预览 -->
          <div
            class="flex h-11 w-full flex-col justify-between overflow-hidden border border-rule/80 bg-counter/70 p-1.5"
            :class="style.id === 'card' ? 'rounded-[8px]' : style.id === 'soft' ? 'rounded-[6px]' : 'rounded-none'"
            aria-hidden="true"
          >
            <div
              class="flex h-5 w-full flex-col justify-center gap-1 bg-paper px-1.5"
              :class="style.id === 'card' ? 'rounded-[5px] shadow-xs' : style.id === 'soft' ? 'rounded-[3px]' : 'rounded-none border border-dashed border-perf/70'"
            >
              <span class="h-[2.5px] w-3/4 rounded-full bg-ink/75" />
              <span
                class="h-[2px] w-1/2 rounded-full"
                :class="style.id === 'card' ? 'bg-stamp' : 'bg-ink-faint/60'"
              />
            </div>
            <div
              class="mx-auto flex h-2.5 items-center justify-center gap-1"
              :class="
                style.id === 'card'
                  ? 'w-11 rounded-full bg-paper px-1 shadow-xs'
                  : 'w-full bg-ink/90'
              "
            >
              <span
                class="h-1 w-1 rounded-full"
                :class="style.id === 'card' ? 'bg-stamp' : 'bg-paper'"
              />
              <span class="h-1 w-1 rounded-full" :class="style.id === 'card' ? 'bg-ink-faint/50' : 'bg-paper/45'" />
              <span class="h-1 w-1 rounded-full" :class="style.id === 'card' ? 'bg-ink-faint/50' : 'bg-paper/45'" />
            </div>
          </div>

          <div class="min-w-0">
            <div class="flex items-center justify-between gap-1">
              <p class="truncate text-[0.75rem] leading-tight font-medium text-ink">{{ style.name }}</p>
              <span
                v-if="uiStyleId === style.id"
                class="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-ink text-paper"
                aria-hidden="true"
              >
                <Check :size="9" :stroke-width="3" />
              </span>
              <span
                v-else-if="style.badge"
                class="shrink-0 rounded-full bg-stamp-soft px-1 py-0.5 text-[0.5625rem] leading-none font-medium text-ink"
              >
                {{ style.badge }}
              </span>
            </div>
            <p class="mt-0.5 line-clamp-2 text-[0.625rem] leading-tight text-ink-faint">
              {{ style.description }}
            </p>
          </div>
        </button>
      </div>
    </div>

    <!-- 现代精选配色（BeeCount 灵感） -->
    <div class="mt-4">
      <p class="text-[0.75rem] font-medium text-ink-soft">现代精选配色</p>
      <div class="mt-2 grid grid-cols-2 gap-2.5">
        <button
          v-for="theme in modernThemes"
          :key="theme.id"
          type="button"
          class="relative flex items-center gap-2.5 rounded-[var(--radius-control)] border p-2 text-left transition-colors"
          :class="themeId === theme.id ? 'border-ink bg-paper-sunk' : 'border-rule bg-paper active:bg-paper-sunk'"
          :aria-pressed="themeId === theme.id"
          @click="setTheme(theme.id)"
        >
          <span
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-black/10"
            :style="{ backgroundColor: theme.preview.stamp }"
            aria-hidden="true"
          >
            <Check
              v-if="themeId === theme.id"
              :size="12"
              :stroke-width="3"
              :style="{ color: theme.id === 'honey' ? '#1f2329' : '#ffffff' }"
            />
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[0.8125rem] leading-tight font-medium text-ink">{{ theme.name }}</p>
            <p class="mt-0.5 truncate text-[0.6875rem] leading-tight text-ink-faint">{{ theme.description }}</p>
          </div>
        </button>
      </div>
    </div>

    <!-- 经典纸感配色 -->
    <div class="mt-4">
      <p class="text-[0.75rem] font-medium text-ink-soft">经典纸感配色</p>
      <div class="mt-2 grid grid-cols-2 gap-2.5">
        <button
          v-for="theme in classicThemes"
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
