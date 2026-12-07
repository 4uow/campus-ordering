import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import type { CartLine, Dish, Menu, PickupSlot, Submission } from './types'

export function changeQuantity(lines: CartLine[], dishId: string, variantId: string, change: number) {
  const line = lines.find((item) => item.dishId === dishId && item.variantId === variantId)
  if (line) {
    line.quantity = Math.min(99, line.quantity + change)
    if (line.quantity <= 0) lines.splice(lines.indexOf(line), 1)
  } else if (change > 0) {
    lines.push({ dishId, variantId, quantity: Math.min(change, 99) })
  }
}

export function describeCart(lines: CartLine[], menu: Dish[]) {
  return lines.map((line) => {
    const dish = menu.find((d) => d.id === line.dishId)!
    const variant = dish.variants.find((v) => v.id === line.variantId)!
    return { quantity: line.quantity, dish, variant, price: dish.price + variant.extra }
  })
}

export const useCart = defineStore('cart', () => {
  const dishes = ref<Dish[]>([])
  const pickupSlots = ref<PickupSlot[]>([])
  function setMenu(menu: Menu) {
    dishes.value = menu.dishes
    pickupSlots.value = menu.pickupSlots
  }
  const lines = ref<CartLine[]>([])
  const pending = ref<Submission | null>(null)
  let storageKey = ''
  const items = computed(() => describeCart(lines.value, dishes.value))
  const count = computed(() => lines.value.reduce((sum, line) => sum + line.quantity, 0))
  const total = computed(() => items.value.reduce((sum, item) => sum + item.quantity * item.price, 0))

  function restore(raw: string) {
    const saved = JSON.parse(raw)
    // 菜品或规格可能已下架；待确认提交仍按原始内容恢复。
    lines.value = saved.lines.filter((line: CartLine) =>
      dishes.value.some(dish => dish.id === line.dishId && dish.variants.some(v => v.id === line.variantId)),
    )
    pending.value = saved.pending
  }
  function init(student: string, menu: Menu) {
    setMenu(menu)
    storageKey = 'hejian-cart-v1:' + student
    const saved = localStorage.getItem(storageKey)
    if (saved) restore(saved)
    window.addEventListener('storage', (event) => {
      if (event.key === storageKey && event.newValue) restore(event.newValue)
    })
  }
  watch(
    [lines, pending],
    () => {
      if (storageKey)
        localStorage.setItem(storageKey, JSON.stringify({ lines: lines.value, pending: pending.value }))
    },
    { deep: true },
  )

  function change(dishId: string, variantId: string, n: number) {
    if (!pending.value) changeQuantity(lines.value, dishId, variantId, n)
  }
  function begin(pickupAt: string) {
    // getRandomValues 也可在手机通过局域网 HTTP 访问时使用。
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    const submissionId = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    pending.value = { submissionId, pickupAt, items: lines.value.map((line) => ({ ...line })) }
    // 发请求前先保存本次提交，以便刷新后找回同一笔订单。
    localStorage.setItem(storageKey, JSON.stringify({ lines: lines.value, pending: pending.value }))
  }
  function finish(submissionId: string) {
    if (pending.value?.submissionId !== submissionId) return
    for (const line of pending.value.items)
      changeQuantity(lines.value, line.dishId, line.variantId, -line.quantity)
    pending.value = null
  }
  return { dishes, pickupSlots, setMenu, lines, items, count, total, pending, init, change, begin, finish }
})
