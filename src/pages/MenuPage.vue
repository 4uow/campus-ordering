<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  ArrowRight,
  Plus,
  ShoppingBag,
  SlidersHorizontal,
  CalendarDays,
  Star,
  LayoutGrid,
  Soup,
  Wheat,
  CupSoda,
  ChevronRight,
} from 'lucide-vue-next'
import { useCart } from '../cart'
import { api } from '../api'
import { usePolling } from '../poll'
import { money, type Dish, type Menu } from '../types'
import Sheet from '../components/Sheet.vue'
import Stepper from '../components/Stepper.vue'
import CartPanel from '../components/CartPanel.vue'
import Checkout from '../components/Checkout.vue'

const cart = useCart()
const category = ref('全部')
const options = [
  { name: '全部', icon: LayoutGrid },
  { name: '米饭套餐', icon: Soup },
  { name: '面食', icon: Wheat },
  { name: '小食饮品', icon: CupSoda },
]
const filtered = computed(() =>
  category.value === '全部' ? cart.dishes : cart.dishes.filter((d) => d.category === category.value),
)
const { data: supply, error: supplyError } = usePolling<Menu>(() => api('/menu'))
watch(supply, (menu) => {
  if (menu) cart.setMenu(menu)
})
const featured = computed(() => cart.dishes[0])
const selectedSoldOut = computed(
  () => cart.dishes.find((dish) => dish.id === selected.value?.id)?.soldOut,
)
const date = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })
const selected = ref<Dish>()
const variantId = ref('')
const quantity = ref(1)
const checkout = ref(false)
const bag = ref(false)
const announcement = ref('')
function select(dish: Dish) {
  if (cart.pending) {
    checkout.value = true
    return
  }
  selected.value = dish
  variantId.value = dish.variants[0].id
  quantity.value = 1
}
function add() {
  const dish = selected.value!
  cart.change(dish.id, variantId.value, quantity.value)
  announcement.value = dish.name + '已加入餐袋'
  selected.value = undefined
}
function openCheckout() {
  bag.value = false
  checkout.value = true
}
onMounted(() => {
  if (cart.pending) checkout.value = true
})
</script>
<template>
  <section class="hero" aria-label="今日推荐">
    <img class="hero-photo" :src="featured.image" :alt="featured.name" fetchpriority="high" />
    <div class="hero-shade"></div>
    <div class="hero-copy">
      <span class="feature-tag"><Star :size="14" fill="currentColor" />今日推荐</span>
      <h1>{{ featured.name }}</h1>
      <p>热石锅锁住米香，时蔬与拌酱一口满足。</p>
      <button class="hero-cta" :disabled="featured.soldOut" @click="select(featured)">
        {{ featured.soldOut ? '已售罄' : '选这道菜' }}<ArrowRight :size="16" />
      </button>
    </div>
  </section>
  <p v-if="supplyError" class="notice" role="status">菜单暂时无法更新，正在重连。</p>
  <div class="menu-layout">
    <section class="menu-list">
      <div class="section-head">
        <h2>今日菜单</h2>
        <span class="date"><CalendarDays :size="15" />{{ date }}</span>
      </div>
      <div class="filters" aria-label="菜品分类">
        <button
          v-for="opt in options"
          :key="opt.name"
          :class="{ selected: category === opt.name }"
          :aria-pressed="category === opt.name"
          @click="category = opt.name"
        >
          <component :is="opt.icon" :size="15" />{{ opt.name }}
        </button>
      </div>
      <div class="dish-grid">
        <article
          v-for="dish in filtered"
          :key="dish.id"
          class="dish-card"
          :class="{ unavailable: dish.soldOut }"
        >
          <button
            class="dish-photo"
            :disabled="dish.soldOut"
            :aria-label="'查看' + dish.name"
            @click="select(dish)"
          >
            <img :src="dish.image" :alt="dish.name" />
          </button>
          <div class="dish-content">
            <h3>{{ dish.name }}</h3>
            <p>{{ dish.description }}</p>
            <div class="dish-bottom">
              <strong class="price"><small>¥</small>{{ money(dish.price) }}</strong
              ><span v-if="dish.soldOut" class="sold-tag">已售罄</span
              ><button
                v-else
                class="add"
                :aria-label="'选择' + dish.name + '规格'"
                @click="select(dish)"
              >
                <Plus :size="18" />
              </button>
            </div>
          </div>
        </article>
      </div>
    </section>
    <aside class="desktop-bag"><CartPanel @checkout="openCheckout" /></aside>
  </div>
  <div class="mobile-bag">
    <button @click="bag = true">
      <ShoppingBag /><b>餐袋 · {{ cart.count }} 份</b><span>¥{{ money(cart.total) }}</span
      ><ChevronRight />
    </button>
  </div>
  <p class="sr-only" role="status">{{ announcement }}</p>
  <Sheet v-if="selected" :title="selected.name" @close="selected = undefined">
    <img class="detail-photo" :src="selected.image" :alt="selected.name" />
    <p class="muted">{{ selected.description }}</p>
    <h3 class="section-label"><SlidersHorizontal />选择规格</h3>
    <div class="slot-grid">
      <button
        v-for="variant in selected.variants"
        :key="variant.id"
        :class="{ selected: variantId === variant.id }"
        :aria-pressed="variantId === variant.id"
        @click="variantId = variant.id"
      >
        {{ variant.name }} · ¥{{ money(selected.price + variant.extra) }}
      </button>
    </div>
    <div class="quantity-row">
      <strong>数量</strong
      ><Stepper :name="selected.name" :min="1" :value="quantity" @change="quantity += $event" />
    </div>
    <button class="primary wide" :disabled="selectedSoldOut" @click="add">
      <ShoppingBag :size="17" />{{ selectedSoldOut ? '已售罄' : '加入餐袋' }}
    </button>
  </Sheet>
  <Sheet v-if="bag" title="购物袋明细" @close="bag = false"
    ><CartPanel @checkout="openCheckout"
  /></Sheet>
  <Checkout v-if="checkout" @close="checkout = false" />
</template>
