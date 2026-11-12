const portion = [
  { id: 'regular', name: '标准份', extra: 0 },
  { id: 'large', name: '加大份', extra: 300 },
]

export const menu = [
  {
    id: 'bibimbap',
    name: '招牌石锅拌饭',
    description: '时蔬、溏心蛋与韩式拌酱',
    category: '米饭套餐',
    price: 1800,
    image: '/food/bibimbap.webp',
    variants: portion,
  },
  {
    id: 'chicken-rice',
    name: '风味鸡肉饭',
    description: '鲜嫩鸡肉搭配清香米饭',
    category: '米饭套餐',
    price: 1600,
    image: '/food/chicken-rice.webp',
    variants: portion,
  },
  {
    id: 'beef-noodles',
    name: '招牌牛肉面',
    description: '慢炖牛肉，浓汤劲道面',
    category: '面食',
    price: 1500,
    image: '/food/beef-noodles.webp',
    variants: portion,
  },
  {
    id: 'dumplings',
    name: '金底香煎饺',
    description: '焦香脆底，趁热更好吃',
    category: '小食饮品',
    price: 800,
    image: '/food/dumplings.webp',
    variants: [
      { id: 'six', name: '六只装', extra: 0 },
      { id: 'ten', name: '十只装', extra: 500 },
    ],
  },
  {
    id: 'fried-rice',
    name: '鲜蔬炒饭',
    description: '时蔬配米饭，大火翻炒',
    category: '米饭套餐',
    price: 1200,
    image: '/food/fried-rice.webp',
    variants: portion,
  },
  {
    id: 'tea',
    name: '冰柠檬茶',
    description: '鲜切柠檬，清爽解腻',
    category: '小食饮品',
    price: 600,
    image: '/food/tea.webp',
    variants: [
      { id: 'normal', name: '正常冰', extra: 0 },
      { id: 'less', name: '少冰', extra: 0 },
    ],
  },
]

// 演示档口全天开放，每十五分钟一个取餐时段。
export function pickupSlots(now = Date.now()) {
  const quarter = 15 * 60 * 1000
  const next = (Math.floor(now / quarter) + 1) * quarter
  return Array.from({ length: 4 }, (_, i) => new Date(next + i * quarter).toISOString())
}
