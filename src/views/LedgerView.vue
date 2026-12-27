<script setup lang="ts">
/** 按日分组的月度流水。列表未加载完整时须注明统计范围。 */
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import DayReceipt from '@/components/DayReceipt.vue'
import { CalendarRange, ChevronDown, Search, X } from '@lucide/vue'
import MonthSwitcher from '@/components/MonthSwitcher.vue'
import ImageOcrButton from '@/components/ImageOcrButton.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import DisclosurePanel from '@/components/DisclosurePanel.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { openTxnSheetForEdit } from '@/composables/useTxnSheet'
import { useResource } from '@/composables/useResource'
import { monthPeriodLabel, monthShortName, toDateKey, toMonthKey } from '@/lib/date'
import { formatYuanWithSymbol } from '@/lib/money'
import { computeStreaks } from '@/lib/streak'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'
import type { TransactionListResponse } from '@shared/contracts'
import { flattenToWeeks, buildCoverage, rollMetaText, type CoverageDay } from '@/lib/coverage'

const ledger = useLedgerStore()

const month = ref(toMonthKey(new Date()))

const PAGE_SIZE = 500
const MAX_LIMIT = 1000
const limit = ref(PAGE_SIZE)

const page = useResource(
  async () => {
    const requested = month.value
    const requestedLimit = limit.value
    const [list, summary] = await Promise.all([
      queries.transactions({ month: requested, limit: requestedLimit }),
      queries.summary(requested),
    ])
    return { month: requested, list, summary }
  },
  // 缓存键包含月份与加载条数。
  () => `ledger:${month.value}:${limit.value}`,
)

const current = computed(() =>
  page.data.value !== null && page.data.value.month === month.value ? page.data.value : null,
)

const loadingCurrent = computed(() => current.value === null && page.error.value === null)
const atLimit = computed(() => current.value !== null && current.value.list.limit >= MAX_LIMIT)

/** 卷头条上的期间：2026 年 10 月 */
const periodLabel = computed(() => monthPeriodLabel(month.value))

/** 月份摘要显示记账天数与总笔数，不重复收支金额。 */
const rollMeta = computed(() => {
  const list = current.value?.list
  if (!list) return null
  return rollMetaText({
    dayCount: list.days.length,
    totalCount: list.totalCount,
    hasMore: list.hasMore,
    limit: list.limit,
  })
})

/** 截断时细条与天数只覆盖已加载的部分，得说出来 */
const truncated = computed(() => current.value?.list.hasMore === true)

/** 日历记录当月有账目的日期，与按金额绘制的统计图独立。 */
const coverage = computed<CoverageDay[]>(() => {
  const list = current.value?.list
  if (!list) return []
  return buildCoverage(
    month.value,
    list.days.map((day) => day.date),
    toDateKey(new Date()),
  )
})

/** 日历表头。周一排第一，与上面的 leading 算法配套。 */
const WEEKDAY_HEAD = ['一', '二', '三', '四', '五', '六', '日']

/** 日历补齐空单元格，按七列排列。 */
const calendarCells = computed<Array<CoverageDay | null>>(() => flattenToWeeks(coverage.value))

/** 连续记账仅统计当月，列表不完整时须标明范围。 */
const streaks = computed(() => computeStreaks(coverage.value))

/** 在本地保存日历展开偏好。 */
const calendarOpen = ref(readCalendarPreference())

function readCalendarPreference(): boolean {
  try {
    return localStorage.getItem('shibei.ledger.calendar') === '1'
  } catch {
    return false
  }
}

function toggleCalendar(): void {
  calendarOpen.value = !calendarOpen.value
  try {
    localStorage.setItem('shibei.ledger.calendar', calendarOpen.value ? '1' : '0')
  } catch {
    // 存不进去只是下次回到默认状态，不是错误
  }
}

/** 点日历上的某一天 → 滚到那天的小票。这是「定位」这件事本身。 */
function scrollToDay(date: string): void {
  const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  document.getElementById(`day-${date}`)?.scrollIntoView({ behavior, block: 'start' })
}

function reload(): void {
  void page.load()
}

/** 切换月份时恢复默认加载条数。 */
watch(
  month,
  () => {
    limit.value = PAGE_SIZE
    reload()
  },
  { immediate: true },
)

watch(() => ledger.revision, () => {
  reload()
  if (isSearching.value) void runSearch()
})

// 搜索状态（支持全部时间 / 当年 / 半年内 / 当月 / 自定义范围）
type SearchScope = 'all' | 'year' | 'halfYear' | 'month' | 'custom'
const searchOpen = ref(false)
const searchQuery = ref('')
const searchScope = ref<SearchScope>('all')
const todayKey = toDateKey(new Date())
const customFrom = ref(`${todayKey.slice(0, 7)}-01`)
const customTo = ref(todayKey)
const searchInputEl = ref<HTMLInputElement | null>(null)
const searchLoading = ref(false)
const searchError = ref<string | null>(null)
const searchResult = ref<TransactionListResponse | null>(null)
let searchTimer: number | undefined
let searchSeq = 0

function computeDateFilter(): { month?: string; from?: string; to?: string } {
  const now = new Date()
  const today = toDateKey(now)
  if (searchScope.value === 'month') {
    return { month: month.value }
  }
  if (searchScope.value === 'year') {
    const y = now.getFullYear()
    return { from: `${y}-01-01`, to: `${y}-12-31` }
  }
  if (searchScope.value === 'halfYear') {
    const past = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate())
    return { from: toDateKey(past), to: today }
  }
  if (searchScope.value === 'custom') {
    const from = customFrom.value
    const to = customTo.value
    if (from && to) {
      return from <= to ? { from, to } : { from: to, to: from }
    }
  }
  return {}
}

function selectSearchScope(scope: SearchScope): void {
  searchScope.value = scope
  if (isSearching.value && (scope !== 'custom' || (customFrom.value && customTo.value))) {
    void runSearch()
  }
}

const trimmedSearch = computed(() => searchQuery.value.trim())
const isSearching = computed(() => searchOpen.value && trimmedSearch.value.length > 0)

function toggleSearch(): void {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    void nextTick(() => searchInputEl.value?.focus())
  } else {
    searchQuery.value = ''
    searchResult.value = null
    searchError.value = null
  }
}

function clearSearch(): void {
  searchQuery.value = ''
  searchResult.value = null
  searchError.value = null
  void nextTick(() => searchInputEl.value?.focus())
}

function onSearchFocus(): void {
  document.body.classList.add('kb-open')
}

function onSearchBlur(): void {
  document.body.classList.remove('kb-open')
}

function dismissSearchKeyboard(): void {
  if (document.activeElement === searchInputEl.value) {
    searchInputEl.value?.blur()
  }
}

onUnmounted(() => {
  document.body.classList.remove('kb-open')
})

async function runSearch(): Promise<void> {
  const q = trimmedSearch.value
  if (!q) {
    searchResult.value = null
    searchError.value = null
    return
  }
  if (!navigator.onLine) {
    searchResult.value = null
    searchError.value = '搜索需要联网查询历史账目，请恢复网络后重试。'
    return
  }

  const seq = ++searchSeq
  searchLoading.value = true
  searchError.value = null
  try {
    const res = await queries.transactions({
      q,
      ...computeDateFilter(),
      limit: 500,
    })
    if (seq !== searchSeq) return
    searchResult.value = res
  } catch (err) {
    if (seq !== searchSeq) return
    searchError.value = err instanceof Error ? err.message : '搜索失败，请稍后重试。'
    searchResult.value = null
  } finally {
    if (seq === searchSeq) searchLoading.value = false
  }
}

watch(searchQuery, () => {
  if (searchTimer) window.clearTimeout(searchTimer)
  if (!trimmedSearch.value) {
    searchResult.value = null
    searchError.value = null
    return
  }
  searchTimer = window.setTimeout(() => void runSearch(), 260)
})

watch(month, () => {
  if (isSearching.value && searchScope.value === 'month') {
    void runSearch()
  }
})

watch([customFrom, customTo], () => {
  if (isSearching.value && searchScope.value === 'custom' && customFrom.value && customTo.value) {
    void runSearch()
  }
})

/** 更改条数后须显式重新加载，fetcher 不自动监听参数。 */
function showMore(): void {
  limit.value = Math.min(limit.value + PAGE_SIZE, MAX_LIMIT)
  reload()
}
</script>

<template>
  <div class="px-3 pt-4 pb-6">
    <!-- 台面：页面身份与控件-->
    <header class="mb-3 flex items-center justify-between gap-2 px-2">
      <h1 class="shrink-0 font-mono text-[0.9375rem] leading-none font-medium tracking-[0.06em] text-ink">
        流水
      </h1>
      <div class="flex items-center gap-1.5">
        <ImageOcrButton />
        <button
          type="button"
          class="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border transition-colors"
          :class="searchOpen ? 'border-ink bg-ink text-paper' : 'border-rule bg-paper text-ink-soft active:bg-paper-sunk'"
          :aria-expanded="searchOpen"
          aria-label="搜索流水"
          @click="toggleSearch"
        >
          <Search :size="15" :stroke-width="2" aria-hidden="true" />
        </button>
        <MonthSwitcher v-model="month" />
      </div>
    </header>

    <!-- 搜索栏：支持跨全部历史或仅当月搜索备注、分类与账户 -->
    <section v-if="searchOpen" class="mb-4 px-2">
      <ReceiptPaper class="py-3">
        <div class="flex items-center gap-2 border-b border-rule pb-2">
          <Search :size="14" class="shrink-0 text-ink-faint" aria-hidden="true" />
          <input
            ref="searchInputEl"
            v-model="searchQuery"
            type="search"
            enterkeyhint="search"
            placeholder="搜备注、分类或账户（如 超意兴、加油）"
            class="min-w-0 flex-1 bg-transparent text-[0.875rem] leading-none text-ink placeholder:text-ink-faint focus:outline-none"
            @focus="onSearchFocus"
            @blur="onSearchBlur"
            @keyup.enter="dismissSearchKeyboard(); void runSearch()"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="flex h-6 w-6 shrink-0 items-center justify-center text-ink-faint hover:text-ink"
            aria-label="清空搜索"
            @click="clearSearch"
          >
            <X :size="14" aria-hidden="true" />
          </button>
        </div>
        <div class="mt-2.5 flex items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="rounded-full border px-2 py-1 text-[0.75rem] leading-none transition-colors"
              :class="searchScope === 'all' ? 'border-ink bg-ink text-paper' : 'border-rule text-ink-soft'"
              @click="selectSearchScope('all')"
            >
              全部时间
            </button>
            <button
              type="button"
              class="rounded-full border px-2 py-1 text-[0.75rem] leading-none transition-colors"
              :class="searchScope === 'year' ? 'border-ink bg-ink text-paper' : 'border-rule text-ink-soft'"
              @click="selectSearchScope('year')"
            >
              当年
            </button>
            <button
              type="button"
              class="rounded-full border px-2 py-1 text-[0.75rem] leading-none transition-colors"
              :class="searchScope === 'halfYear' ? 'border-ink bg-ink text-paper' : 'border-rule text-ink-soft'"
              @click="selectSearchScope('halfYear')"
            >
              半年内
            </button>
            <button
              type="button"
              class="rounded-full border px-2 py-1 text-[0.75rem] leading-none transition-colors"
              :class="searchScope === 'month' ? 'border-ink bg-ink text-paper' : 'border-rule text-ink-soft'"
              @click="selectSearchScope('month')"
            >
              {{ monthShortName(month) }}
            </button>
            <button
              type="button"
              class="flex h-[26px] w-[26px] items-center justify-center rounded-full border transition-colors"
              :class="searchScope === 'custom' ? 'border-ink bg-ink text-paper' : 'border-rule text-ink-soft'"
              :aria-pressed="searchScope === 'custom'"
              aria-label="自定义时间范围"
              title="自定义时间范围"
              @click="selectSearchScope('custom')"
            >
              <CalendarRange :size="13" :stroke-width="2" aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            class="shrink-0 text-[0.75rem] text-ink-faint hover:text-ink"
            @click="toggleSearch"
          >
            关闭
          </button>
        </div>
        <div
          v-if="searchScope === 'custom'"
          class="mt-2.5 flex items-center gap-2 border-t border-rule-soft pt-2.5"
        >
          <input
            v-model="customFrom"
            type="date"
            aria-label="开始日期"
            class="num min-w-0 flex-1 rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-2 py-1 text-[0.75rem] text-ink focus:border-ink focus:outline-none"
          />
          <span class="text-[0.75rem] text-ink-faint">至</span>
          <input
            v-model="customTo"
            type="date"
            aria-label="结束日期"
            class="num min-w-0 flex-1 rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-2 py-1 text-[0.75rem] text-ink focus:border-ink focus:outline-none"
          />
        </div>
      </ReceiptPaper>
    </section>

    <!-- 搜索结果视图 -->
    <template v-if="isSearching">
      <ReceiptPaper v-if="searchLoading" class="mb-4">
        <div class="space-y-2.5 py-1" aria-busy="true">
          <Skeleton class="h-4 w-40" />
          <Skeleton class="h-3 w-28" />
        </div>
      </ReceiptPaper>

      <ReceiptPaper v-else-if="searchError">
        <p class="alert text-[0.875rem] leading-relaxed">{{ searchError }}</p>
        <Button variant="outline" size="sm" class="mt-3" @click="void runSearch()">重试</Button>
      </ReceiptPaper>

      <template v-else-if="searchResult">
        <section class="mb-4 px-2">
          <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
            <p class="num text-[0.875rem] font-medium text-ink">
              命中 {{ searchResult.totalCount }} 笔
            </p>
            <p class="num text-[0.75rem] text-ink-soft">
              <span v-if="searchResult.totals.expenseCents > 0">
                支出 -{{ formatYuanWithSymbol(searchResult.totals.expenseCents) }}
              </span>
              <span v-if="searchResult.totals.expenseCents > 0 && searchResult.totals.incomeCents > 0" class="mx-1.5 text-rule">|</span>
              <span v-if="searchResult.totals.incomeCents > 0">
                收入 +{{ formatYuanWithSymbol(searchResult.totals.incomeCents) }}
              </span>
            </p>
          </div>
          <p v-if="searchResult.hasMore" class="machine pt-1 text-ink-faint">
            仅展示前 {{ searchResult.limit }} 笔及对应小计，请缩小关键词或切换至「仅本月」
          </p>
        </section>

        <ReceiptPaper v-if="searchResult.totalCount === 0">
          <p class="text-[0.875rem] text-ink-soft">
            没有找到包含「{{ trimmedSearch }}」的记录
          </p>
        </ReceiptPaper>

        <TransitionGroup
          v-else
          name="receipt-list"
          tag="div"
          class="space-y-6"
          @touchmove.passive="dismissSearchKeyboard"
        >
          <DayReceipt
            v-for="group in searchResult.days"
            :key="group.date"
            :id="`search-day-${group.date}`"
            :group="group"
            @pick="openTxnSheetForEdit"
          />
        </TransitionGroup>
      </template>
    </template>

    <!-- 骨架：与真实版面同形，加载完成后整页不会跳动 -->
    <template v-else-if="loadingCurrent">
      <ReceiptPaper tear="bottom" class="mb-6">
        <div class="flex flex-col items-center gap-2.5" aria-busy="true">
          <Skeleton class="h-4 w-28" />
          <Skeleton class="h-3 w-16" />
        </div>
      </ReceiptPaper>
      <ReceiptPaper>
        <div class="flex items-baseline justify-between gap-3">
          <Skeleton class="h-4 w-28" />
          <Skeleton class="h-3 w-16" />
        </div>
        <div class="mt-3 h-px bg-rule-soft"></div>
        <div class="space-y-2.5 py-3">
          <div v-for="n in 3" :key="n" class="flex justify-between gap-3">
            <Skeleton class="h-4" :style="{ width: `${30 + ((n * 17) % 30)}%` }" />
            <Skeleton class="h-4 w-16" />
          </div>
        </div>
      </ReceiptPaper>
      <span class="sr-only">正在加载流水</span>
    </template>

    <!-- 失败：给出重试，而不是留一块空白，也不说「还没有账」这种假话 -->
    <ReceiptPaper v-else-if="page.error.value">
      <p class="alert text-[0.875rem] leading-relaxed">{{ page.error.value }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="reload">重试</Button>
    </ReceiptPaper>

    <template v-else-if="current">
      <section class="px-2">
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
          <p class="num shrink-0 whitespace-nowrap text-[1.0625rem] leading-none font-medium text-ink">{{ periodLabel }}</p>
          <p v-if="rollMeta" class="machine ml-auto whitespace-nowrap text-right leading-none">{{ rollMeta }}</p>
        </div>

        <template v-if="current.list.totalCount === 0">
          <p class="pt-4 text-[0.875rem] leading-relaxed text-ink-soft">
            暂无账目
          </p>
          <p class="pt-1.5 text-[0.75rem] leading-relaxed text-ink-faint">
            点击「记一笔」开始记账
          </p>
        </template>

        <template v-else>
          <div class="coverage-strip mt-3.5 flex items-end gap-[2px] py-1" aria-hidden="true">
            <div
              v-for="day in coverage"
              :key="day.date"
              class="h-3 min-w-0 flex-1 border"
              :class="day.filled ? 'border-ink bg-ink' : day.isFuture ? 'border-dashed border-ink/25' : 'border-ink/45'"
            />
          </div>

          <div class="flex items-center justify-between pt-0.5">
            <span class="machine">1 日</span>

              <button
                v-if="!calendarOpen"
                type="button"
                class="my-0.5 flex h-8 w-8 items-center justify-center text-ink-soft"
                :aria-expanded="calendarOpen"
                :aria-label="`当月共 ${streaks.recorded} 天有记账，展开日历`"
                @click="toggleCalendar"
              >
                <ChevronDown :size="16" :stroke-width="2" aria-hidden="true" />
              </button>
            <span class="machine">{{ coverage.length }} 日</span>
          </div>

          <!-- 未加载的日期不能视为未记账，须说明统计范围。 -->
          <p v-if="truncated" class="machine pt-1.5 leading-relaxed text-ink-soft">
            未加载全部记录，日历与天数仅统计已加载部分
          </p>
        </template>
      </section>

      <DisclosurePanel :open="calendarOpen">
        <ReceiptPaper class="mt-1">
          <div class="flex items-baseline justify-between gap-3">
            <p class="num text-[0.75rem] leading-none font-medium tracking-[0.15em] text-ink">
              记账日历
            </p>
            <p class="machine leading-none text-ink-faint">{{ monthShortName(month) }}</p>
          </div>

          <div class="pt-3">
            <ReceiptRule variant="solid" />
          </div>

          <div class="flex flex-wrap items-start justify-center gap-x-8 gap-y-5 pt-3.5">
            <!-- 18px 日期格配 6px 间距，满足相邻触摸目标中心距 24px 的要求。 -->
            <div class="grid shrink-0 grid-cols-7 gap-1.5">
              <!-- 星期字号不低于点阵字体的 12px 设计尺寸。 -->
              <span
                v-for="label in WEEKDAY_HEAD"
                :key="label"
                class="machine w-[1.125rem] pb-1 text-center text-[0.75rem] leading-none"
                aria-hidden="true"
              >
                {{ label }}
              </span>

              <template
                v-for="(cell, index) in calendarCells"
                :key="cell?.date ?? `pad-${index}`"
              >
                <span v-if="cell === null" class="h-[1.125rem] w-[1.125rem]" />
                <button
                  v-else
                  type="button"
                  class="num h-[1.125rem] w-[1.125rem] border text-[0.625rem] leading-none transition-colors"
                  :class="[
                    cell.filled
                      ? 'border-ink bg-ink text-paper'
                      : cell.isFuture
                        ? 'border-transparent bg-ink/6 text-ink-faint'
                        : 'border-rule text-ink-soft active:bg-ink/10',
                    cell.isToday ? '[outline:2px_solid_var(--ink)] [outline-offset:1px]' : '',
                  ]"
                  :disabled="!cell.filled"
                  :aria-label="
                    `${cell.day} 日${cell.isToday ? '，今天' : ''}${cell.filled ? '，有记账，点开查看' : cell.isFuture ? '，还没到' : '，没有记账'}`
                  "
                  @click="scrollToDay(cell.date)"
                >
                  {{ cell.day }}
                </button>
              </template>
            </div>

            <dl class="grid shrink-0 grid-cols-[auto_auto] items-baseline gap-x-4 gap-y-3">
              <dt class="text-[0.75rem] leading-none text-ink-soft">已记天数</dt>
              <dd class="num text-[1.0625rem] leading-none font-medium text-ink">
                {{ streaks.recorded
                }}<span class="ml-0.5 text-[0.75rem] font-normal text-ink-soft">天</span>
              </dd>

              <dt class="text-[0.75rem] leading-none text-ink-soft">连续记账</dt>
              <dd class="num text-[1.0625rem] leading-none font-medium text-ink">
                {{ streaks.current
                }}<span class="ml-0.5 text-[0.75rem] font-normal text-ink-soft">天</span>
              </dd>

              <dt class="text-[0.75rem] leading-none text-ink-soft">月内最长</dt>
              <dd class="num text-[1.0625rem] leading-none font-medium text-ink">
                {{ streaks.longest
                }}<span class="ml-0.5 text-[0.75rem] font-normal text-ink-soft">天</span>
              </dd>
            </dl>
          </div>
        </ReceiptPaper>

        <div class="my-1 flex justify-center">
          <button
            type="button"
            class="flex h-8 w-8 items-center justify-center text-ink-soft"
            aria-expanded="true"
            aria-label="收起日历"
            @click="toggleCalendar"
          >
            <ChevronDown :size="16" :stroke-width="2" class="rotate-180" aria-hidden="true" />
          </button>
        </div>

      </DisclosurePanel>
      <!-- 相邻账单间距大于两侧撕边高度之和，展开时由收起按钮提供间距。 -->
      <TransitionGroup
        name="receipt-list"
        tag="div"
        v-if="current.list.totalCount > 0"
        class="space-y-6"
        :class="calendarOpen ? 'mt-0' : 'mt-5'"
      >
        <DayReceipt
          v-for="group in current.list.days"
          :key="group.date"
          :id="`day-${group.date}`"
          :group="group"
          @pick="openTxnSheetForEdit"
        />
      </TransitionGroup>

      <div v-if="current.list.hasMore" class="mt-6 px-2">
        <Button v-if="!atLimit" variant="outline" class="w-full" @click="showMore">
          加载更多
        </Button>
        <p v-else class="machine leading-relaxed">
          仅显示最近 {{ MAX_LIMIT }} 笔，完整记录请导出查看
        </p>
      </div>
    </template>

    <!-- 卷尾：这一卷到这里的记号 -->
    <div
      v-if="current && current.list.totalCount > 0"
      class="px-2 pt-6"
      data-ledger-end
    >
      <ReceiptRule variant="perf" />
    </div>
  </div>
</template>
