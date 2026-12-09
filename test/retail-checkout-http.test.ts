import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row, Scope } from '@ketvietlab/ketjs'
import { createTestDeployment, type TestDeployment } from '@ketvietlab/ketjs/testing'
import { ketsuite } from '../apps/ketsuite/deployment.ts'

// A web storefront's cart and checkout, end to end over the Customer Channel API: guests and
// signed-in shoppers, delivery details, cash on delivery, reward points, and what Sales then sees.

const scope: Scope = { company: 'default', companies: ['default'], branches: null }
const REALM = 'site:default:retail'

type Envelope = {
  data: Record<string, unknown> & Array<Record<string, unknown>>
  error: { code: string; fieldErrors: Record<string, { code: string }> } | null
}

const boot = async (t: TestContext, orderPolicy: 'quotation' | 'confirm' = 'quotation') => {
  const e2e = await createTestDeployment(ketsuite, { worker: false })
  t.after(() => e2e.close())
  const seed = async (name: string, input: Record<string, unknown>): Promise<Row> =>
    (await e2e.fixture.call<Row>(name, input, { scope })).value
  await seed('partner.savePartner', { id: 'company-partner', kind: 'company', name: 'Ket Retail' })
  await seed('company.saveCompany', { id: 'default', partnerId: 'company-partner', currency: 'VND' })
  await seed('uom.saveUnit', { id: 'kg', name: 'kg', relativeFactor: '1', sequence: 10, active: true })
  await seed('stock.saveWarehouse', { id: 'main', name: 'Kho chính', code: 'WH' })
  await seed('website.saveSite', {
    id: 'retail',
    name: 'Retail',
    title: 'Kết Goods',
    defaultLocale: 'vi',
    theme: 'theme_retail',
  })
  for (const [id, name, price, code] of [
    ['mango', 'Xoài cát', '90000', 'XOAI'],
    ['durian', 'Sầu riêng', '250000', 'SAURIENG'],
    ['retired', 'Mận cũ', '50000', 'MAN'],
  ] as const) {
    await seed('product.saveTemplate', {
      id,
      name,
      type: 'goods',
      uomId: 'kg',
      listPrice: price,
      saleOk: true,
      purchaseOk: true,
    })
    await seed('product.saveVariant', { id: `${id}-1`, templateId: id, defaultCode: code })
    await seed('website_retail.saveCatalogItem', {
      id: `retail:${id}`,
      siteId: 'retail',
      productId: `${id}-1`,
      active: true,
      position: 10,
    })
  }
  // The site's own pricelist: the cart and the order both read it, never a price from the caller.
  await seed('pricing.savePricelist', { id: 'web', name: 'Giá web', sequence: 1 })
  await seed('pricing.savePricelistItem', {
    id: 'web-mango',
    pricelistId: 'web',
    appliedOn: '1_product',
    templateId: 'mango',
    computePrice: 'fixed',
    fixedPrice: '80000',
  })
  await seed('website_retail.saveStoreSettings', {
    id: 'retail:store',
    siteId: 'retail',
    warehouseId: 'main',
    pricelistId: 'web',
    defaultUomId: 'kg',
    orderPolicy,
  })
  await seed('address.installCatalog', { countryCode: 'VN' })
  return { e2e, seed }
}

const channel = async (
  e2e: TestDeployment,
  path: string,
  init: {
    method?: string
    body?: unknown
    token?: string
    cart?: string
    key?: string
    receipt?: string
  } = {},
): Promise<{ status: number; body: Envelope }> => {
  const headers: Record<string, string> = { 'x-channel-realm': REALM }
  if (init.body !== undefined) headers['content-type'] = 'application/json'
  if (init.token) headers.authorization = `Bearer ${init.token}`
  if (init.cart) headers['x-cart-token'] = init.cart
  if (init.key) headers['idempotency-key'] = init.key
  if (init.receipt) headers['x-order-receipt'] = init.receipt
  const response = await e2e.client.request(`/api/customer/v1/${path}`, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  })
  return { status: response.status, body: (await response.json()) as Envelope }
}

const startCart = async (e2e: TestDeployment, token?: string): Promise<string> => {
  const started = await channel(e2e, 'retail/carts', {
    method: 'POST',
    body: {},
    ...(token ? { token } : {}),
  })
  assert.equal(started.status, 201)
  return String(started.body.data.cartToken)
}

const signUp = async (e2e: TestDeployment, email: string): Promise<string> => {
  const registered = await channel(e2e, 'auth/token/register', {
    method: 'POST',
    body: { displayName: 'Lan Anh', email, password: 'retail-password-1' },
  })
  assert.equal(registered.status, 201)
  return String(registered.body.data.accessToken)
}

const ward = async (e2e: TestDeployment, q: string): Promise<Record<string, unknown>> => {
  const found = await channel(e2e, `retail/address-wards?q=${encodeURIComponent(q)}`)
  assert.equal(found.status, 200)
  return found.body.data[0]!
}

const lines = (cart: Record<string, unknown>) =>
  (cart.lines as Row[]).map((line) => [line.productId, line.quantity, line.note ?? null])

test('Web cart: lines carry what a cart page shows, and change, sync and clear as the shopper does', async (t) => {
  const { e2e } = await boot(t)
  const cart = await startCart(e2e)
  const put = (body: Record<string, unknown>) =>
    channel(e2e, 'retail/cart/lines', { method: 'PUT', cart, body })

  const added = await put({ productId: 'mango-1', quantity: '2', note: 'Chín vừa' })
  assert.equal(added.status, 200)
  const line = (added.body.data.lines as Row[])[0]!
  assert.deepEqual(
    {
      productId: line.productId,
      name: line.name,
      code: line.defaultCode,
      uom: (line.uom as Row).name,
      listPrice: line.listPrice,
      unitPrice: line.unitPrice,
      subtotal: line.subtotal,
      note: line.note,
    },
    {
      productId: 'mango-1',
      name: 'Xoài cát',
      code: 'XOAI',
      uom: 'kg',
      listPrice: '90000',
      unitPrice: '80000',
      subtotal: '160000',
      note: 'Chín vừa',
    },
  )
  // A quantity is absolute and a note left out stays; an empty note clears it; zero removes the line.
  assert.deepEqual(lines((await put({ productId: 'mango-1', quantity: '3' })).body.data), [
    ['mango-1', '3', 'Chín vừa'],
  ])
  assert.deepEqual(lines((await put({ productId: 'mango-1', quantity: '3', note: '' })).body.data), [
    ['mango-1', '3', null],
  ])
  await put({ productId: 'durian-1', quantity: '1' })
  assert.deepEqual(lines((await put({ productId: 'durian-1', quantity: '0' })).body.data), [
    ['mango-1', '3', null],
  ])
  // The browser may not name a price.
  assert.equal((await put({ productId: 'mango-1', quantity: '1', unitPrice: '1' })).status, 422)

  // What a page kept before there was a cart arrives in one call; a product gone from sale is skipped.
  await e2e.fixture.call(
    'website_retail.saveCatalogItem',
    { id: 'retail:retired', siteId: 'retail', productId: 'retired-1', active: false, position: 10 },
    { scope },
  )
  const synced = await channel(e2e, 'retail/cart/sync', {
    method: 'POST',
    cart,
    body: {
      lines: [
        { productId: 'durian-1', quantity: '2', note: 'Bổ sẵn' },
        { productId: 'retired-1', quantity: '1' },
      ],
    },
  })
  assert.equal(synced.status, 200)
  assert.deepEqual(synced.body.data.skipped, [{ productId: 'retired-1', reason: 'productUnavailable' }])
  assert.deepEqual(lines(synced.body.data.cart as Record<string, unknown>), [
    ['mango-1', '3', null],
    ['durian-1', '2', 'Bổ sẵn'],
  ])
  const replaced = await channel(e2e, 'retail/cart/sync', {
    method: 'POST',
    cart,
    body: { lines: [{ productId: 'durian-1', quantity: '1' }], replace: true },
  })
  assert.deepEqual(lines(replaced.body.data.cart as Record<string, unknown>), [['durian-1', '1', 'Bổ sẵn']])
  // A malformed batch writes nothing.
  const malformed = await channel(e2e, 'retail/cart/sync', {
    method: 'POST',
    cart,
    body: {
      lines: [
        { productId: 'mango-1', quantity: '2' },
        { productId: 'durian-1', quantity: '-1' },
      ],
    },
  })
  assert.notEqual(malformed.status, 200)
  assert.deepEqual(lines((await channel(e2e, 'retail/cart', { cart })).body.data), [
    ['durian-1', '1', 'Bổ sẵn'],
  ])

  const cleared = await channel(e2e, 'retail/cart/clear', { method: 'POST', cart })
  assert.equal(cleared.status, 200)
  assert.deepEqual(cleared.body.data.lines, [])
  assert.equal((await channel(e2e, 'retail/cart', { cart })).status, 200)

  // The guest's cart becomes the account's when they sign in.
  await put({ productId: 'mango-1', quantity: '1' })
  const token = await signUp(e2e, 'lan@example.test')
  const claimed = await channel(e2e, 'retail/cart/claim', { method: 'POST', cart, token })
  assert.equal(claimed.status, 200)
  assert.equal((claimed.body.data.cart as Row).claimed, true)
  assert.equal((await channel(e2e, 'retail/cart', { cart })).status, 404)
})

test('Web checkout: a guest orders for cash on delivery and reads the order back only with its receipt', async (t) => {
  const { e2e, seed } = await boot(t)
  const found = await ward(e2e, 'ba dinh')
  assert.equal(found.label, 'Phường Ba Đình, Hà Nội')
  assert.deepEqual((await channel(e2e, 'retail/address-wards?q=')).body.data, [])

  const cart = await startCart(e2e)
  await channel(e2e, 'retail/cart/lines', {
    method: 'PUT',
    cart,
    body: { productId: 'mango-1', quantity: '2', note: 'Chín vừa' },
  })
  await channel(e2e, 'retail/cart/lines', {
    method: 'PUT',
    cart,
    body: { productId: 'durian-1', quantity: '1' },
  })
  const details = {
    customerName: 'Nguyễn Văn An',
    customerPhone: '0912 000 111',
    customerEmail: 'an@example.test',
    address: '12 Phan Đình Phùng',
    wardId: found.id,
    receiverName: 'Trần Thị Bình',
    receiverPhone: '0987 000 222',
    deliveryTime: 'Sáng thứ Bảy, trước 10 giờ',
    paymentMethod: 'cod',
    note: 'Gọi trước khi giao',
  }
  const checkout = (body: Record<string, unknown>, key = 'guest-order-1') =>
    channel(e2e, 'retail/checkout', { method: 'POST', cart, key, body })

  // What the order needs is checked before anything is written.
  const { wardId: _ward, ...withoutWard } = details
  const noWard = await checkout(withoutWard, 'no-ward')
  assert.equal(noWard.status, 422, JSON.stringify(noWard.body))
  assert.equal(noWard.body.error?.fieldErrors.wardId?.code, 'website_retail.wardRequired')
  assert.equal((await checkout({ ...details, paymentMethod: 'bank' }, 'bank')).status, 422)
  // Nothing about the visit rides on the order: Két Ads keeps the source on the visit (ADS-D07).
  for (const field of ['visitorId', 'sessionId', 'gclid', 'utmSource'])
    assert.equal((await checkout({ ...details, [field]: 'x' }, `ads-${field}`)).status, 422, field)
  assert.equal((await channel(e2e, 'retail/checkout', { method: 'POST', cart, body: details })).status, 400)

  const placed = await checkout(details)
  assert.equal(placed.status, 201)
  const order = placed.body.data
  assert.equal(order.orderCode, order.name)
  assert.match(String(order.name), /\S/)
  assert.equal(String(order.amountUntaxed), '410000')
  const proof = String(order.receiptProof)
  assert.ok(proof.length >= 24)

  // The same key replays the same order; the cart has none left to give.
  const replay = await checkout(details)
  assert.equal(replay.body.data.id, order.id)
  assert.equal(((await seed('sale.listOrders', { limit: 50 })) as unknown as Row[]).length, 1)
  // Under another key too: an ordered cart answers with its order, marked replayed, and no second one.
  const again = await checkout(details, 'guest-order-again')
  assert.equal(again.body.data.id, order.id)
  assert.equal(again.body.data.replayed, true)
  assert.equal(again.body.data.receiptProof, undefined)
  assert.equal(((await seed('sale.listOrders', { limit: 50 })) as unknown as Row[]).length, 1)

  // The guest reads the order back with the proof, and only with it.
  const receipt = await channel(e2e, `retail/receipts/${encodeURIComponent(String(order.name))}`, {
    receipt: proof,
  })
  assert.equal(receipt.status, 200)
  const delivery = receipt.body.data.delivery as Row
  assert.deepEqual(
    {
      address: delivery.addressLine,
      receiver: [delivery.receiverName, delivery.receiverPhone],
      time: delivery.deliveryTime,
      payment: delivery.paymentMethod,
      lines: (receipt.body.data.lines as Row[]).length,
    },
    {
      address: '12 Phan Đình Phùng, Phường Ba Đình, Hà Nội',
      receiver: ['Trần Thị Bình', '0987 000 222'],
      time: 'Sáng thứ Bảy, trước 10 giờ',
      payment: 'cod',
      lines: 2,
    },
  )
  const wrongProof = 'x'.repeat(32)
  assert.equal(
    (await channel(e2e, `retail/receipts/${encodeURIComponent(String(order.name))}`, { receipt: wrongProof }))
      .status,
    404,
  )
  assert.equal((await channel(e2e, `retail/receipts/${encodeURIComponent(String(order.name))}`)).status, 400)

  // Another guest's proof opens their own order, not this one.
  const other = await startCart(e2e)
  await channel(e2e, 'retail/cart/lines', {
    method: 'PUT',
    cart: other,
    body: { productId: 'mango-1', quantity: '1' },
  })
  const second = await channel(e2e, 'retail/checkout', {
    method: 'POST',
    cart: other,
    key: 'guest-order-1',
    body: { ...details, customerName: 'Lê Chi', customerPhone: '0909 000 333' },
  })
  assert.equal(second.status, 201)
  assert.notEqual(second.body.data.id, order.id)
  assert.equal(
    (
      await channel(e2e, `retail/receipts/${encodeURIComponent(String(order.name))}`, {
        receipt: String(second.body.data.receiptProof),
      })
    ).status,
    404,
  )

  // Sales sees the web order in its list, with who ordered, where it goes and how it is paid.
  // Staff searching "Web" find the orders the storefront placed.
  const listed = (await seed('sale.listOrders', { search: 'Web', limit: 10 })) as unknown as Row[]
  assert.deepEqual(
    listed.map((row) => row.name).sort(),
    [order.name, second.body.data.name].map(String).sort(),
  )
  const stored = (await seed('sale.getOrder', { id: order.id })) as Row
  assert.equal(stored.state, 'draft')
  assert.equal(stored.clientOrderRef, 'Web · Retail')
  assert.equal(String(stored.amountUntaxed), '410000')
  for (const fact of [
    'Đơn đặt qua website Retail',
    'Người đặt: Nguyễn Văn An · 0912 000 111 · an@example.test',
    'Giao đến: 12 Phan Đình Phùng, Phường Ba Đình, Hà Nội',
    'Người nhận: Trần Thị Bình · 0987 000 222',
    'Thời gian giao mong muốn: Sáng thứ Bảy, trước 10 giờ',
    'Thu tiền: COD',
    'Ghi chú của khách: Gọi trước khi giao',
    'Ghi chú cho Xoài cát: Chín vừa',
  ])
    assert.ok(String(stored.notes).includes(fact), fact)
  const partner = (await seed('partner.getPartner', { id: stored.partnerId })) as Row
  assert.deepEqual(
    [partner.name, partner.phone, partner.email],
    ['Nguyễn Văn An', '0912 000 111', 'an@example.test'],
  )
  const addresses = (await e2e.adapter!.all(
    'SELECT a."divisionId", a.street1 FROM partner_address a JOIN partner_address_default d ON d."addressId" = a.id WHERE d."partnerId" = ? AND d.use = ?',
    [stored.partnerId, 'delivery'],
  )) as Row[]
  assert.deepEqual(
    addresses.map((row) => [row.street1, row.divisionId]),
    [['12 Phan Đình Phùng', found.id]],
  )
})

test('Web checkout: a signed-in shopper orders under their account; a confirming store confirms', async (t) => {
  const { e2e, seed } = await boot(t, 'confirm')
  const token = await signUp(e2e, 'mai@example.test')
  const cart = await startCart(e2e, token)
  await channel(e2e, 'retail/cart/lines', {
    method: 'PUT',
    cart,
    token,
    body: { productId: 'mango-1', quantity: '1' },
  })
  const found = await ward(e2e, 'ngoc ha')
  const placed = await channel(e2e, 'retail/checkout', {
    method: 'POST',
    cart,
    token,
    key: 'member-order',
    body: { customerName: 'Mai', customerPhone: '0912 000 444', address: '3 Đội Cấn', wardId: found.id },
  })
  assert.equal(placed.status, 201, JSON.stringify(placed.body))
  assert.equal(placed.body.data.receiptProof, undefined)
  const stored = (await seed('sale.getOrder', { id: placed.body.data.id })) as Row
  assert.equal(stored.state, 'sale')
  const mine = await channel(e2e, `retail/orders/${encodeURIComponent(String(placed.body.data.name))}`, {
    token,
  })
  assert.equal(mine.status, 200)
  assert.equal((mine.body.data.delivery as Row).addressLine, '3 Đội Cấn, Phường Ngọc Hà, Hà Nội')
  // Someone else's account reads nothing of it, by id or by number.
  const stranger = await signUp(e2e, 'stranger@example.test')
  for (const id of [placed.body.data.id, placed.body.data.name])
    assert.equal(
      (await channel(e2e, `retail/orders/${encodeURIComponent(String(id))}`, { token: stranger })).status,
      404,
    )
})

test('Web checkout: reward points are offered, applied, spent on the order and returned when it is cancelled', async (t) => {
  const { e2e, seed } = await boot(t)
  const token = await signUp(e2e, 'diem@example.test')
  const account = ((await e2e.adapter!.all('SELECT * FROM website_customer_account', [])) as Row[]).find(
    (row) => row.email === 'diem@example.test',
  )!
  const partnerId = String(account.partnerId)
  const program = (await seed('loyalty_sale.saveProgram', {
    values: {
      name: 'Điểm thành viên',
      programType: 'loyalty',
      rewardType: 'discount',
      discountMode: 'per_order',
      discount: '20000',
      requiredPoints: '50',
    },
  })) as Row
  assert.equal(program.ok, true, JSON.stringify(program.errors))
  await seed('loyalty.wallet.create', {
    id: 'member-wallet',
    programId: program.id,
    partnerId,
    initialBalance: '200',
  })
  const cart = await startCart(e2e, token)
  await channel(e2e, 'retail/cart/lines', {
    method: 'PUT',
    cart,
    token,
    body: { productId: 'mango-1', quantity: '1' },
  })

  // A guest has no points to spend.
  assert.equal((await channel(e2e, 'retail/cart/loyalty', { cart })).status, 401)
  const offer = await channel(e2e, 'retail/cart/loyalty', { cart, token })
  assert.equal(offer.status, 200)
  const offered = (offer.body.data.programs as Row[]).find((row) => row.programId === program.id)!
  const reward = (offered.rewards as Row[])[0]!
  assert.equal(offered.availablePoints, 200)
  // A fixed discount costs exactly its required points.
  assert.deepEqual([reward.requiredPoints, reward.maxPoints, reward.usable], [50, 50, true])

  const apply = (rewardId: unknown) =>
    channel(e2e, 'retail/cart/loyalty/apply', {
      method: 'POST',
      cart,
      token,
      body: { programId: program.id, rewardId },
    })
  assert.equal((await apply('no-such-reward')).status, 409)
  const applied = await apply(reward.rewardId)
  assert.equal(applied.status, 200)
  assert.deepEqual(applied.body.data.loyalty, {
    programId: program.id,
    rewardId: reward.rewardId,
    points: '50',
  })
  const removed = await channel(e2e, 'retail/cart/loyalty/remove', { method: 'POST', cart, token })
  assert.equal(removed.body.data.loyalty, null)
  await apply(reward.rewardId)

  const found = await ward(e2e, 'giang vo')
  const placed = await channel(e2e, 'retail/checkout', {
    method: 'POST',
    cart,
    token,
    key: 'points-order',
    body: { customerName: 'Diễm', customerPhone: '0912 000 555', address: '8 Kim Mã', wardId: found.id },
  })
  assert.equal(placed.status, 201, JSON.stringify(placed.body))
  // 80,000 less the 20,000 the points buy.
  assert.equal(String(placed.body.data.amountTotal), '60000')
  const wallet = async () =>
    ((await e2e.adapter!.all('SELECT * FROM loyalty_wallet WHERE id = ?', ['member-wallet'])) as Row[])[0]!
  const held = await wallet()
  assert.equal(Number(held.balance) - Number(held.reserved), 150)

  // Staff cancel the order and the points come back.
  await seed('loyalty_sale.cancelOrder', { id: placed.body.data.id })
  const returned = await wallet()
  assert.equal(Number(returned.balance) - Number(returned.reserved), 200)
})

test('Web cart: a variant staff mark sold out on the site cannot be added, changed or ordered', async (t) => {
  const { e2e, seed } = await boot(t)
  const soldOut = (id: string, flag: boolean) =>
    seed('website_retail.saveCatalogItem', {
      id: `retail:${id}`,
      siteId: 'retail',
      productId: `${id}-1`,
      active: true,
      position: 10,
      soldOut: flag,
    })
  const cart = await startCart(e2e)
  const put = (body: Record<string, unknown>) =>
    channel(e2e, 'retail/cart/lines', { method: 'PUT', cart, body })
  await put({ productId: 'mango-1', quantity: '2' })
  await put({ productId: 'durian-1', quantity: '1' })
  await soldOut('mango', true)

  // The line already in the cart stays, marked, rather than vanishing.
  const held = (await channel(e2e, 'retail/cart', { cart })).body.data.lines as Row[]
  assert.deepEqual(
    held.map((line) => [line.productId, line.soldOut, line.purchasable]),
    [
      ['mango-1', true, false],
      ['durian-1', false, true],
    ],
  )
  const changed = await put({ productId: 'mango-1', quantity: '3' })
  assert.equal(changed.status, 422)
  assert.equal(changed.body.error?.code, 'website_retail.productSoldOut')
  // A batch keeps the shopper's other lines and names the sold-out one, apart from one no longer on sale.
  await e2e.fixture.call(
    'website_retail.saveCatalogItem',
    { id: 'retail:retired', siteId: 'retail', productId: 'retired-1', active: false, position: 10 },
    { scope },
  )
  const synced = await channel(e2e, 'retail/cart/sync', {
    method: 'POST',
    cart,
    body: {
      lines: [
        { productId: 'durian-1', quantity: '4' },
        { productId: 'mango-1', quantity: '1' },
        { productId: 'retired-1', quantity: '1' },
      ],
    },
  })
  assert.equal(synced.status, 200)
  assert.deepEqual(synced.body.data.skipped, [
    { productId: 'mango-1', reason: 'productSoldOut' },
    { productId: 'retired-1', reason: 'productUnavailable' },
  ])
  assert.deepEqual(lines((await channel(e2e, 'retail/cart', { cart })).body.data), [
    ['mango-1', '2', null],
    ['durian-1', '4', null],
  ])

  const found = await ward(e2e, 'ba dinh')
  const body = { customerName: 'An', customerPhone: '0912 000 666', address: '1 Hàng Bông', wardId: found.id }
  const refused = await channel(e2e, 'retail/checkout', { method: 'POST', cart, key: 'sold-out', body })
  assert.equal(refused.status, 422)
  assert.equal(refused.body.error?.code, 'website_retail.productSoldOut')
  assert.equal(((await seed('sale.listOrders', { limit: 10 })) as unknown as Row[]).length, 0)

  // Removing the line is always allowed; the rest of the cart then orders.
  assert.equal((await put({ productId: 'mango-1', quantity: '0' })).status, 200)
  assert.equal(
    (await channel(e2e, 'retail/checkout', { method: 'POST', cart, key: 'after-removal', body })).status,
    201,
  )

  // Back in stock, it sells again. Stock on hand never blocks: only the flag does.
  await soldOut('mango', false)
  const again = await startCart(e2e)
  const added = await channel(e2e, 'retail/cart/lines', {
    method: 'PUT',
    cart: again,
    body: { productId: 'mango-1', quantity: '1' },
  })
  assert.equal(added.status, 200)
  assert.equal((added.body.data.lines as Row[])[0]!.purchasable, true)
})

test('Web checkout: a per-point reward lets the shopper choose how many points to spend', async (t) => {
  const { e2e, seed } = await boot(t)
  const token = await signUp(e2e, 'chon@example.test')
  const account = ((await e2e.adapter!.all('SELECT * FROM website_customer_account', [])) as Row[]).find(
    (row) => row.email === 'chon@example.test',
  )!
  // A membership points programme from Loyalty's own setup, not a sales promotion: the shopper picks the points.
  const program = { id: 'members' }
  await seed('loyalty.program.save', {
    id: 'members',
    name: 'Điểm thành viên',
    programType: 'loyalty',
    availableSale: true,
    availablePos: false,
  })
  // The shape a points programme takes today: 100 points at least, each worth 100 VND.
  await seed('loyalty.reward.save', {
    id: 'per-point',
    programId: program.id,
    description: 'Đổi điểm',
    rewardType: 'discount',
    discount: '100',
    discountMode: 'per_point',
    requiredPoints: '100',
  })
  await seed('loyalty.membership.config.save', {
    id: 'members-config',
    programId: 'members',
    pointValue: '100',
    minimumRedeemStep: '100',
    fallbackCurrencyPerPoint: '10000',
  })
  await seed('loyalty.wallet.create', {
    id: 'chooser-wallet',
    programId: program.id,
    partnerId: String(account.partnerId),
    initialBalance: '1000',
  })
  const cart = await startCart(e2e, token)
  await channel(e2e, 'retail/cart/lines', {
    method: 'PUT',
    cart,
    token,
    body: { productId: 'mango-1', quantity: '1' },
  })

  const offer = await channel(e2e, 'retail/cart/loyalty', { cart, token })
  assert.equal(offer.status, 200)
  assert.ok((offer.body.data.programs as Row[]).length, JSON.stringify(offer.body))
  const reward = ((offer.body.data.programs as Row[])[0]!.rewards as Row[]).find(
    (row) => row.rewardId === 'per-point',
  )!
  // 1,000 points held, 80,000 of fruit at 100 a point: 800 points at most.
  assert.deepEqual(
    [reward.requiredPoints, reward.maxPoints, reward.pointStep, reward.usable],
    [100, 800, 100, true],
  )
  const apply = (points: string) =>
    channel(e2e, 'retail/cart/loyalty/apply', {
      method: 'POST',
      cart,
      token,
      body: { programId: program.id, rewardId: 'per-point', points },
    })
  for (const points of ['99', '900']) assert.equal((await apply(points)).status, 422, points)
  // Points are spent in whole steps, rounded down as the shopper's choice is.
  const applied = await apply('250')
  assert.equal(applied.status, 200)
  assert.equal((applied.body.data.loyalty as Row).points, '200')

  const found = await ward(e2e, 'ba dinh')
  const placed = await channel(e2e, 'retail/checkout', {
    method: 'POST',
    cart,
    token,
    key: 'chosen-points',
    body: { customerName: 'Chọn', customerPhone: '0912 000 777', address: '5 Hàng Gai', wardId: found.id },
  })
  assert.equal(placed.status, 201, JSON.stringify(placed.body))
  // 80,000 less 200 points at 100.
  assert.equal(String(placed.body.data.amountTotal), '60000')
  const wallet = (
    (await e2e.adapter!.all('SELECT * FROM loyalty_wallet WHERE id = ?', ['chooser-wallet'])) as Row[]
  )[0]!
  assert.equal(Number(wallet.balance) - Number(wallet.reserved), 800)
})
