<script setup lang="ts">
import { ShoppingBag, Trash2, ArrowRight, ShoppingBasket } from 'lucide-vue-next'
import { useCart } from '../cart'
import { money } from '../types'
import Stepper from './Stepper.vue'
const cart = useCart()
const emit = defineEmits<{ checkout: [] }>()
</script>
<template>
  <section class="cart-panel" aria-label="购物袋">
    <div class="cart-heading">
      <h2><ShoppingBag />我的餐袋</h2>
      <span class="bag-count">{{ cart.count }}</span>
    </div>
    <div v-if="!cart.count" class="empty-cart">
      <div class="basket-art"><ShoppingBasket :size="42" :stroke-width="1.35" /></div>
      <strong>餐袋还是空的</strong>
      <p>挑几道喜欢的菜，加进来吧</p>
    </div>
    <div v-else class="cart-lines">
      <div v-for="item in cart.items" :key="`${item.dish.id}-${item.variant.id}`" class="cart-line">
        <div>
          <strong>{{ item.dish.name }}</strong>
          <small>
            {{ item.variant.name }} · ¥{{ money(item.price) }}
            <b v-if="item.dish.soldOut" class="sold-tag">
              已售罄
            </b>
          </small>
        </div>
        <button
          :disabled="!!cart.pending"
          class="remove"
          :aria-label="'删除' + item.dish.name + item.variant.name"
          @click="cart.change(item.dish.id, item.variant.id, -item.quantity)"
        >
          <Trash2 :size="15" />
        </button>
        <Stepper
          v-if="!cart.pending"
          :value="item.quantity"
          :min="0"
          :name="item.dish.name"
          @change="cart.change(item.dish.id, item.variant.id, $event)"
        />
        <span v-else>× {{ item.quantity }}</span>
      </div>
    </div>
    <div class="cart-foot">
      <div class="total-line">
        <span>合计</span
        ><b
          >¥<em>{{ money(cart.total) }}</em></b
        >
      </div>
      <button
        class="primary checkout-btn"
        :disabled="!cart.count && !cart.pending"
        @click="emit('checkout')"
      >
        {{ cart.pending ? '确认提交状态' : '去结算' }}<ArrowRight :size="17" />
      </button>
    </div>
  </section>
</template>
