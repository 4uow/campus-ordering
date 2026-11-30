<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Utensils, ReceiptText, PanelsTopLeft, ArrowUpRight } from 'lucide-vue-next'
import { api, message } from './api'
import { useCart } from './cart'
import type { Menu } from './types'

const cart = useCart()
const route = useRoute()
const router = useRouter()
const staff = computed(() => !!route.meta.staff)
const student = computed(() => route.name === 'menu' || route.path.startsWith('/orders'))
const ready = ref(false)
const logoutError = ref('')
async function logout() {
  try {
    await api('/session/kitchen', 'DELETE')
    logoutError.value = ''
    await router.replace('/kitchen/login')
  } catch (e) {
    logoutError.value = message(e)
  }
}
const error = ref('')
async function start() {
  error.value = ''
  try {
    const [user, menu] = await Promise.all([
      api<{ id: string }>('/session/student', 'POST'),
      api<Menu>('/menu'),
    ])
    cart.init(user.id, menu.dishes)
    ready.value = true
  } catch (e) {
    error.value = message(e)
  }
}
watch(
  student,
  (active) => {
    if (active && !ready.value) void start()
  },
  { immediate: true },
)
</script>
<template>
  <header class="topbar">
    <div class="shell header-inner">
      <RouterLink class="brand" to="/"
        ><img src="/bowl.svg" width="42" height="42" alt="" /><span>禾间食堂</span></RouterLink
      >
      <nav v-if="student" aria-label="学生导航">
        <RouterLink to="/menu" :class="{ active: route.name === 'menu' }">
          <Utensils />学生点单
        </RouterLink>
        <RouterLink to="/orders" :class="{ active: route.path.startsWith('/orders') }">
          <ReceiptText />我的订单
        </RouterLink>
      </nav>
      <nav v-if="staff" aria-label="档口导航">
        <RouterLink to="/kitchen" :class="{ active: route.path === '/kitchen' }">取餐看板</RouterLink>
        <RouterLink to="/kitchen/supply" :class="{ active: route.path === '/kitchen/supply' }"
          >菜品与时段</RouterLink
        >
      </nav>
      <button v-if="staff" class="kitchen-link" @click="logout">退出档口</button>
      <RouterLink v-else-if="student" class="kitchen-link" to="/kitchen">
        <PanelsTopLeft />档口接单<ArrowUpRight class="arrow"/>
      </RouterLink>
    </div>
  </header>
  <main class="shell">
    <p v-if="logoutError && staff" class="notice" role="alert">{{ logoutError }}</p>
    <RouterView v-if="!student || ready" :key="route.path" />
    <div v-else class="empty-page" role="status">
      <p>{{ error || '正在准备菜单…' }}</p>
      <button v-if="error" class="outline" @click="start">重新连接</button>
    </div>
  </main>
</template>
