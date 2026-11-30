import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import MenuPage from './pages/MenuPage.vue'
import OrdersPage from './pages/OrdersPage.vue'
import KitchenPage from './pages/KitchenPage.vue'
import EntryPage from './pages/EntryPage.vue'
import StaffLogin from './pages/StaffLogin.vue'
import SupplyPage from './pages/SupplyPage.vue'
import { api } from './api'
import './style.css'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: EntryPage },
    { path: '/menu', name: 'menu', component: MenuPage },
    { path: '/orders', component: OrdersPage },
    { path: '/orders/:id(\\d+)', component: OrdersPage },
    { path: '/kitchen/login', component: StaffLogin },
    { path: '/kitchen', component: KitchenPage, meta: { staff: true } },
    { path: '/kitchen/supply', component: SupplyPage, meta: { staff: true } },
    { path: '/:pathMatch(.*)*', redirect: '/menu' },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

router.beforeEach(async (to) => {
  if (!to.meta.staff) return
  const login = { path: '/kitchen/login', query: { next: to.path } }
  try {
    const { signedIn } = await api<{ signedIn: boolean }>('/session/kitchen')
    if (!signedIn) return login
  } catch {
    return login
  }
})

window.addEventListener('staff-session-ended', () => {
  const current = router.currentRoute.value
  if (current.meta.staff) void router.replace({ path: '/kitchen/login', query: { next: current.path } })
})

createApp(App).use(createPinia()).use(router).mount('#app')
