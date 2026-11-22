# 禾间食堂 HTTP 接口文档

本文对应当前 PostgreSQL 版服务端，以 `server/app.js`、`server/shortages.js`、`server/menu.js` 为准。面向前端开发和接口调试。

## 1. 请求约定

- 默认服务地址：`http://localhost:5173`，接口统一以 `/api` 开头。开发与生产均为页面、接口同源。
- 请求体为 JSON，携带 `Content-Type: application/json`。请求体限制为 32 KB。
- 返回 JSON；业务成功直接返回数据，没有统一的 `code/data` 包装。金额单位均为整数分，例如 `1600` 是 16 元。
- 时间使用 ISO 时间字符串。下单时直接使用菜单返回的时段值，不自行拼接时间。
- 身份通过 HttpOnly Cookie 传递：学生 `student`，员工 `staff`，均为 `SameSite=Strict; Path=/`。浏览器同源 fetch 自动携带 Cookie。调试工具需要开启 Cookie 保存。
- 学生只能查询、处理自己的订单；档口接口必须有员工身份。学生身份和员工身份可以在同一浏览器中共存。
- 业务正常响应设置 `Cache-Control: no-store`。当前列表接口没有分页、搜索或状态筛选参数，筛选由前端完成。

前端 `src/api.ts` 已自动添加 `/api` 前缀，例如 `api('/orders')` 实际请求 `/api/orders`，请勿重复添加。该封装设置了 10 秒超时；超时不代表服务端没有完成下单。

### 错误结构

```json
{ "message": "请先进入学生点单或登录档口。" }
```

部分 409 响应额外携带最新 `order` 或 `impact`，详见对应接口。

| 状态码 | 含义 |
| --- | --- |
| 200 | 查询、修改成功，或命中已创建订单 |
| 201 | 新订单创建成功 |
| 400 | 请求格式错误或提交编号无效 |
| 401 | 档口登录口令错误 |
| 403 | 缺少对应身份 |
| 404 | 订单、菜品或接口不存在；查询他人订单也返回 404 |
| 409 | 数据已变化、售罄、时段已满或操作与当前状态冲突 |
| 422 | 业务参数不合法 |
| 500 | 服务暂时不可用 |

这是当前代码实际使用的状态码约定，并不表示所有非法输入都有逐字段错误信息。

## 2. 公共数据结构

### Menu：菜单

```ts
interface Variant {
  id: string
  name: string
  extra: number // 规格加价，分
}
interface Dish {
  id: string
  name: string
  description: string
  category: string
  price: number // 基础价格，分
  image: string // 同源图片路径
  variants: Variant[]
  soldOut: boolean
}
interface PickupSlot {
  at: string
  capacity: number
  remaining: number
}
interface Menu {
  dishes: Dish[]
  slots: string[]
  pickupSlots: PickupSlot[]
}
```

`slots` 和 `pickupSlots` 对应同一组时段，后者带名额信息。默认返回接下来四个 15 分钟时点，每时段最多 12 笔未取消订单。`completed` 仍占用原时段名额，只有 `cancelled` 不计入。

示例菜品与合法规格：

| dishId | 菜名 | 基础价（分） | variantId / 加价（分） |
| --- | --- | --- | --- |
| bibimbap | 招牌石锅拌饭 | 1800 | regular / 0；large / 300 |
| chicken-rice | 风味鸡肉饭 | 1600 | regular / 0；large / 300 |
| beef-noodles | 招牌牛肉面 | 1500 | regular / 0；large / 300 |
| dumplings | 金底香煎饺 | 800 | six / 0；ten / 500 |
| fried-rice | 鲜蔬炒饭 | 1200 | regular / 0；large / 300 |
| tea | 冰柠檬茶 | 600 | normal / 0；less / 0 |

调用时应以菜单实时返回的数据为准。

### Order：订单

```ts
type Stage = 'waiting' | 'cooking' | 'ready' | 'completed' | 'cancelled'
interface OrderItem {
  id: number // 稳定的明细 ID，通知缺货使用它
  dishId: string | null // 历史明细可能无法关联当前菜品
  dish: string // 下单时的名称快照
  variant: string // 下单时的规格名称，不是 variantId
  price: number // 下单时单价，分
  quantity: number
  state: 'active' | 'missing' | 'removed' | 'void'
  soldOut: boolean // 当前菜品供应状态，不等同于此明细缺货
  reportedAt: string | null
  resolvedAt: string | null
}
interface Order {
  id: number
  number: string // 取餐号，例如 A001
  revision: number // 缺货处理版本，操作时原样提交
  pendingShortage: boolean
  status: Stage
  pickupAt: string
  createdAt: string
  total: number // 当前订单合计，分
  items: OrderItem[] // 包含已取消的历史明细
}
```

状态正常流转：`waiting`（待接单）→ `cooking`（制作中）→ `ready`（可取餐）→ `completed`（已取餐，界面可显示已完成）。`cancelled` 是缺货处理后的取消状态。

明细 `active` 表示保留制作，`missing` 表示通知缺货待确认，`removed` 表示因缺货取消，`void` 表示取消整单时作废的剩余餐品。等待学生确认时仍保留原总额与名额；确认处理后按 active 明细重算总额。`revision` 并非每次状态推进都会增加，因此员工操作必须同时提交 `from` 和 `revision`。

示例订单（时间仅作格式演示）：

```json
{
  "id": 1,
  "number": "A001",
  "revision": 0,
  "pendingShortage": false,
  "status": "waiting",
  "pickupAt": "2026-11-22T04:15:00.000Z",
  "createdAt": "2026-11-22T04:02:00.000Z",
  "total": 2200,
  "items": [
    { "id": 1, "dishId": "chicken-rice", "dish": "风味鸡肉饭", "variant": "标准份", "price": 1600, "quantity": 1, "state": "active", "soldOut": false, "reportedAt": null, "resolvedAt": null },
    { "id": 2, "dishId": "tea", "dish": "冰柠檬茶", "variant": "正常冰", "price": 600, "quantity": 1, "state": "active", "soldOut": false, "reportedAt": null, "resolvedAt": null }
  ]
}
```

### Impact：售罄影响清单

```ts
interface Impact {
  version: string // 不透明校验串，直接原样传回
  lines: {
    id: number // 订单明细 ID
    orderId: number
    number: string
    status: Stage
    pickupAt: string
    variant: string
    quantity: number
  }[]
}
```

清单只包含对应菜品、明细 active、订单 waiting/cooking 的记录。不包含已可取餐或完成的订单。无相关记录时返回 `{ "lines": [], "version": "" }`。

## 3. 接口总览

| 方法 | 完整路径 | 身份 | 用途 |
| --- | --- | --- | --- |
| GET | /api/menu | 无 | 菜单与时段 |
| POST | /api/session/student | 无 | 创建或复用学生身份 |
| GET | /api/session/kitchen | 无 | 检查员工身份 |
| POST | /api/session/kitchen | 口令 | 档口登录 |
| DELETE | /api/session/kitchen | 无 | 档口退出 |
| GET | /api/orders | 学生 | 我的订单 |
| POST | /api/orders | 学生 | 创建订单 |
| GET | /api/orders/submissions/:key | 学生 | 按提交编号找回订单 |
| GET | /api/orders/:id | 学生 | 订单详情 |
| PATCH | /api/orders/:id/pickup | 学生 | 确认取餐 |
| POST | /api/orders/:id/shortage | 学生 | 处理缺货 |
| GET | /api/kitchen/menu | 员工 | 档口菜单与时段 |
| GET | /api/kitchen/menu/:id/impact | 员工 | 查看售罄影响 |
| PATCH | /api/kitchen/menu/:id | 员工 | 售罄或恢复供应 |
| GET | /api/kitchen/orders | 员工 | 全部订单 |
| PATCH | /api/kitchen/orders/:id | 员工 | 推进出餐状态 |
| POST | /api/kitchen/orders/:id/shortage | 员工 | 通知指定明细缺货 |

## 4. 身份与菜单

### GET /api/menu

无需参数。200 返回 `Menu`。不会自动创建学生身份。

### POST /api/session/student

无需请求体。200 返回 `{ "id": "学生公开身份 UUID" }` 并在需要时设置 student Cookie。已有有效身份则复用。返回的 id 不是会话令牌，不能拿它替代 Cookie。

### GET /api/session/kitchen

无需参数。200 返回 `{ "signedIn": true }` 或 `{ "signedIn": false }`。未登录也返回 200。

### POST /api/session/kitchen

```json
{ "password": "填写本机档口口令" }
```

200 返回 `{ "id": "员工公开身份 UUID" }` 并设置 staff Cookie；已有有效身份时复用。401：`档口口令不正确。`

口令来源为 `KITCHEN_PASSWORD` 或本机 `data/staff-access.txt`。不在文档或 Git 中填写真实口令。

### DELETE /api/session/kitchen

无需请求体。撤销当前员工会话并清除 staff Cookie，200 返回 `{ "signedIn": false }`。未登录时也成功，不影响学生身份。

### GET /api/kitchen/menu

需要员工身份。参数与响应同 GET /api/menu。

## 5. 学生订单

### POST /api/orders

需要学生身份。请求示例：

```json
{
  "submissionId": "0123456789abcdef0123456789abcdef",
  "pickupAt": "从 GET /api/menu 返回的 slots 中选一个原值",
  "items": [
    { "dishId": "chicken-rice", "variantId": "regular", "quantity": 1 },
    { "dishId": "tea", "variantId": "normal", "quantity": 1 }
  ]
}
```

| 参数 | 约束 |
| --- | --- |
| submissionId | 必填，32 位小写十六进制字符串；可用 `crypto.randomUUID().replaceAll('-', '')` 生成 |
| pickupAt | 必须属于当前菜单提供的四个取餐时段 |
| items | 长度 1～100 的数组 |
| items[].dishId / variantId | 必须存在于服务端菜单及对应规格中 |
| items[].quantity | 1～99 的整数 |

首次创建返回 201 + `Order`；同一学生使用同一 submissionId 重试返回 200 + 原订单。相同编号即使携带不同内容，已有订单也优先返回；它不是修改订单的接口。不同学生的编号独立。

价格由后端菜单计算，不接受客户端定价。订单和明细在同一事务保存。前端负责同菜同规格合并；接口目前不会合并请求中的重复行。

| 错误 | message |
| --- | --- |
| 400 | 提交编号无效。 |
| 422 | 所选时段已结束，请重新选择取餐时间。 |
| 422 | 请检查购物车中的菜品。 |
| 422 | 菜品、规格或数量无效。 |
| 409 | 风味鸡肉饭已售罄，请调整餐袋。（菜名随实际变化） |
| 409 | 这个取餐时段刚刚约满，请重新选择。 |

### GET /api/orders

需要学生身份，无参数。200 返回 `Order[]`，按订单 ID 倒序，包含本人已完成、已取消的历史订单。无订单返回 `[]`。

### GET /api/orders/submissions/:key

`:key` 为原 submissionId。200 返回本人对应 `Order`；尚未找到返回 JSON `null`，不是 404。用于下单响应丢失后的确认。

### GET /api/orders/:id

`:id` 为订单数字 ID。200 返回本人 `Order`。不存在或属于其他学生：404 + `未找到这笔订单。`

### PATCH /api/orders/:id/pickup

无需请求体。仅把本人 ready 订单改为 completed，200 返回 `Order`。已经 completed 时重复调用也成功。

不存在或属于其他学生：404 + `未找到这笔订单。`；其他状态：409 + `请等档口出餐后再确认取餐。`，此错误不携带 order，应重新查询。

### POST /api/orders/:id/shortage

```json
{ "choice": "keep", "revision": 1 }
```

- `choice`：`keep` 保留剩余餐品，`cancel` 取消整单。
- `revision`：必填数字，使用最新订单中的原值。

200 返回处理后的 `Order`。keep 把 missing 明细改为 removed，按剩余 active 餐品重算金额，保留取餐号、时段和出餐状态。cancel 同时将 active 改为 void，订单变为 cancelled、总额归零、释放名额。历史明细仍返回。

404：`未找到这笔订单。`；422：`请选择保留剩余餐品或取消整单。`；版本不符或已经没有待确认缺货时返回：

```json
{ "message": "订单已更新，请查看最新处理结果。", "order": "实际为最新 Order 对象" }
```

该响应为 409。重复点击不会再次处理，前端展示最新订单即可。

## 6. 档口售罄与出餐

### GET /api/kitchen/menu/:id/impact

`:id` 为菜品 ID，例如 chicken-rice。200 返回 `Impact`。当前实现不校验该 ID 是否在菜单里，未知 ID 也会返回空清单，不能用本接口判断菜品是否存在。

### PATCH /api/kitchen/menu/:id

标记售罄前先获取 impact，在确认框展示 lines，再提交其 version：

```json
{ "soldOut": true, "version": "将查询到的 version 原样放在这里" }
```

无影响记录时 version 为 `""`。恢复供应：

```json
{ "soldOut": false }
```

200 返回更新后的 `Menu`。标记售罄只阻止新单，不自动通知旧单缺货，也不取消旧单。已经售罄时重复标记直接成功。

404：`菜品不存在。`；422：`请选择菜品供应状态。`；清单变化时 409：

```json
{ "message": "待出餐清单已更新，请核对后确认售罄。", "impact": { "version": "最新校验串", "lines": [] } }
```

示例 lines 为空仅展示结构，实际应展示响应中的完整清单，请店员重新确认后再提交最新 version。

### GET /api/kitchen/orders

无需参数。200 返回 `Order[]`，按订单 ID 正序，包含所有学生、所有状态的订单。前端按状态分栏。

### PATCH /api/kitchen/orders/:id

```json
{ "from": "waiting", "revision": 0 }
```

`from` 是点击时看到的状态，服务端决定下一步：waiting → cooking、cooking → ready、ready → completed。不能直接指定目标状态。`revision` 使用最新订单原值；当前实现省略时按 0 处理，调用方仍应始终提交。

200 返回更新后的 `Order`。from 非法或为 completed/cancelled：422 + `订单无法继续推进。`

如果状态或版本过时、存在待确认缺货，或订单不存在，返回 409：

```json
{ "message": "订单状态已变化，请查看最新订单。", "order": "实际为最新 Order 对象；不存在时为 null" }
```

收到冲突应更新界面，不能自动按最新状态再推进，否则两个窗口可能连续推进两步。

### POST /api/kitchen/orders/:id/shortage

```json
{ "lineId": 1, "revision": 0, "from": "waiting" }
```

- lineId：要报缺的 `Order.items[].id`，数字，不是菜品 ID。
- revision / from：点击时订单的版本和状态，必填。
- 仅 waiting/cooking 订单中 active 且当前菜品已售罄的明细可处理。
- 一次处理整条规格明细，例如两份同规格一起报缺，不支持只缺其中一份。

200 返回 `Order`。仍有其他 active 餐品时，选中明细变为 missing、pendingShortage 变为 true，等待学生确认并暂停出餐推进。如果没有其他 active 餐品，则自动取消整单、金额归零并释放名额，无需学生再确认。

404：`未找到订单。` 或 `订单中没有这道菜。`；状态、版本、明细供应情况不匹配时 409：

```json
{ "message": "餐品或订单状态已变化，请核对最新订单。", "order": "实际为最新 Order 对象" }
```

## 7. 前端调用流程

### 下单与响应丢失恢复

1. POST /api/session/student 建立身份，GET /api/menu 获取实时菜单和时段。
2. 提交前生成 submissionId，把原始请求保存在本地，再 POST /api/orders。
3. 收到 201 或 200 的 Order 后，才清理对应购物车与待确认提交。
4. 超时或断网时，保留原编号与内容，GET /api/orders/submissions/:key 查询。
5. 找到订单直接展示；返回 null 时可以用同一编号、同一内容重试。null 只代表查询时没找到，原请求可能仍在执行，不要因此换新编号。
6. 若确定返回业务拒绝，调整菜品或时段后开始一次新的提交；不要把不确定是否成功的旧提交当作失败丢弃。

### 售罄和缺货

1. 员工查询 impact → 确认清单 → PATCH 菜品售罄。
2. 已留餐的旧单正常出餐；做不了的单独 POST shortage。
3. 学生轮询收到 pendingShortage，选择 keep 或 cancel，并提交当前 revision。
4. 员工刷新后继续处理剩余餐品。409 时使用最新数据重新确认，不盲目重试旧动作。

页面可见时每 3 秒查询订单和菜单，重新可见时立即查询；这是前端轮询策略，接口本身不推送消息。

## 8. 用浏览器控制台跑通一笔订单

启动 `npm run dev`，打开项目页面，在开发者工具控制台执行。会使用当前浏览器身份，创建真实演示订单。

```js
await fetch('/api/session/student', { method: 'POST' })
const menu = await (await fetch('/api/menu')).json()
const slot = menu.pickupSlots.find(item => item.remaining > 0)
// 确认鸡肉饭未售罄、slot 存在后继续；也可改用其他可售菜品。
const draft = {
  submissionId: crypto.randomUUID().replaceAll('-', ''),
  pickupAt: slot.at,
  items: [{ dishId: 'chicken-rice', variantId: 'regular', quantity: 1 }],
}
const response = await fetch('/api/orders', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(draft),
})
const order = await response.json()
console.log(response.status, order)
// 再次发送同一 draft，会返回原订单，不会再创建一单。
```

## 9. 当前范围

当前系统无支付、退款、换菜、多档口、用户注册、库存份数扣减、通用取消订单或订单编辑接口。售罄是菜品级供应开关；取消订单只在缺货处理流程中提供。前端路由守卫用于页面体验，真正的数据权限由服务端 Cookie 身份校验执行。

维护接口时同时更新本文与相关测试。核心参考：[接口实现](../server/app.js)、[缺货服务](../server/shortages.js)、[菜单](../server/menu.js)、[前端请求封装](../src/api.ts)、[前端类型](../src/types.ts)、[订单测试](../tests/orders.test.js)。
