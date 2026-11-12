import { expect, it } from 'vitest'
import { changeQuantity, describeCart } from '../src/cart'
import { menu } from '../server/menu.js'
import type { CartLine } from '../src/types'

it('相同规格合并，不同规格分行，金额按分精确累计', () => {
  const lines: CartLine[] = []
  changeQuantity(lines, 'bibimbap', 'regular', 1)
  changeQuantity(lines, 'bibimbap', 'regular', 1)
  changeQuantity(lines, 'bibimbap', 'large', 1)
  expect(lines.map((line) => line.quantity)).toEqual([2, 1])
  const items = describeCart(lines, menu)
  expect(items.reduce((sum, item) => sum + item.quantity * item.price, 0)).toBe(5700)
  changeQuantity(lines, 'bibimbap', 'large', -1)
  expect(lines).toHaveLength(1)
})
