<script setup lang="ts">
import { useRoute } from 'vue-router'
import { ref } from 'vue'
import { ArrowLeft, ArrowRight, Clock3, ReceiptText, Check, CircleCheck, Hourglass } from 'lucide-vue-next'
import { api, message } from '../api'
import { usePolling } from '../poll'
import { stages, stageNames, day, time, money, type Order, type OrderItem } from '../types'
const route = useRoute()
const detail = Boolean(route.params.id)
const studentStageNames = { ...stageNames, completed: '已完成' }
const confirming = ref(new Set<number>())
const pickupErrors = ref<Record<number, string>>({})
const {
  data: orders,
  error,
  refresh,
} = usePolling<Order[]>(async () =>
  detail ? [await api<Order>('/orders/' + route.params.id)] : api<Order[]>('/orders'),
)

function remaining(items: OrderItem[]) {
  const active = items.filter((item) => item.state === 'active')
  const name = active.length === 1 ? active[0].dish : '剩余餐品'
  const amount = active.reduce((sum, item) => sum + item.price * item.quantity, 0)
  return '保留' + name + ' · ¥' + money(amount)
}
async function decide(order: Order, choice: 'keep' | 'cancel') {
  confirming.value.add(order.id)
  delete pickupErrors.value[order.id]
  try {
    await api('/orders/' + order.id + '/shortage', 'POST', { choice, revision: order.revision })
  } catch (e) {
    pickupErrors.value[order.id] = message(e)
  }
  await refresh(true)
  confirming.value.delete(order.id)
}
async function confirmPickup(order: Order) {
  confirming.value.add(order.id)
  delete pickupErrors.value[order.id]
  try {
    const updated = await api<Order>('/orders/' + order.id + '/pickup', 'PATCH')
    order.status = updated.status
  } catch (e) {
    pickupErrors.value[order.id] = message(e)
  } finally {
    await refresh(true)
    confirming.value.delete(order.id)
  }
}
</script>
<template>
  <section class="inner-page order-page">
    <RouterLink :to="detail ? '/orders' : '/menu'" class="back"
      ><ArrowLeft :size="16" />{{ detail ? '我的订单' : '返回菜单' }}</RouterLink
    >
    <div class="page-title">
      <h1>{{ detail ? '订单详情' : '我的订单' }}</h1>
      <RouterLink v-if="detail" to="/menu" class="outline">继续点单<ArrowRight :size="16" /></RouterLink>
    </div>
    <p v-if="error" class="notice" role="status">
      {{ error }} <button class="text-btn" @click="refresh(true)">重试</button>
    </p>
    <p v-if="!orders && !error" class="muted">正在查询订单…</p>
    <div v-if="orders && !orders.length" class="empty-page">
      <ReceiptText />
      <h2>还没有订单</h2>
      <RouterLink to="/menu" class="primary">去点单<ArrowRight :size="17" /></RouterLink>
    </div>
    <article v-for="order in orders" :key="order.id" class="ticket">
      <div class="ticket-top">
        <div>
          <small>取餐号</small>
          <h2>{{ order.number }}</h2>
        </div>
        <span class="status" :class="order.status">{{
          order.pendingShortage ? '待确认缺货' : studentStageNames[order.status]
        }}</span>
      </div>
      <div v-if="detail && order.status !== 'cancelled'" class="progress">
        <div
          v-for="(stage, i) in stages"
          :key="stage"
          :class="{ done: i <= stages.findIndex((s) => s === order.status) }"
        >
          <i><Check :size="12" /></i>{{ studentStageNames[stage] }}
        </div>
      </div>
      <p class="time-line">
        <Clock3 :size="16" />预约取餐 · {{ day(order.pickupAt) }} {{ time(order.pickupAt) }}
      </p>
      <div v-for="item in order.items" :key="item.id" class="summary-line">
        <div>
          <b>{{ item.dish }}</b
          ><small>{{ item.variant }} × {{ item.quantity }}</small>
          <small v-if="item.state === 'missing'" class="short-label">档口缺货 · 待确认</small>
          <small v-if="item.state === 'removed'">因缺货取消</small>
          <small v-if="item.state === 'void'">随整单取消</small>
        </div>
        <strong :class="{ 'cancelled-price': item.state === 'removed' || item.state === 'void' }"
          >¥{{ money(item.price * item.quantity) }}</strong
        >
      </div>
      <div class="total-line checkout-total">
        <span>合计</span><b>¥{{ money(order.total) }}</b>
      </div>
      <section v-if="order.pendingShortage" class="shortage-choice">
        <b>档口通知缺货</b>
        <p>
          {{
            order.items
              .filter((i) => i.state === 'missing')
              .map((i) => i.dish + '（' + i.variant + '）')
              .join('、')
          }}无法制作。你可以保留其他餐品，或取消整单。
        </p>
        <div class="actions">
          <button class="primary" :disabled="confirming.has(order.id)" @click="decide(order, 'keep')">
            {{ remaining(order.items) }}
          </button>
          <button class="outline" :disabled="confirming.has(order.id)" @click="decide(order, 'cancel')">
            取消整单
          </button>
        </div>
      </section>
      <div v-else-if="order.status === 'cancelled'" class="shortage-choice">
        <p>因餐品缺货，订单已取消。</p>
        <RouterLink to="/menu" class="outline">重新点餐</RouterLink>
      </div>
      <button
        v-else-if="order.status === 'ready'"
        class="primary wide"
        :disabled="confirming.has(order.id)"
        @click="confirmPickup(order)"
      >
        {{ confirming.has(order.id) ? '确认中…' : '确认取餐' }}
      </button>
      <p v-else-if="order.status === 'completed'" class="pickup-note pickup-complete">
        <CircleCheck :size="16" aria-hidden="true" />已完成
      </p>
      <p v-else class="pickup-note pickup-waiting">
        <Hourglass :size="16" aria-hidden="true" />等待出餐
      </p>
      <p v-if="pickupErrors[order.id] && order.status !== 'completed'" class="notice" role="status">
        {{ pickupErrors[order.id] }}
      </p>
      <div class="ticket-foot">
        <small>{{ day(order.createdAt) }} {{ time(order.createdAt) }} 下单</small
        ><RouterLink v-if="!detail" :to="'/orders/' + order.id" class="text-btn">查看详情 →</RouterLink>
      </div>
    </article>
  </section>
</template>
