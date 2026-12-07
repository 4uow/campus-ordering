<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Clock3, ArrowRight, RefreshCw } from 'lucide-vue-next'
import { api, ApiError, message } from '../api'
import { useCart } from '../cart'
import { day, money, time, type Menu, type Order } from '../types'
import Sheet from './Sheet.vue'
const cart = useCart()
const router = useRouter()
const emit = defineEmits<{ close: [] }>()
const unavailable = computed(() => cart.items.filter((item) => item.dish.soldOut))
const selectionValid = computed(() =>
  cart.pickupSlots.some((slot) => slot.at === chosen.value && slot.remaining > 0),
)
function removeUnavailable() {
  for (const item of unavailable.value) cart.change(item.dish.id, item.variant.id, -item.quantity)
  error.value = ''
  if (!cart.count) emit('close')
}
const chosen = ref(cart.pending?.pickupAt || '')
const busy = ref(false)
const error = ref('')
function chooseSlot(at: string) {
  chosen.value = at
  error.value = ''
}
async function loadSlots() {
  try {
    cart.setMenu(await api<Menu>('/menu'))
    if (!chosen.value) chosen.value = cart.pickupSlots.find((slot) => slot.remaining > 0)?.at || ''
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
    if (e instanceof ApiError && (e.status === 422 || e.status === 409)) {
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
watch(selectionValid, (valid) => {
  if (!valid && chosen.value && !cart.pending) error.value = '原取餐时段已不可用，请选择其他时段。'
})
onMounted(() => (cart.pending ? confirm(true) : loadSlots()))
</script>
<template>
  <Sheet :title="cart.pending ? '正在确认订单' : '确认预点单'" @close="emit('close')">
    <div v-for="item in cart.items" :key="item.dish.id + item.variant.id" class="summary-line">
      <div>
        <b>{{ item.dish.name }}</b
        ><small
          >{{ item.variant.name }} × {{ item.quantity }}
          <b v-if="item.dish.soldOut && !cart.pending" class="sold-tag">已售罄</b></small
        >
      </div>
      <strong>¥{{ money(item.price * item.quantity) }}</strong>
    </div>
    <button v-if="unavailable.length && !cart.pending" class="outline" @click="removeUnavailable">
      移除售罄菜品
    </button>
    <div class="total-line checkout-total">
      <span>合计</span><b>¥{{ money(cart.total) }}</b>
    </div>
    <template v-if="!cart.pending"
      ><h3 class="section-label"><Clock3 />选择取餐时段</h3>
      <div class="slot-grid">
        <button
          v-for="slot in cart.pickupSlots"
          :key="slot.at"
          :disabled="slot.remaining === 0"
          :class="{ selected: chosen === slot.at && slot.remaining > 0 }"
          :aria-pressed="chosen === slot.at && slot.remaining > 0"
          @click="chooseSlot(slot.at)"
        >
          {{ day(slot.at) }} {{ time(slot.at) }} ·
          {{ slot.remaining ? '余 ' + slot.remaining + ' 单' : '已约满' }}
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
    <button v-else-if="!cart.pickupSlots.length && error" class="outline" @click="loadSlots">
      重新获取时段
    </button>
    <button
      v-else
      class="primary wide"
      :disabled="!selectionValid || busy || !cart.count || !!unavailable.length"
      @click="confirm(false)"
    >
      提交订单<ArrowRight :size="17" />
    </button>
  </Sheet>
</template>
