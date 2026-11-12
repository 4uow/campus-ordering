<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Clock3, ArrowRight, RefreshCw } from 'lucide-vue-next'
import { api, ApiError, message } from '../api'
import { useCart } from '../cart'
import { day, money, time, type Menu, type Order } from '../types'
import Sheet from './Sheet.vue'
const cart = useCart()
const router = useRouter()
const emit = defineEmits<{ close: [] }>()
const slots = ref<string[]>([])
const chosen = ref('')
const busy = ref(false)
const error = ref('')
async function loadSlots() {
  try {
    slots.value = (await api<Menu>('/menu')).slots
    chosen.value = slots.value[0]
  } catch (e) {
    error.value = message(e)
  }
}
async function confirm(lookup = false) {
  if (busy.value) return
  if (!cart.pending) cart.begin(chosen.value)
  const request = cart.pending!
  busy.value = true
  error.value = ''
  try {
    const order = lookup
      ? await api<Order | null>('/orders/submissions/' + request.submissionId)
      : await api<Order>('/orders', 'POST', request)
    if (!order) {
      error.value = '暂未查到这笔订单。可以用原编号重新提交。'
      return
    }
    cart.finish(request.submissionId)
    await router.push('/orders/' + order.id)
  } catch (e) {
    if (e instanceof ApiError && e.status === 422) {
      cart.pending = null
      await loadSlots()
      error.value = e.message
    } else {
      error.value = message(e) + ' 你的餐袋和提交编号已保留。'
    }
  } finally {
    busy.value = false
  }
}
onMounted(() => (cart.pending ? confirm(true) : loadSlots()))
</script>
<template>
  <Sheet :title="cart.pending ? '正在确认订单' : '确认预点单'" @close="emit('close')">
    <div v-for="item in cart.items" :key="item.dishId + item.variantId" class="summary-line">
      <div>
        <b>{{ item.dish.name }}</b
        ><small>{{ item.variant.name }} × {{ item.quantity }}</small>
      </div>
      <strong>¥{{ money(item.price * item.quantity) }}</strong>
    </div>
    <div class="total-line checkout-total">
      <span>合计</span><b>¥{{ money(cart.total) }}</b>
    </div>
    <template v-if="!cart.pending"
      ><h3 class="section-label"><Clock3 />选择取餐时段</h3>
      <div class="slot-grid">
        <button
          v-for="slot in slots"
          :key="slot"
          :class="{ selected: chosen === slot }"
          :aria-pressed="chosen === slot"
          @click="chosen = slot"
        >
          {{ day(slot) }} {{ time(slot) }}
        </button>
      </div></template
    >
    <p v-if="error" class="notice" role="status">{{ error }}</p>
    <div v-if="cart.pending" class="actions">
      <button class="outline" :disabled="busy" @click="confirm(true)">
        <RefreshCw :size="16" />重新查询</button
      ><button class="primary" :disabled="busy" @click="confirm(false)">
        {{ busy ? '正在确认…' : '用原编号重试' }}
      </button>
    </div>
    <button v-else-if="!slots.length && error" class="outline" @click="loadSlots">重新获取时段</button>
    <button
      v-else
      class="primary wide"
      :disabled="!chosen || busy || !cart.count"
      @click="confirm(false)"
    >
      提交订单<ArrowRight :size="17" />
    </button>
  </Sheet>
</template>
