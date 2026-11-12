<script setup lang="ts">
import { useRoute } from 'vue-router'
import Sheet from '../components/Sheet.vue'
import { ref, computed } from 'vue'
import { ArrowRight, Clock3, ClipboardList, Radio, PanelsTopLeft } from 'lucide-vue-next'
import { api, message } from '../api'
import { usePolling } from '../poll'
import { stages, stageNames, day, time, type Order, type Stage, type OrderItem } from '../types'
const route = useRoute()
const filter = ref<'active' | 'completed' | 'cancelled'>('active')
const report = ref<{ order: Order; line: OrderItem }>()
async function notifyStudent() {
  if (!report.value) return
  const { order, line } = report.value
  busy.value.push(order.id)
  notice.value = ''
  try {
    await api('/kitchen/orders/' + order.id + '/shortage', 'POST', {
      lineId: line.id,
      revision: order.revision,
      from: order.status,
    })
  } catch (e) {
    notice.value = message(e)
  }
  report.value = undefined
  await refresh(true)
  busy.value = busy.value.filter((id) => id !== order.id)
}
const hasRemaining = computed(() =>
  report.value?.order.items.some((i) => i.id !== report.value?.line.id && i.state === 'active'),
)
const busy = ref<number[]>([])
const notice = ref('')
const { data, error, refresh } = usePolling<Order[]>(() => api<Order[]>('/kitchen/orders'))
const columns = computed(() =>
  filter.value === 'active' ? stages.slice(0, 3) : ([filter.value] as Stage[]),
)
const actions: Record<string, string> = { waiting: '接单', cooking: '通知取餐', ready: '完成取餐' }
function orders(stage: Stage) {
  return (data.value || []).filter(
    (o) =>
      o.status === stage &&
      (!route.query.dish ||
        o.items.some(
          (i) => i.dishId === route.query.dish && (i.state === 'active' || i.state === 'missing'),
        )),
  )
}
async function advance(order: Order) {
  busy.value.push(order.id)
  notice.value = ''
  try {
    await api('/kitchen/orders/' + order.id, 'PATCH', { from: order.status, revision: order.revision })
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
      ><button :class="{ selected: filter === 'completed' }" @click="filter = 'completed'">已取餐</button
      ><button :class="{ selected: filter === 'cancelled' }" @click="filter = 'cancelled'">
        已取消
      </button>
    </div>
    <RouterLink v-if="route.query.dish" to="/kitchen" class="back"
      >正在查看相关订单 · 显示全部</RouterLink
    >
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
          <div v-for="item in order.items" :key="item.id" class="k-row">
            <div>
              <b>{{ item.dish }}</b
              ><small>{{ item.variant }}</small>
              <small v-if="item.state === 'missing'" class="short-label">缺货 · 待学生确认</small>
              <small v-else-if="item.state === 'removed'">因缺货取消</small>
              <small v-else-if="item.state === 'void'">随整单取消</small>
              <button
                v-if="item.soldOut && item.state === 'active' && ['waiting', 'cooking'].includes(stage)"
                class="text-btn"
                @click="report = { order, line: item }"
              >
                通知缺货
              </button>
            </div>
            <strong>× {{ item.quantity }}</strong>
          </div>
          <button
            v-if="stage !== 'completed' && stage !== 'cancelled'"
            class="primary wide"
            :disabled="busy.includes(order.id) || order.pendingShortage"
            @click="advance(order)"
          >
            {{ order.pendingShortage ? '待学生确认' : actions[stage] }}<ArrowRight :size="16" />
          </button>
        </article>
      </section>
    </div>
    <Sheet v-if="report" title="通知订单缺货" @close="report = undefined">
      <p>
        <b>{{ report.order.number }} · {{ report.line.dish }}</b>
      </p>
      <p class="muted">{{ report.line.variant }} × {{ report.line.quantity }}</p>
      <p class="notice">
        {{
          hasRemaining
            ? '学生将选择保留剩余餐品或取消整单，确认前暂停出餐。'
            : '这笔订单已没有其他可制作餐品，确认后将取消整单并释放预约名额。'
        }}
      </p>
      <div class="actions">
        <button class="outline" @click="report = undefined">返回</button
        ><button class="primary" :disabled="busy.includes(report.order.id)" @click="notifyStudent">
          确认通知
        </button>
      </div>
    </Sheet>
  </section>
</template>
