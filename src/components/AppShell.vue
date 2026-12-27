<script setup lang="ts">
/** 应用布局：手机端保持 400px 单栏 + 底部导航，桌面端（>=1024px）切换为左侧导航 + 宽屏看板。 */
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import AppNav from '@/components/AppNav.vue'
import TxnSheet from '@/components/TxnSheet.vue'
import ImageOcrModal from '@/components/ImageOcrModal.vue'
import OfflineStatus from '@/components/OfflineStatus.vue'
import { openTxnSheet } from '@/composables/useTxnSheet'

const route = useRoute()
const pageOffset = ref(24)
const pages = ['overview', 'ledger', 'stats', 'settings']
watch(() => route.name, (next, previous) => {
  const to = pages.indexOf(String(next))
  const from = pages.indexOf(String(previous))
  pageOffset.value = to >= 0 && from >= 0 && to < from ? -24 : 24
})

function hideLeavingPage(element: Element): void {
  element.setAttribute('inert', '')
  element.setAttribute('aria-hidden', 'true')
}

function restorePage(element: Element): void {
  element.removeAttribute('inert')
  element.removeAttribute('aria-hidden')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
    return
  }
  if (event.key.toLowerCase() === 'n') {
    event.preventDefault()
    openTxnSheet()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <!-- 背景由 body 伪元素绘制，外壳保持透明。 -->
  <div class="min-h-dvh pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:pl-[220px]">
    <OfflineStatus />
    <main
      class="route-stage mx-auto w-full max-w-[25rem] pb-[calc(3.5rem+1.5rem+env(safe-area-inset-bottom))] lg:max-w-[70rem] lg:px-6 lg:py-4 lg:pb-10"
      :style="{ '--page-offset': `${pageOffset}px` }"
    >
      <RouterView v-slot="{ Component, route: currentRoute }">
        <Transition name="route-page" @before-leave="hideLeavingPage" @leave-cancelled="restorePage">
          <component :is="Component" :key="currentRoute.name" />
        </Transition>
      </RouterView>
    </main>
    <AppNav />

    <!-- 记账面板常驻，切页时保留输入。 -->
    <TxnSheet />
    <!-- 全局识图记账弹窗（同时接管 Android 分享图片） -->
    <ImageOcrModal />
  </div>
</template>
