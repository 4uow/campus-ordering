<script setup lang="ts">
import { ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ArrowRight, LockKeyhole } from 'lucide-vue-next'
import { api, message } from '../api'
const router = useRouter()
const route = useRoute()
const password = ref('')
const error = ref('')
const busy = ref(false)
async function login() {
  error.value = ''
  busy.value = true
  try {
    await api('/session/kitchen', 'POST', { password: password.value })
    await router.replace(route.query.next === '/kitchen/supply' ? '/kitchen/supply' : '/kitchen')
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="login-card">
    <div class="auth-icon"><LockKeyhole /></div>
    <h1>档口登录</h1>
    <p class="muted">输入档口口令，进入接单与菜品管理工作台。</p>
    <form @submit.prevent="login">
      <label for="staff-password">档口口令</label>
      <input
        id="staff-password"
        v-model="password"
        type="password"
        autocomplete="current-password"
        required
      />
      <p v-if="error" class="notice" role="alert">{{ error }}</p>
      <button class="primary wide" :disabled="busy">
        {{ busy ? '正在登录…' : '进入工作台' }}<ArrowRight :size="16" />
      </button>
    </form>
    <RouterLink class="back" to="/menu">返回学生点单</RouterLink>
  </section>
</template>
