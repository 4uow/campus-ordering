import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import MenuPage from './pages/MenuPage.vue'
import OrdersPage from './pages/OrdersPage.vue'
import KitchenPage from './pages/KitchenPage.vue'
import './style.css'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', alias: '/menu', name: 'menu', component: MenuPage },
    { path: '/orders', component: OrdersPage },
    { path: '/orders/:id(\\d+)', component: OrdersPage },
    { path: '/kitchen', component: KitchenPage },
    { path: '/:pathMatch(.*)*', redirect: '/menu' },
  ],
  scrollBehavior: () => ({ top: 0 }),
})
createApp(App).use(createPinia()).use(router).mount('#app')
