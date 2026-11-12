<script setup lang="ts">
import { useRoute } from 'vue-router'
import { ref } from 'vue'
import { ArrowLeft, ArrowRight, Clock3, ReceiptText, Check } from 'lucide-vue-next'
import { api, message } from '../api'
import { usePolling } from '../poll'
import { stages, stageNames, day, time, money, type Order } from '../types'
const route = useRoute()
const detail = Boolean(route.params.id)
const studentStageNames = { ...stageNames, completed: '已完成' }
const pickupLabels = { waiting: '等待出餐', cooking: '等待出餐', ready: '确认取餐', completed: '已完成' }
const confirming = ref(new Set<number>())
const pickupErrors = ref<Record<number, string>>({})
const {
  data: orders,
  error,
  refresh,
} = usePolling<Order[]>(async () =>
  detail ? [await api<Order>('/orders/' + route.params.id)] : api<Order[]>('/orders'),
)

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
        <span class="status" :class="order.status">{{ studentStageNames[order.status] }}</span>
      </div>
      <div v-if="detail" class="progress">
        <div
          v-for="(stage, i) in stages"
          :key="stage"
          :class="{ done: i <= stages.indexOf(order.status) }"
        >
          <i><Check :size="12" /></i>{{ studentStageNames[stage] }}
        </div>
      </div>
      <p class="time-line">
        <Clock3 :size="16" />预约取餐 · {{ day(order.pickupAt) }} {{ time(order.pickupAt) }}
      </p>
      <div v-for="item in order.items" :key="item.dish + item.variant" class="summary-line">
        <div>
          <b>{{ item.dish }}</b
          ><small>{{ item.variant }} × {{ item.quantity }}</small>
        </div>
        <strong>¥{{ money(item.price * item.quantity) }}</strong>
      </div>
      <div class="total-line checkout-total">
        <span>合计</span><b>¥{{ money(order.total) }}</b>
      </div>
      <button
        class="primary wide"
        :disabled="order.status !== 'ready' || confirming.has(order.id)"
        @click="confirmPickup(order)"
      >
        {{ confirming.has(order.id) && order.status === 'ready' ? '确认中…' : pickupLabels[order.status] }}
      </button>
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
