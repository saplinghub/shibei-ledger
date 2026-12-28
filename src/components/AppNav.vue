<script setup lang="ts">
/** 响应式导航：手机端底部栏，桌面端（>=1024px）左侧固定侧栏。 */
import { ChartColumn, Plus, Rows3, ScrollText, Settings2 } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import { openTxnSheet, useTxnSheet } from '@/composables/useTxnSheet'

const { open } = useTxnSheet()
const appVersion = __APP_VERSION__

const left = [
  { name: 'overview', label: '概览', icon: ScrollText },
  { name: 'ledger', label: '流水', icon: Rows3 },
] as const

const right = [
  { name: 'stats', label: '统计', icon: ChartColumn },
  { name: 'settings', label: '设置', icon: Settings2 },
] as const

const allItems = [...left, ...right]

/** 当前页使用 aria-current 属性样式，避免同属性工具类受输出顺序影响。 */
const itemClass = [
  'nav-action',
  'flex h-14 flex-col items-center justify-center gap-1.5',
  'text-paper/55 transition-colors active:text-paper',
  'aria-[current=page]:text-paper',
  '[&[aria-current=page]_svg]:stroke-[2.4]',
  '[&[aria-current=page]_span]:font-medium',
].join(' ')

const sideItemClass = [
  'flex items-center gap-3 rounded-[var(--radius-control)] px-3.5 py-2.5 text-[0.875rem]',
  'ui-side-item',
  'text-paper/65 transition-colors hover:bg-paper/10 hover:text-paper',
  'aria-[current=page]:bg-paper/15 aria-[current=page]:font-medium aria-[current=page]:text-paper',
].join(' ')
</script>

<template>
  <!-- 手机端底部导航 -->
  <nav
    class="app-nav fixed inset-x-0 bottom-0 z-40 bg-ink lg:hidden"
    aria-label="主导航"
  >
    <!-- 导航和手势区共用黑色背景，按钮随安全区下沉。 -->
    <div class="app-nav-inner bg-ink pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <ul class="mx-auto grid max-w-[25rem] grid-cols-5">
        <li v-for="item in left" :key="item.name">
          <RouterLink :to="{ name: item.name }" :class="itemClass">
            <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
            <span class="text-[0.75rem] leading-none">{{ item.label }}</span>
          </RouterLink>
        </li>

        <li>
          <button
            type="button"
            class="nav-action flex h-14 w-full flex-col items-center justify-center gap-1 text-paper transition-colors active:text-paper/70"
            aria-haspopup="dialog"
            @click="openTxnSheet"
          >
            <span
              class="ui-nav-compose flex size-[30px] items-center justify-center rounded-full border-[1.5px] border-paper"
              :class="{ 'nav-compose-open': open }"
            >
              <Plus :size="17" :stroke-width="2.25" aria-hidden="true" />
            </span>
            <span class="text-[0.75rem] leading-none">记一笔</span>
          </button>
        </li>

        <li v-for="item in right" :key="item.name">
          <RouterLink :to="{ name: item.name }" :class="itemClass">
            <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
            <span class="text-[0.75rem] leading-none">{{ item.label }}</span>
          </RouterLink>
        </li>
      </ul>
    </div>
  </nav>

  <!-- 桌面端左侧导航栏 -->
  <aside
    class="app-sidebar fixed inset-y-0 left-0 z-40 hidden w-[220px] flex-col bg-ink px-4 py-6 text-paper lg:flex"
    aria-label="桌面侧边导航"
  >
    <div class="px-2 pb-6">
      <p class="ui-side-title font-mono text-[1.125rem] font-medium tracking-[0.18em] text-paper">拾贝记账</p>
      <p class="ui-side-meta mt-1.5 font-mono text-[0.6875rem] tracking-[0.08em] text-paper/45">
        DESKTOP · v{{ appVersion }}
      </p>
    </div>

    <button
      type="button"
      class="ui-side-compose mb-6 flex w-full items-center justify-center gap-2 rounded-[var(--radius-control)] border border-paper/35 bg-paper/10 px-3 py-2.5 text-[0.875rem] font-medium text-paper transition-colors hover:bg-paper hover:text-ink"
      aria-haspopup="dialog"
      @click="openTxnSheet"
    >
      <Plus :size="16" :stroke-width="2.25" aria-hidden="true" />
      <span>记一笔</span>
      <kbd class="ml-auto rounded border border-current/25 px-1.5 py-0.5 font-mono text-[0.625rem] opacity-70">N</kbd>
    </button>

    <ul class="space-y-1.5">
      <li v-for="item in allItems" :key="item.name">
        <RouterLink :to="{ name: item.name }" :class="sideItemClass">
          <component :is="item.icon" :size="17" :stroke-width="1.85" aria-hidden="true" />
          <span>{{ item.label }}</span>
        </RouterLink>
      </li>
    </ul>

    <div class="ui-side-foot mt-auto border-t border-paper/15 px-2 pt-4">
      <p class="font-mono text-[0.6875rem] leading-relaxed text-paper/40">
        按 <span class="text-paper/70">N</span> 快速记账
      </p>
    </div>
  </aside>
</template>
