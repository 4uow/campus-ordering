<script setup lang="ts">
import { ref } from 'vue'
import Sheet from '../components/Sheet.vue'
import { api, ApiError, message } from '../api'
import { usePolling } from '../poll'
import { money, time, day, stageNames, type Dish, type Menu, type Impact } from '../types'
const { data, error, refresh } = usePolling<Menu>(() => api<Menu>('/kitchen/menu'))
const saving = ref(new Set<string>())
const notice = ref('')
const review = ref<{ dish: Dish; impact: Impact }>()
const changed = ref('')
const related = ref<Dish>()
async function toggle(dish: Dish) {
  notice.value = ''
  changed.value = ''
  if (dish.soldOut) return saveSupply(dish, false)
  saving.value.add(dish.id)
  try {
    const impact = await api<Impact>('/kitchen/menu/' + dish.id + '/impact')
    review.value = { dish, impact }
  } catch (e) {
    notice.value = message(e)
  } finally {
    saving.value.delete(dish.id)
  }
}
async function saveSupply(dish: Dish, soldOut: boolean, version?: string) {
  saving.value.add(dish.id)
  notice.value = ''
  try {
    data.value = await api<Menu>('/kitchen/menu/' + dish.id, 'PATCH', { soldOut, version })
    related.value = soldOut && review.value?.impact.lines.length ? dish : undefined
    notice.value = soldOut ? dish.name + '已停止接新单。' : dish.name + '已恢复供应。'
    review.value = undefined
  } catch (e) {
    if (e instanceof ApiError && e.details.impact) review.value = { dish, impact: e.details.impact }
    if (review.value) changed.value = message(e)
    else notice.value = message(e)
  }
  await refresh(true)
  saving.value.delete(dish.id)
}
</script>
<template>
  <section class="inner-page">
    <div class="page-title"><h1>菜品与时段</h1></div>
    <p v-if="notice || error" class="notice" role="status">
      {{ notice || error }}
      <RouterLink v-if="related" class="text-btn" :to="{ path: '/kitchen', query: { dish: related.id } }"
        >查看相关订单 →</RouterLink
      >
    </p>
    <p v-if="!data && !error" class="muted">正在读取供应情况…</p>
    <template v-if="data">
      <h2 class="supply-heading">预约取餐时段</h2>
      <div class="slot-overview">
        <article v-for="slot in data.pickupSlots" :key="slot.at">
          <small>{{ day(slot.at) }}</small
          ><strong>{{ time(slot.at) }}</strong>
          <progress
            :value="slot.capacity - slot.remaining"
            :max="slot.capacity"
            aria-label="已预约订单比例"
          />
          <span>已约 {{ slot.capacity - slot.remaining }} / {{ slot.capacity }} 单</span>
        </article>
      </div>
      <h2 class="supply-heading">菜品供应</h2>
      <div class="supply-list">
        <article v-for="dish in data.dishes" :key="dish.id">
          <img :src="dish.image" :alt="dish.name" />
          <div>
            <strong>{{ dish.name }}</strong
            ><small>{{ dish.category }} · ¥{{ money(dish.price) }} 起</small>
            <RouterLink
              v-if="dish.soldOut"
              class="text-btn dish-orders-link"
              :to="{ path: '/kitchen', query: { dish: dish.id } }"
              >相关订单</RouterLink
            >
          </div>
          <span class="status" :class="dish.soldOut ? 'waiting' : 'ready'">{{
            dish.soldOut ? '已售罄' : '供应中'
          }}</span>
          <button class="outline" :disabled="saving.has(dish.id)" @click="toggle(dish)">
            {{ dish.soldOut ? '恢复供应' : '标记售罄' }}
          </button>
        </article>
      </div>
    </template>
    <Sheet v-if="review" :title="'标记售罄 · ' + review.dish.name" @close="review = undefined">
      <p class="muted">确认后停止接新单，已留好餐的订单照常制作。</p>
      <h3 class="section-label">
        待出餐 {{ review.impact.lines.reduce((n, l) => n + l.quantity, 0) }} 份
      </h3>
      <div v-for="line in review.impact.lines" :key="line.id" class="summary-line">
        <div>
          <b>{{ line.number }} · {{ stageNames[line.status] }}</b
          ><small>{{ day(line.pickupAt) }} {{ time(line.pickupAt) }} 取餐</small>
        </div>
        <span>{{ line.variant }} × {{ line.quantity }}</span>
      </div>
      <p v-if="changed" class="notice" role="alert">{{ changed }}</p>
      <div class="actions">
        <button class="outline" @click="review = undefined">返回</button
        ><button
          class="primary"
          :disabled="saving.has(review.dish.id)"
          @click="saveSupply(review.dish, true, review.impact.version)"
        >
          确认售罄
        </button>
      </div>
    </Sheet>
  </section>
</template>
