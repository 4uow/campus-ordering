export interface Variant {
  id: string
  name: string
  extra: number
}
export interface Dish {
  id: string
  name: string
  description: string
  soldOut: boolean
  category: string
  price: number
  image: string
  variants: Variant[]
}
export interface PickupSlot {
  at: string
  capacity: number
  remaining: number
}
export interface Menu {
  dishes: Dish[]
  slots: string[]
  pickupSlots: PickupSlot[]
}
export interface CartLine {
  dishId: string
  variantId: string
  quantity: number
}
export interface Submission {
  submissionId: string
  pickupAt: string
  items: CartLine[]
}
export const stages = ['waiting', 'cooking', 'ready', 'completed'] as const
export type Stage = (typeof stages)[number]
export const stageNames: Record<Stage, string> = {
  waiting: '待接单',
  cooking: '制作中',
  ready: '可取餐',
  completed: '已取餐',
}
export interface OrderItem {
  dish: string
  variant: string
  price: number
  quantity: number
}
export interface Order {
  id: number
  number: string
  status: Stage
  pickupAt: string
  createdAt: string
  total: number
  items: OrderItem[]
}

export const money = (cents: number) => String(Number((cents / 100).toFixed(2)))
export const time = (date: string) =>
  new Date(date).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
export function day(date: string) {
  return new Date(date).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}
