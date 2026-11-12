import { onMounted, onUnmounted, ref } from 'vue'
import { message } from './api'

// 常规轮询等待上一轮结束；手动刷新优先，迟到的旧结果不再显示。
export function usePolling<T>(load: () => Promise<T>) {
  const data = ref<T>()
  const error = ref('')
  let active = true
  let timer = 0
  let version = 0
  let fetching = false
  async function refresh(force = false) {
    if (document.hidden || (fetching && !force)) return
    const current = ++version
    fetching = true
    try {
      const result = await load()
      if (active && current === version) {
        data.value = result
        error.value = ''
      }
    } catch (e) {
      if (active && current === version) error.value = message(e)
    } finally {
      if (current === version) fetching = false
    }
  }
  const visible = () => {
    if (!document.hidden) void refresh(true)
  }
  onMounted(() => {
    void refresh()
    timer = window.setInterval(() => void refresh(), 3000)
    document.addEventListener('visibilitychange', visible)
  })
  onUnmounted(() => {
    active = false
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', visible)
  })
  return { data, error, refresh }
}
