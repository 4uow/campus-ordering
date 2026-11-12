<script setup lang="ts">
import { ref } from 'vue'
import { api, message } from '../api'
import { usePolling } from '../poll'
import { money, time, day, type Dish, type Menu } from '../types'
const { data, error, refresh } = usePolling<Menu>(() => api<Menu>('/kitchen/menu'))
const saving = ref(new Set<string>())
const notice = ref('')
async function toggle(dish: Dish) {
  saving.value.add(dish.id)
  notice.value = ''
  try {
    data.value = await api<Menu>('/kitchen/menu/' + dish.id, 'PATCH', { soldOut: !dish.soldOut })
  } catch (e) {
    notice.value = message(e)
  }
  await refresh(true)
  saving.value.delete(dish.id)
}
</script>
<template>
  <section class="inner-page">
    <div class="page-title"><h1>菜品与时段</h1></div>
    <p v-if="notice || error" class="notice" role="status">{{ notice || error }}</p>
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
  </section>
</template>
