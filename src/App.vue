<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { Utensils, ReceiptText, PanelsTopLeft, ArrowUpRight } from 'lucide-vue-next'
import { api, message } from './api'
import { useCart } from './cart'
import type { Menu } from './types'

const cart = useCart()
const route = useRoute()
const ready = ref(false)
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
onMounted(start)
</script>
<template>
  <header class="topbar">
    <div class="shell header-inner">
      <RouterLink class="brand" to="/"
        ><img src="/bowl.svg" width="42" height="42" alt="" /><span>禾间食堂</span></RouterLink
      >
      <nav aria-label="主导航">
        <RouterLink to="/menu" :class="{ active: route.name === 'menu' }"
          ><Utensils />学生点单</RouterLink
        ><RouterLink to="/orders" :class="{ active: route.path.startsWith('/orders') }"
          ><ReceiptText />我的订单</RouterLink
        >
      </nav>
      <RouterLink class="kitchen-link" to="/kitchen"
        ><PanelsTopLeft />档口接单<ArrowUpRight class="arrow"
      /></RouterLink>
    </div>
  </header>
  <main class="shell">
    <RouterView v-if="ready" :key="route.path" />
    <div v-else class="empty-page" role="status">
      <p>{{ error || '正在准备菜单…' }}</p>
      <button v-if="error" class="outline" @click="start">重新连接</button>
    </div>
  </main>
</template>
