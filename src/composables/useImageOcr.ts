/** 全局识图记账弹窗状态管理，供「记一笔」、流水页按钮及 Android 分享接收共同调用。 */
import { ref } from 'vue'

const open = ref(false)
const pendingFile = ref<File | null>(null)

export function openImageOcr(): void {
  pendingFile.value = null
  open.value = true
}

export function openImageOcrWithFile(file: File): void {
  pendingFile.value = file
  open.value = true
}

export function consumePendingFile(): File | null {
  const file = pendingFile.value
  pendingFile.value = null
  return file
}

export function useImageOcr() {
  return {
    open,
    pendingFile,
    openImageOcr,
    openImageOcrWithFile,
    consumePendingFile,
  }
}
