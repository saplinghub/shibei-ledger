<script setup lang="ts">
/** 月度概览。支出为负、收入为正，黑底白字突出结余。 */
import { ArrowRight, Search } from '@lucide/vue'
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import ReceiptFoot from '@/components/receipt/ReceiptFoot.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptLine from '@/components/receipt/ReceiptLine.vue'
import BudgetReceipt from '@/components/BudgetReceipt.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import ReceiptTotal from '@/components/receipt/ReceiptTotal.vue'
import MonthSwitcher from '@/components/MonthSwitcher.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { openTxnSheetForEdit } from '@/composables/useTxnSheet'
import { useResource } from '@/composables/useResource'
import { receiptCode, toMonthKey } from '@/lib/date'
import { formatYuan, formatYuanWithSymbol } from '@/lib/money'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'

const ledger = useLedgerStore()
const appVersion = __APP_VERSION__

const month = ref(toMonthKey(new Date()))

/** 票面上列出的最近几笔。桌面端多展示一些，手机端仍保持简洁。 */
const RECENT = 10

/** 月份与响应绑定，防止切换月份时展示旧月数据。 */
const page = useResource(
  async () => {
    const requested = month.value
    const summary = await queries.summary(requested, RECENT)
    return { month: requested, summary }
  },
  // 缓存键包含月份与最近账目数量。
  () => `summary:${month.value}:${RECENT}`,
)

const current = computed(() =>
  page.data.value !== null && page.data.value.month === month.value ? page.data.value : null,
)

const loadingCurrent = computed(() => current.value === null && page.error.value === null)

const summary = computed(() => current.value?.summary ?? null)
const totals = computed(() => summary.value?.totals ?? null)
const recent = computed(() => summary.value?.recent ?? [])
const mobileRecent = computed(() => recent.value.slice(0, 5))

/** 已经是本月时，抬头不写「本月」二字 —— 票头写的是这张票覆盖的期间 */
const isCurrentMonth = computed(() => month.value === toMonthKey(new Date()))

const year = computed(() => Number(month.value.slice(0, 4)))
const monthNumber = computed(() => Number(month.value.slice(5, 7)))

/** 票头副标题：2026 年 10 月 月结单 */
const subtitle = computed(() => `${year.value} 年 ${monthNumber.value} 月`)

/** 账单编号由月份生成，保证同一月份的编号与条码稳定。 */
const code = computed(() => `月结单 NO.${receiptCode(month.value)}`)

const averageLabel = computed(() => {
  const cents = summary.value?.averageDailyExpenseCents
  if (cents === undefined) return null
  // 一笔都没有时它没有分母，「日均支出 0.00」会被读成一个算出来的结果
  if (summary.value?.totals.count === 0) return null
  return formatYuan(cents)
})

/** 零不加号：「−0.00」与「+0.00」都是零，而负零看起来像算错了。 */
function signedYuan(cents: number, sign: string): string {
  return (cents === 0 ? '' : sign) + formatYuan(cents)
}

/** 页脚的机器信息行 */
const footLines = computed(() => {
  if (totals.value === null) return []
  const lines = [
    isCurrentMonth.value ? `本月共 ${totals.value.count} 笔` : `共 ${totals.value.count} 笔`,
  ]
  if (averageLabel.value !== null) lines.push(`日均支出 ${averageLabel.value}`)
  return lines
})

function reload(): void {
  void page.load()
}

watch(month, reload, { immediate: true })
watch(() => ledger.revision, reload)

/** 净资产依赖账户数据，进入概览时须确保已加载。 */
onMounted(() => {
  void ledger.ensure()
})
</script>

<template>
  <div class="px-3 pt-4 pb-6">
    <div class="relative mb-3 flex items-center justify-between gap-2 px-2 lg:mb-5">
      <div class="flex items-baseline gap-2.5">
        <span class="hidden font-mono text-[1rem] font-medium tracking-[0.06em] text-ink lg:inline">概览看板</span>
        <span class="machine">{{ isCurrentMonth ? '本月' : '历史' }}</span>
      </div>
      <span class="pointer-events-none absolute left-1/2 -translate-x-1/2 font-mono text-[0.6875rem] tracking-[0.06em] text-ink-faint lg:hidden">
        v{{ appVersion }}
      </span>
      <MonthSwitcher v-model="month" />
    </div>

    <!-- 桌面端顶部 4 栏核心指标卡片 -->
    <section
      v-if="totals"
      class="mb-6 hidden gap-4 lg:grid lg:grid-cols-4"
      aria-label="月度关键指标"
    >
      <ReceiptPaper class="py-4">
        <p class="machine text-ink-faint">本月支出</p>
        <p class="num mt-2 text-[1.375rem] leading-none font-medium text-ink">
          {{ signedYuan(totals.expenseCents, '\u2212') }}
        </p>
        <p class="mt-2 text-[0.75rem] text-ink-soft">
          {{ averageLabel ? `日均 ${averageLabel}` : '暂无日均数据' }}
        </p>
      </ReceiptPaper>
      <ReceiptPaper class="py-4">
        <p class="machine text-ink-faint">本月收入</p>
        <p class="num mt-2 text-[1.375rem] leading-none font-medium text-ink">
          {{ signedYuan(totals.incomeCents, '+') }}
        </p>
        <p class="mt-2 text-[0.75rem] text-ink-soft">共 {{ totals.count }} 笔流水</p>
      </ReceiptPaper>
      <ReceiptPaper class="py-4">
        <p class="machine text-ink-faint">本月结余</p>
        <p class="num mt-2 text-[1.375rem] leading-none font-medium text-ink">
          {{ signedYuan(totals.balanceCents, totals.balanceCents < 0 ? '\u2212' : '') }}
        </p>
        <p class="mt-2 text-[0.75rem] text-ink-soft">
          {{ totals.balanceCents >= 0 ? '收支健康' : '本月超支' }}
        </p>
      </ReceiptPaper>
      <ReceiptPaper class="py-4">
        <p class="machine text-ink-faint">全部账户净资产</p>
        <p class="num mt-2 text-[1.375rem] leading-none font-medium text-ink">
          {{ formatYuanWithSymbol(ledger.netWorthCents) }}
        </p>
        <p class="mt-2 text-[0.75rem] text-ink-soft">{{ ledger.accounts.length }} 个账户</p>
      </ReceiptPaper>
    </section>

    <div class="lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
      <div class="lg:col-span-5">
    <ReceiptPaper :key="month">
      <ReceiptHead title="拾贝记账" :subtitle="subtitle" :code="code" />

      <div class="mt-4">
        <ReceiptRule variant="perf" />
      </div>

      <!-- 加载中：用与真实版面同形的骨架，加载完成后整页不会跳动 -->
      <template v-if="loadingCurrent">
        <div class="space-y-2 py-4" aria-busy="true">
          <div class="flex justify-between gap-3">
            <Skeleton class="h-4 w-10" />
            <Skeleton class="h-4 w-24" />
          </div>
          <div class="flex justify-between gap-3">
            <Skeleton class="h-4 w-10" />
            <Skeleton class="h-4 w-28" />
          </div>
        </div>
        <ReceiptRule variant="double" />
        <div class="py-3">
          <Skeleton class="h-7 w-full" />
        </div>
        <span class="sr-only">正在加载概览</span>
      </template>

      <div v-else-if="page.error.value" class="py-5">
        <p class="text-[0.8125rem] leading-relaxed text-ink">{{ page.error.value }}</p>
        <Button variant="outline" size="sm" class="mt-3" @click="reload">重试</Button>
      </div>

      <template v-else-if="totals">
        <!-- 支出为负、收入为正：两行加起来正好是下面的结余 -->
        <div class="py-3">
          <div class="flex items-baseline justify-between gap-3">
            <span class="text-[0.9375rem]">支出</span>
            <span class="num text-[0.9375rem]">{{ signedYuan(totals.expenseCents, '\u2212') }}</span>
          </div>
          <div class="mt-2 flex items-baseline justify-between gap-3">
            <span class="text-[0.9375rem]">收入</span>
            <span class="num text-[0.9375rem] font-medium">
              {{ signedYuan(totals.incomeCents, '+') }}
            </span>
          </div>
        </div>

        <ReceiptRule variant="double" />

        <div class="pt-3">
          <ReceiptTotal
            label="结余"
            :amount-cents="totals.balanceCents"
            :sign="totals.balanceCents < 0 ? 'expense' : 'none'"
            variant="reverse"
          />
        </div>

        <div class="pt-4">
          <ReceiptRule variant="perf" />
        </div>

        <!-- 最近几笔（桌面端在右侧独立卡片展示完整 10 笔） -->
        <div class="pt-3 lg:hidden">
          <p class="receipt-label text-center">最近几笔</p>
        </div>

        <p v-if="mobileRecent.length === 0" class="py-5 text-center text-[0.8125rem] text-ink-faint lg:hidden">
          暂无账目
        </p>

        <div v-else class="pt-1 lg:hidden">
          <button
            v-for="transaction in mobileRecent"
            :key="transaction.id"
            type="button"
            class="block w-full text-left transition-colors active:bg-paper-sunk"
            @click="openTxnSheetForEdit(transaction)"
          >
            <ReceiptLine
              :title="transaction.kind === 'transfer' ? '转账' : (transaction.categoryName ?? '未分类')"
              :account="
                transaction.kind === 'transfer'
                  ? `${transaction.accountName ?? '—'} → ${transaction.toAccountName ?? '—'}`
                  : transaction.accountName
              "
              :note="transaction.note || null"
              :amount-cents="transaction.amountCents"
              :kind="transaction.kind"
              :icon="transaction.categoryIcon"
            />
          </button>
        </div>

        <BudgetReceipt :month="month" />

        <div
          v-if="ledger.netWorthCents !== 0"
          class="flex items-baseline justify-between pt-3"
        >
          <span class="machine">全部账户净资产</span>
          <span class="num text-[0.8125rem] text-ink-soft">
            {{ formatYuanWithSymbol(ledger.netWorthCents) }}
          </span>
        </div>
      </template>

      <div class="pt-4">
        <ReceiptFoot :code="receiptCode(month)" :lines="footLines" />
      </div>
    </ReceiptPaper>
      </div>

      <!-- 桌面端右侧：最近流水 + 快捷入口 -->
      <div class="hidden space-y-6 lg:col-span-7 lg:block">
        <ReceiptPaper>
          <div class="flex items-baseline justify-between gap-3">
            <h2 class="font-mono text-[0.9375rem] font-medium text-ink">最近 10 笔流水</h2>
            <RouterLink
              :to="{ name: 'ledger' }"
              class="flex items-center gap-1 text-[0.75rem] text-ink-soft hover:text-ink"
            >
              查看全部流水
              <ArrowRight :size="13" aria-hidden="true" />
            </RouterLink>
          </div>
          <div class="pt-3">
            <ReceiptRule variant="solid" />
          </div>

          <p v-if="loadingCurrent" class="machine py-8 text-center">正在加载…</p>
          <p v-else-if="recent.length === 0" class="py-10 text-center text-[0.875rem] text-ink-faint">
            本月暂无账目
          </p>
          <div v-else class="divide-y divide-rule-soft pt-1">
            <button
              v-for="transaction in recent"
              :key="`desk-${transaction.id}`"
              type="button"
              class="block w-full rounded px-2 text-left transition-colors hover:bg-paper-sunk"
              @click="openTxnSheetForEdit(transaction)"
            >
              <ReceiptLine
                :title="transaction.kind === 'transfer' ? '转账' : (transaction.categoryName ?? '未分类')"
                :account="
                  transaction.kind === 'transfer'
                    ? `${transaction.accountName ?? '—'} → ${transaction.toAccountName ?? '—'}`
                    : `${transaction.occurredOn}${transaction.accountName ? ' · ' + transaction.accountName : ''}`
                "
                :note="transaction.note || null"
                :amount-cents="transaction.amountCents"
                :kind="transaction.kind"
                :icon="transaction.categoryIcon"
              />
            </button>
          </div>
        </ReceiptPaper>

        <div class="grid grid-cols-2 gap-4">
          <RouterLink
            :to="{ name: 'ledger' }"
            class="flex items-center justify-between rounded-[var(--radius-control)] border border-rule bg-paper px-4 py-3.5 text-[0.875rem] text-ink transition-colors hover:border-ink"
          >
            <span class="flex items-center gap-2">
              <Search :size="15" class="text-ink-soft" aria-hidden="true" />
              全局搜索历史账目
            </span>
            <ArrowRight :size="14" class="text-ink-faint" aria-hidden="true" />
          </RouterLink>
          <RouterLink
            :to="{ name: 'stats' }"
            class="flex items-center justify-between rounded-[var(--radius-control)] border border-rule bg-paper px-4 py-3.5 text-[0.875rem] text-ink transition-colors hover:border-ink"
          >
            <span>查看收支统计看板</span>
            <ArrowRight :size="14" class="text-ink-faint" aria-hidden="true" />
          </RouterLink>
        </div>
      </div>
    </div>
  </div>
</template>
