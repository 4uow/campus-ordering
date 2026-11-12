<script setup lang="ts">
import { ref, computed } from 'vue'
import { ArrowRight, Clock3, ClipboardList, Radio, PanelsTopLeft } from 'lucide-vue-next'
import { api, message } from '../api'
import { usePolling } from '../poll'
import { stages, stageNames, day, time, type Order, type Stage } from '../types'
const entered = ref(false)
const filter = ref<'active' | 'completed'>('active')
const busy = ref<number[]>([])
const notice = ref('')
const { data, error, refresh } = usePolling<Order[]>(async () => {
  if (!entered.value) {
    await api('/session/kitchen', 'POST')
    entered.value = true
  }
  return api<Order[]>('/kitchen/orders')
})
const columns = computed(() =>
  filter.value === 'active' ? stages.slice(0, 3) : (['completed'] as Stage[]),
)
const actions: Record<string, string> = { waiting: '接单', cooking: '通知取餐', ready: '完成取餐' }
function orders(stage: Stage) {
  return (data.value || []).filter((o) => o.status === stage)
}
async function advance(order: Order) {
  busy.value.push(order.id)
  notice.value = ''
  try {
    await api('/kitchen/orders/' + order.id, 'PATCH', { from: order.status })
  } catch (e) {
    notice.value = message(e)
  }
  await refresh(true)
  busy.value = busy.value.filter((id) => id !== order.id)
}
</script>
<template>
  <section class="inner-page">
    <div class="page-title">
      <div>
        <div class="eyeline"><PanelsTopLeft :size="16" />档口工作台</div>
        <h1>取餐看板</h1>
      </div>
      <span class="live"><Radio :size="15" />{{ error ? '等待连接' : '每 3 秒更新' }}</span>
    </div>
    <div class="filters">
      <button :class="{ selected: filter === 'active' }" @click="filter = 'active'">进行中</button
      ><button :class="{ selected: filter === 'completed' }" @click="filter = 'completed'">
        已取餐
      </button>
    </div>
    <p v-if="error || notice" class="notice" role="status">
      {{ error || notice }} <button v-if="error" class="text-btn" @click="refresh(true)">重试</button>
    </p>
    <div class="board">
      <section v-for="stage in columns" :key="stage" class="lane">
        <h2>
          <span class="dot" :class="stage"></span>{{ stageNames[stage] }}
          <small>{{ orders(stage).length }}</small>
        </h2>
        <div v-if="!orders(stage).length" class="lane-empty">
          <ClipboardList :size="24" />{{ data ? '暂无' + stageNames[stage] + '订单' : '正在读取订单…' }}
        </div>
        <article v-for="order in orders(stage)" :key="order.id" class="k-ticket">
          <div class="k-ticket-head">
            <h3>{{ order.number }}</h3>
            <small>{{ day(order.createdAt) }} {{ time(order.createdAt) }} 下单</small>
          </div>
          <p class="time-line">
            <Clock3 :size="15" />{{ day(order.pickupAt) }} {{ time(order.pickupAt) }} 取餐
          </p>
          <div v-for="item in order.items" :key="item.dish + item.variant" class="k-row">
            <div>
              <b>{{ item.dish }}</b
              ><small>{{ item.variant }}</small>
            </div>
            <strong>× {{ item.quantity }}</strong>
          </div>
          <button
            v-if="stage !== 'completed'"
            class="primary wide"
            :disabled="busy.includes(order.id)"
            @click="advance(order)"
          >
            {{ actions[stage] }}<ArrowRight :size="16" />
          </button>
        </article>
      </section>
    </div>
  </section>
</template>
