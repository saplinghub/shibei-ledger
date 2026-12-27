<script setup lang="ts">
/** 账目编辑面板，金额、分类、账户与日期分栏显示。 */
import { ChevronRight, Trash2 } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import AccountPicker from '@/components/AccountPicker.vue'
import CategoryPicker from '@/components/CategoryPicker.vue'
import DateField from '@/components/DateField.vue'
import NumberPad from '@/components/NumberPad.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { online } from '@/lib/offline'
import { vAmountChange } from '@/lib/motion'
import { toDateKey } from '@/lib/date'
import { centsToInputValue, parseYuanToCents, sanitizeAmountInput } from '@/lib/money'
import { queries } from '@/lib/queries'
import { useTxnSheet } from '@/composables/useTxnSheet'
import { openImageOcr } from '@/composables/useImageOcr'
import { formatYuanWithSymbol } from '@/lib/money'
import { Pencil, ScanLine, X } from '@lucide/vue'
import { useLedgerStore } from '@/stores/ledger'
import type { TransactionKind } from '@shared/domain'

const { open, editing } = useTxnSheet()
const ledger = useLedgerStore()

const kind = ref<TransactionKind>('expense')
const amountInput = ref('')
const categoryId = ref<string | null>(null)
const accountId = ref<string | null>(null)
const toAccountId = ref<string | null>(null)
const occurredOn = ref(toDateKey(new Date()))
const note = ref('')

const saving = ref(false)
const confirmingDelete = ref(false)
const blockedDialogOpen = ref(false)
/** 查看已有订单时默认展示完整详情，点击「修改这笔」再进入编辑与数字键盘态 */
const editMode = ref(false)
const showDetailView = computed(() => editing.value !== null && !editMode.value)

function formatDetailTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

const detailCategoryPath = computed(() => {
  const txn = editing.value
  if (!txn) return '未分类'
  if (txn.kind === 'transfer') return '账户转账'
  if (txn.parentCategoryName && txn.categoryName) return `${txn.parentCategoryName} > ${txn.categoryName}`
  return txn.categoryName ?? txn.parentCategoryName ?? '未分类'
})

const detailAccountLabel = computed(() => {
  const txn = editing.value
  if (!txn) return '未指定'
  if (txn.kind === 'transfer') {
    return `${txn.accountName ?? '未指定'} → ${txn.toAccountName ?? '未指定'}`
  }
  return txn.accountName ?? '未指定账户'
})

const detailKindLabel = computed(() => {
  const k = editing.value?.kind ?? kind.value
  return KINDS.find((item) => item.value === k)?.label ?? '支出'
})

const showOcrRaw = ref(false)
const showReceiptImage = ref(false)
const receiptZoomOpen = ref(false)
const detailScrollEl = ref<HTMLElement | null>(null)
const receiptImgLoading = ref(false)

function scrollDetailToBottom(): void {
  requestAnimationFrame(() => {
    const el = detailScrollEl.value
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  })
}

function toggleReceiptImage(): void {
  showReceiptImage.value = !showReceiptImage.value
  receiptImgLoading.value = showReceiptImage.value
}

function onReceiptImageLoad(): void {
  receiptImgLoading.value = false
  scrollDetailToBottom()
}

function onReceiptImageError(): void {
  receiptImgLoading.value = false
}
const detailOccurredLabel = computed(() => {
  const txn = editing.value
  if (!txn) return ''
  return txn.occurredTime ? `${txn.occurredOn} ${txn.occurredTime}` : txn.occurredOn
})

function copyOrderNo(text: string): void {
  void navigator.clipboard?.writeText(text).then(() => toast.success('已复制订单号')).catch(() => {})
}

function enterEditMode(): void {
  if (!editing.value) return
  const txn = editing.value
  kind.value = txn.kind
  amountInput.value = centsToInputValue(txn.amountCents)
  categoryId.value = txn.categoryId
  accountId.value = txn.accountId
  toAccountId.value = txn.toAccountId
  occurredOn.value = txn.occurredOn
  note.value = txn.note
  editMode.value = true
}

function cancelEditMode(): void {
  if (!editing.value) return
  const txn = editing.value
  kind.value = txn.kind
  amountInput.value = centsToInputValue(txn.amountCents)
  categoryId.value = txn.categoryId
  accountId.value = txn.accountId
  toAccountId.value = txn.toAccountId
  occurredOn.value = txn.occurredOn
  note.value = txn.note
  editMode.value = false
}

const categoryPickerOpen = ref(false)
const accountPickerOpen = ref(false)
const transferPickerOpen = ref(false)

const KINDS: { value: TransactionKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
]

/** 缓存上次使用的账户；账户不可用时回退到首个可选账户。 */
const LAST_ACCOUNT_KEY = 'shibei:last-account'

function readLastAccountId(): string | null {
  try {
    const stored = localStorage.getItem(LAST_ACCOUNT_KEY)
    if (stored === null) return null
    return ledger.activeAccounts.some((account) => account.id === stored) ? stored : null
  } catch {
    // 存储不可用时不影响记账。
    return null
  }
}

function rememberAccountId(id: string): void {
  try {
    localStorage.setItem(LAST_ACCOUNT_KEY, id)
  } catch {
    /* 同上 */
  }
}

// 打开时初始化

watch(open, (isOpen) => {
  // 子面板是平级节点，关闭主面板时须同步关闭，避免残留。
  if (!isOpen) {
    categoryPickerOpen.value = false
    accountPickerOpen.value = false
    transferPickerOpen.value = false
    confirmingDelete.value = false
    blockedDialogOpen.value = false
    editMode.value = false
    showOcrRaw.value = false
    showReceiptImage.value = false
    receiptZoomOpen.value = false
    return
  }

  if (editing.value) {
    const txn = editing.value
    editMode.value = false
    kind.value = txn.kind
    amountInput.value = centsToInputValue(txn.amountCents)
    categoryId.value = txn.categoryId
    accountId.value = txn.accountId
    toAccountId.value = txn.toAccountId
    occurredOn.value = txn.occurredOn
    note.value = txn.note
    void ledger.ensure()
    return
  }

  editMode.value = false

  kind.value = 'expense'
  amountInput.value = ''
  categoryId.value = null
  toAccountId.value = null
  occurredOn.value = toDateKey(new Date())
  note.value = ''

  // 先取一次。数据已经加载好时它就是同步可用的，界面不会闪一下「未选择」。
  accountId.value = readLastAccountId() ?? ledger.activeAccounts[0]?.id ?? null

  // 账户加载后仅补齐未选择的默认值，不覆盖用户选择。
  void ledger.ensure().then(() => {
    if (open.value && accountId.value === null) {
      accountId.value = readLastAccountId() ?? ledger.activeAccounts[0]?.id ?? null
    }
  })
})

/** 支出与收入切换时清空不匹配的分类；转账提交时不携带分类。 */
watch(kind, (next, previous) => {
  if (editing.value && !editMode.value) return
  const isCategoryKind = (value: TransactionKind) => value !== 'transfer'
  if (isCategoryKind(next) && isCategoryKind(previous) && next !== previous) {
    categoryId.value = null
  }
})

// 金额

function onPadInput(value: string): void {
  if (value === '__clear__') {
    amountInput.value = ''
    return
  }
  if (value === '__backspace__') {
    amountInput.value = amountInput.value.slice(0, -1)
    return
  }

  const raw = amountInput.value + value
  // 以小数点开头时补一个 0，否则会显示成一个孤零零的「.」
  amountInput.value = sanitizeAmountInput(raw.startsWith('.') ? `0${raw}` : raw)
}

const amountCents = computed(() => parseYuanToCents(amountInput.value) ?? 0)
const amountDisplay = computed(() => (amountInput.value === '' ? '0.00' : amountInput.value))
const amountEmpty = computed(() => amountInput.value === '' || amountCents.value === 0)

// 分类显示

const selectedCategory = computed(() =>
  categoryId.value === null ? null : (ledger.categoryById.get(categoryId.value) ?? null),
)

const categoryPath = computed(() => {
  const category = selectedCategory.value
  if (!category) return null
  if (category.parentId === null) return category.name
  const parent = ledger.categoryById.get(category.parentId)
  return parent ? `${parent.name} › ${category.name}` : category.name
})

// 账户显示

const accountName = computed(() =>
  accountId.value === null ? null : (ledger.accountById.get(accountId.value)?.name ?? null),
)

const toAccountName = computed(() =>
  toAccountId.value === null ? null : (ledger.accountById.get(toAccountId.value)?.name ?? null),
)

function onTransferOutPicked(id: string): void {
  accountId.value = id
  // 转出改成转入账户时，把转入清掉而不是让它变成一个相等的非法值
  if (toAccountId.value === id) toAccountId.value = null
}

function onTransferInPicked(id: string): void {
  toAccountId.value = id
  if (accountId.value === id) accountId.value = null
}

// 可提交性

/** 支出与收入须选择分类，确保统计与预算归属明确。 */
const canSave = computed(() => {
  if (amountCents.value <= 0) return false
  if (kind.value === 'transfer') {
    return (
      accountId.value !== null && toAccountId.value !== null && accountId.value !== toAccountId.value
    )
  }
  return categoryId.value !== null
})

/** 提交被拦下的原因，改由弹窗说明。 */
const blockedReason = computed(() => {
  if (kind.value === 'transfer') {
    if (!toAccountName.value) return '转账需要选择转入账户。'
    if (accountId.value === toAccountId.value) return '转出与转入不能是同一个账户。'
  }
  return null
})

/** 有原因可说明时按钮保持可点，点击后弹窗说明。 */
const saveDisabled = computed(
  () => saving.value || (!canSave.value && blockedReason.value === null),
)

// 提交

async function save(): Promise<void> {
  if (saving.value) return
  if (!canSave.value) {
    if (blockedReason.value !== null) blockedDialogOpen.value = true
    return
  }
  saving.value = true

  const payload = {
    kind: kind.value,
    amountCents: amountCents.value,
    occurredOn: occurredOn.value,
    categoryId: kind.value === 'transfer' ? null : categoryId.value,
    accountId: accountId.value,
    toAccountId: kind.value === 'transfer' ? toAccountId.value : null,
    note: note.value.trim(),
  }

  try {
    if (editing.value) {
      await queries.updateTransaction(editing.value.id, {
        kind: payload.kind,
        amountCents: payload.amountCents,
        occurredOn: payload.occurredOn,
        categoryId: payload.categoryId,
        accountId: payload.accountId,
        toAccountId: payload.toAccountId,
        note: payload.note,
      })
      toast.success(online.value ? '已修改' : '已修改，联网后同步')
    } else {
      try {
        await queries.createTransaction(payload)
      } catch (err) {
        if (err instanceof ApiError && err.code === 'possible_duplicate') {
          if (!window.confirm(`${err.message}\n\n确认要仍然记一笔吗？`)) return
          await queries.createTransaction({ ...payload, allowDuplicate: true })
        } else {
          throw err
        }
      }
      toast.success(online.value ? '已记下' : '已记下，联网后同步')
    }

    ledger.touch()
    if (accountId.value !== null) rememberAccountId(accountId.value)
    open.value = false
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败，请稍后重试。')
  } finally {
    saving.value = false
  }
}

function openOcrFromSheet(): void {
  open.value = false
  openImageOcr()
}

async function remove(): Promise<void> {
  if (!editing.value) return
  saving.value = true
  try {
    await queries.deleteTransaction(editing.value.id)
    toast.success('已删除')
    ledger.touch()
    confirmingDelete.value = false
    open.value = false
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '删除失败，请稍后重试。')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Sheet :open="open" @update:open="open = $event">
    <SheetContent
      side="bottom"
      class="flex flex-col gap-0 p-0 pb-[env(safe-area-inset-bottom)]"
    >
      <!-- 已有账目：默认展示完整订单详情，点击底部「修改这笔」才展开编辑表单与数字键盘 -->
      <template v-if="showDetailView && editing">
        <SheetHeader class="px-5 pt-4 pb-3 pr-14 text-left">
          <div class="flex items-center gap-2">
            <SheetTitle class="font-mono text-[0.9375rem] font-medium tracking-[0.06em] text-ink">
              账单详情
            </SheetTitle>
            <span class="rounded-full border border-rule bg-paper-sunk px-2 py-0.5 text-[0.6875rem] leading-none text-ink-soft">
              {{ detailKindLabel }}
            </span>
          </div>
          <SheetDescription class="sr-only">查看完整订单详情，点击底部按钮可修改或删除</SheetDescription>
        </SheetHeader>

        <div ref="detailScrollEl" class="max-h-[65dvh] overflow-y-auto px-5 pb-4">
          <div class="border-y border-rule-soft py-4 text-center">
            <p class="num text-[2.25rem] leading-none font-medium tracking-tight text-ink">
              {{ editing.kind === 'expense' ? '\u2212' : editing.kind === 'income' ? '+' : '' }}{{ formatYuanWithSymbol(editing.amountCents) }}
            </p>
            <p class="mt-2 text-[0.875rem] text-ink-soft">{{ detailCategoryPath }}</p>
          </div>

          <dl class="divide-y divide-rule-soft text-[0.875rem]">
            <div class="flex items-start justify-between gap-4 py-3">
              <dt class="shrink-0 text-ink-faint">账户</dt>
              <dd class="text-right text-ink">{{ detailAccountLabel }}</dd>
            </div>
            <div class="flex items-start justify-between gap-4 py-3">
              <dt class="shrink-0 text-ink-faint">交易时间</dt>
              <dd class="num text-right text-ink">{{ detailOccurredLabel }}</dd>
            </div>
            <div class="flex items-start justify-between gap-4 py-3">
              <dt class="shrink-0 text-ink-faint">记录时间</dt>
              <dd class="num text-right text-[0.8125rem] text-ink-soft">{{ formatDetailTime(editing.createdAt) }}</dd>
            </div>
            <div v-if="editing.externalOrderNo" class="flex items-start justify-between gap-4 py-3">
              <dt class="shrink-0 text-ink-faint">订单号</dt>
              <dd class="min-w-0 text-right">
                <button
                  type="button"
                  class="break-all font-mono text-[0.75rem] text-ink underline decoration-rule underline-offset-2 hover:decoration-ink"
                  @click="copyOrderNo(editing.externalOrderNo)"
                >
                  {{ editing.externalOrderNo }}
                </button>
              </dd>
            </div>
            <div class="flex items-start justify-between gap-4 py-3">
              <dt class="shrink-0 text-ink-faint">备注</dt>
              <dd class="min-w-0 break-words text-right leading-relaxed text-ink">
                {{ editing.note || '无备注' }}
              </dd>
            </div>
            <div class="flex items-start justify-between gap-4 py-3">
              <dt class="shrink-0 text-ink-faint">来源</dt>
              <dd class="text-right text-ink-soft">{{ editing.recurringRuleId ? '周期记账' : editing.ocrRawText ? 'OCR 识图记账' : '手工记账' }}</dd>
            </div>
            <div class="flex items-start justify-between gap-4 py-3">
              <dt class="shrink-0 text-ink-faint">记录 ID</dt>
              <dd class="font-mono text-right text-[0.75rem] text-ink-faint">{{ editing.id.slice(0, 8) }}</dd>
            </div>
          </dl>

          <div v-if="editing.receiptImageKey || editing.ocrRawText" class="mt-2 space-y-2 border-t border-rule-soft pt-3">
            <div class="flex flex-wrap items-center gap-2">
              <button
                v-if="editing.receiptImageKey"
                type="button"
                class="rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-2.5 py-1.5 text-[0.75rem] text-ink-soft transition-colors hover:border-ink hover:text-ink"
                @click="toggleReceiptImage"
              >
                {{ showReceiptImage ? '收起账单原图' : '查看账单原图' }}
              </button>
              <button
                v-if="editing.ocrRawText"
                type="button"
                class="rounded-[var(--radius-control)] border border-rule bg-paper-sunk px-2.5 py-1.5 text-[0.75rem] text-ink-soft transition-colors hover:border-ink hover:text-ink"
                @click="showOcrRaw = !showOcrRaw"
              >
                {{ showOcrRaw ? '收起 OCR 识别原文' : '查看 OCR 识别原文' }}
              </button>
            </div>
            <button
              v-if="showReceiptImage && editing.receiptImageKey"
              type="button"
              class="group relative block w-full overflow-hidden rounded-[var(--radius-control)] border border-rule bg-paper-sunk focus:outline-none focus:ring-1 focus:ring-ink"
              aria-label="放大查看账单原图"
              @click="receiptZoomOpen = true"
            >
              <div
                v-if="receiptImgLoading"
                class="flex h-40 items-center justify-center text-[0.75rem] text-ink-faint"
              >
                正在加载原图…
              </div>
              <img
                :src="`/api/transactions/${editing.id}/receipt`"
                alt="账单原图"
                decoding="async"
                class="max-h-96 w-full cursor-zoom-in object-contain"
                :class="receiptImgLoading ? 'h-0 opacity-0' : 'opacity-100 transition-opacity duration-150'"
                @load="onReceiptImageLoad"
                @error="onReceiptImageError"
              />
              <span
                v-if="!receiptImgLoading"
                class="pointer-events-none absolute right-2 bottom-2 rounded-full bg-black/60 px-2 py-0.5 text-[0.6875rem] leading-none text-white"
              >
                点击放大
              </span>
            </button>
            <pre
              v-if="showOcrRaw && editing.ocrRawText"
              class="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-[var(--radius-control)] border border-rule bg-paper-sunk p-2.5 font-mono text-[0.6875rem] leading-relaxed text-ink-soft"
            >{{ editing.ocrRawText }}</pre>
          </div>
        </div>

        <div class="flex items-center gap-2 border-t border-ink px-5 py-3">
          <Button
            variant="ghost"
            size="icon"
            class="shrink-0 text-ink"
            aria-label="删除这一笔"
            @click="confirmingDelete = true"
          >
            <Trash2 :size="18" :stroke-width="1.75" aria-hidden="true" />
          </Button>
          <Button class="flex-1" size="lg" @click="enterEditMode">
            <Pencil :size="16" :stroke-width="2" aria-hidden="true" />
            修改这笔
          </Button>
        </div>
      </template>

      <!-- 新建或编辑模式 -->
      <template v-else>
      <SheetHeader class="px-5 pt-4 pb-0 pr-14 text-left">
        <SheetTitle class="sr-only">{{ editing ? '修改这笔' : '记一笔' }}</SheetTitle>
        <SheetDescription class="sr-only">填写金额与分类，然后保存到账簿</SheetDescription>

        <SegmentedControl v-model="kind" :options="KINDS" label="记账类型" id-prefix="txn" />

        <button
          v-if="!editing"
          type="button"
          class="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-dashed border-rule bg-paper-sunk px-3 py-2 text-[0.8125rem] text-ink-soft transition-colors hover:border-ink hover:text-ink active:bg-rule-soft"
          @click="openOcrFromSheet"
        >
          <ScanLine :size="14" :stroke-width="2" aria-hidden="true" />
          <span>上传 / 粘贴账单截图识图记账</span>
        </button>
      </SheetHeader>

      <!-- 分录行：事由在左，金额在右-->
      <div class="px-5 pt-1">
        <div class="flex items-baseline justify-between gap-4">
          <!-- 支出 / 收入：选分类 -->
          <button
            v-if="kind !== 'transfer'"
            type="button"
            class="flex min-w-0 items-baseline gap-1 pb-1.5 text-left"
            @click="categoryPickerOpen = true"
          >
            <span
              class="truncate text-[1rem]"
              :class="categoryPath ? 'text-ink' : 'text-ink-faint'"
            >
              {{ categoryPath ?? '选择分类' }}
            </span>
            <ChevronRight
              :size="14"
              :stroke-width="2"
              class="shrink-0 text-ink-faint"
              aria-hidden="true"
            />
          </button>

          <!-- 转账：上方选转入，下方仅保留转出与日期，与收支共用相同版面。 -->
          <button
            v-else
            type="button"
            class="flex min-w-0 items-baseline gap-1 pb-1.5 text-left"
            :aria-label="`转入账户：${toAccountName ?? '未选择'}`"
            @click="transferPickerOpen = true"
          >
            <span class="truncate text-[1rem]" :class="toAccountName ? 'text-ink' : 'text-ink-faint'">
              {{ toAccountName ?? '选择转入账户' }}
            </span>
            <ChevronRight
              :size="14"
              :stroke-width="2"
              class="shrink-0 text-ink-faint"
              aria-hidden="true"
            />
          </button>

          <span
            v-amount-change="amountDisplay"
            class="num shrink-0 text-[2rem] leading-none font-medium tracking-tight"
            :class="amountEmpty ? 'text-ink-faint' : 'text-ink'"
            aria-live="polite"
            :aria-label="`金额 ${amountDisplay} 元`"
          >
            {{ amountDisplay }}
          </span>
        </div>

        <div class="perf mt-3"></div>

        <input
          v-model="note"
          type="text"
          maxlength="200"
          placeholder="备注"
          aria-label="备注"
          class="w-full bg-transparent py-2.5 text-base text-ink placeholder:text-ink-faint focus-visible:shadow-[inset_0_-2px_0_var(--ink)] focus-visible:outline-none"
          @keydown.enter="save"
        />
      </div>

      <!-- 字段：标签在上、值在下-->
      <div class="grid grid-cols-2 border-t border-rule-soft">
        <button
          type="button"
          class="border-r border-rule-soft px-5 py-2.5 text-left transition-colors active:bg-paper-sunk"
          @click="accountPickerOpen = true"
        >
          <span class="receipt-label block">
            {{ kind === 'transfer' ? '转出' : '账户' }}
          </span>
          <span
            class="mt-1 block truncate text-[0.9375rem] leading-snug"
            :class="accountName ? 'text-ink' : 'text-ink-faint'"
          >
            {{ accountName ?? '未选择' }}
          </span>
        </button>

        <div class="px-5 py-2.5">
          <span class="receipt-label block">日期</span>
          <div class="mt-1">
            <DateField v-model="occurredOn" />
          </div>
        </div>
      </div>

      <!-- 收银机键盘-->
      <NumberPad @input="onPadInput" />

      <!-- 提交：黑块白字-->
      <div class="flex items-center gap-2 border-t border-ink px-5 py-3">
        <Button
          v-if="editing"
          variant="outline"
          size="lg"
          class="shrink-0"
          :disabled="saving"
          @click="cancelEditMode"
        >
          取消
        </Button>

        <Button class="flex-1" size="lg" :disabled="saveDisabled" @click="save">
          {{ saving ? '正在保存' : editing ? '保存修改' : '记下这笔' }}
        </Button>
      </div>
      </template>
    </SheetContent>
  </Sheet>

  <CategoryPicker
    v-model:open="categoryPickerOpen"
    :kind="kind === 'income' ? 'income' : 'expense'"
    :selected-id="categoryId"
    @select="categoryId = $event"
  />

  <AccountPicker
    v-model:open="accountPickerOpen"
    :title="kind === 'transfer' ? '选择转出账户' : '选择账户'"
    :selected-id="accountId"
    :exclude-id="kind === 'transfer' ? toAccountId : null"
    @select="kind === 'transfer' ? onTransferOutPicked($event) : (accountId = $event)"
  />

  <AccountPicker
    v-model:open="transferPickerOpen"
    title="选择转入账户"
    :selected-id="toAccountId"
    :exclude-id="accountId"
    @select="onTransferInPicked"
  />

  <Dialog v-model:open="confirmingDelete">
    <DialogContent class="max-w-[20rem]">
      <DialogHeader>
        <DialogTitle class="font-mono font-medium">删除这一笔？</DialogTitle>
        <DialogDescription class="text-[0.875rem] leading-relaxed text-ink-soft">
          删除后不可恢复，相关账户的余额会随之调整。
        </DialogDescription>
      </DialogHeader>
      <DialogFooter class="flex-row justify-end gap-2">
        <Button variant="outline" @click="confirmingDelete = false">取消</Button>
        <Button variant="destructive" :disabled="saving" @click="remove">删除</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog v-model:open="blockedDialogOpen">
    <DialogContent class="max-w-[20rem]">
      <DialogHeader>
        <DialogTitle class="font-mono font-medium">还不能保存</DialogTitle>
        <DialogDescription class="text-[0.875rem] leading-relaxed text-ink-soft">
          {{ blockedReason }}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter class="flex-row justify-end">
        <Button @click="blockedDialogOpen = false">知道了</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Teleport to="body">
    <div
      v-if="receiptZoomOpen && editing?.receiptImageKey"
      class="pointer-events-auto fixed inset-0 z-[200] flex items-center justify-center bg-black/92 p-3"
      role="dialog"
      aria-modal="true"
      aria-label="放大查看账单原图"
      @pointerdown.stop
      @click.stop.prevent="receiptZoomOpen = false"
    >
      <button
        type="button"
        class="pointer-events-auto fixed top-[max(1rem,env(safe-area-inset-top))] right-4 z-[201] flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition-colors hover:bg-white/25"
        aria-label="关闭大图"
        @pointerdown.stop
        @click.stop.prevent="receiptZoomOpen = false"
      >
        <X :size="20" :stroke-width="2" aria-hidden="true" />
      </button>
      <img
        :src="`/api/transactions/${editing.id}/receipt`"
        alt="账单原图"
        decoding="async"
        class="max-h-full max-w-full cursor-zoom-out rounded object-contain select-none"
      />
      <span class="pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-[0.75rem] leading-none text-white/90">
        轻点任意处还原
      </span>
    </div>
  </Teleport>
</template>
