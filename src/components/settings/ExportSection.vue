<script setup lang="ts">
/** 导出全部数据或按年份导出，入口注明金额单位。 */
import { computed, ref } from 'vue'

const currentYear = new Date().getFullYear()
const years = [currentYear, currentYear - 1, currentYear - 2]
const selectedYear = ref(currentYear)

const yearRangeQuery = computed(() => `from=${selectedYear.value}-01-01&to=${selectedYear.value}-12-31`)
</script>

<template>
  <div>
    <div class="px-5 pt-4">
      <h2 class="font-mono text-[0.9375rem] font-medium text-ink">导出</h2>
    </div>

    <div class="px-5 pt-3">
      <div class="h-px bg-rule-soft" role="separator" aria-hidden="true" />
    </div>

    <div class="space-y-3 px-5 pt-4">
      <a
        href="/api/export?format=json"
        download
        class="block border-2 border-ink px-4 py-3 text-center text-[0.9375rem] font-medium text-ink transition-colors active:bg-paper-sunk"
      >
        导出全部数据（JSON）
      </a>

      <a
        href="/api/export?format=csv"
        download
        class="block border border-rule px-4 py-3 text-center text-[0.9375rem] text-ink transition-colors active:bg-paper-sunk"
      >
        导出全部流水（CSV）
      </a>

      <div class="border-t border-rule-soft pt-3">
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-[0.75rem] text-ink-soft">按年份导出</span>
          <select
            v-model="selectedYear"
            class="rounded-[var(--radius-control)] border border-rule bg-paper px-2 py-1 font-mono text-[0.75rem] text-ink"
            aria-label="选择导出年份"
          >
            <option v-for="y in years" :key="y" :value="y">{{ y }} 年</option>
          </select>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <a
            :href="`/api/export?format=csv&${yearRangeQuery}`"
            download
            class="block rounded-[var(--radius-control)] border border-rule px-3 py-2 text-center text-[0.8125rem] text-ink transition-colors hover:border-ink active:bg-paper-sunk"
          >
            {{ selectedYear }} CSV
          </a>
          <a
            :href="`/api/export?format=json&${yearRangeQuery}`"
            download
            class="block rounded-[var(--radius-control)] border border-rule px-3 py-2 text-center text-[0.8125rem] text-ink transition-colors hover:border-ink active:bg-paper-sunk"
          >
            {{ selectedYear }} JSON
          </a>
        </div>
      </div>
    </div>

    <div class="px-5 pt-4">
      <div class="perf" role="separator" aria-hidden="true" />
    </div>
  </div>
</template>
