import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import { transferModalDefinition as transfer } from '../packages/ketsuite/src/modules/stock_backend/modal/transfer-view.tsx'
import { productsGridConfig } from '../packages/ketsuite/src/modules/stock_backend/modal/transfer-products-grid.tsx'
import type {
  PickingParcel,
  PickingShipment,
  ShipmentDraft,
} from '../packages/ketsuite/src/modules/stock_backend/modal/picking-shipment.ts'

type Row = Record<string, unknown>
// Markup without the runtime's keyed-fragment comments, so a pattern reads the elements as written.
const html = (value: unknown) => renderToString(value as TemplateResult).replace(/<!--k\[?-->/g, '')
// GHN: 20 000 đ the first kilogram, 5 000 đ each one begun after it, 1.5% of what it collects; VTP leaves the
// cash to staff, so it charges nothing to collect.
const draft: ShipmentDraft = {
  carrierId: 'ghn',
  codMode: 'carrier',
  recipientName: 'Buyer',
  recipientPhone: '+84901234567',
  recipientProvince: 'P01',
  recipientProvinceName: 'Hà Nội',
  recipientCommune: 'C01',
  recipientCommuneName: 'Ba Đình',
  recipientStreet: '12 Test Street',
  weight: '1',
  cod: '300000',
  codLimit: '300000',
  currency: 'VND',
  scale: 0,
  carriers: [
    {
      id: 'ghn',
      code: 'GHN',
      name: 'Giao Hàng Nhanh',
      baseFee: '20000',
      extraKgFee: '5000',
      codFeeRate: '1.5',
      codModes: ['carrier'],
      codMode: 'carrier',
      isDefault: true,
    },
    {
      id: 'vtp',
      code: 'VTP',
      name: 'Viettel Post',
      baseFee: '30000',
      extraKgFee: '4000',
      codFeeRate: '0',
      codModes: ['staff'],
      codMode: 'staff',
      isDefault: false,
    },
  ],
}
const parcel = (values: Partial<PickingParcel> = {}): PickingParcel => ({
  id: 'parcel',
  name: 'WH/VD/0001',
  href: '/admin/stock/shipments/parcel?lang=vi',
  state: 'booked',
  statusText: 'Chờ bàn giao',
  tone: 'info',
  revision: 3,
  carrierName: 'Giao Hàng Nhanh',
  trackingCode: 'GHN203000001',
  recipient: 'Buyer · +84901234567',
  address: '12 Test Street, Ba Đình, Hà Nội',
  cod: '300000',
  codMode: 'carrier',
  fees: { shipping: '25000', cod: '4500', total: '29500' },
  currency: 'VND',
  ...values,
})
const making: PickingShipment = { create: true, draft, parcel: null, step: 'create' }
const context = (shipment: PickingShipment | null, extra: Row = {}, data: Row = {}) => {
  const typed = (extra.typed ?? {}) as Record<string, string>
  return {
    kind: 'stock.transfer',
    id: 'order:delivery',
    creating: false,
    data: {
      record: {
        id: 'order:delivery',
        name: 'WH/OUT/0001',
        state: 'assigned',
        reserves: true,
        moves: [],
        partnerId: 'buyer',
        partnerName: 'Buyer',
        partnerRole: 'customer',
        pickingTypeId: 'wh:outgoing',
        pickingTypeName: 'Giao hàng',
        locationId: 'wh:stock',
        locationDestId: 'wh:customer',
      },
      permissions: { validatePicking: true, cancelPicking: false },
      choices: {},
      kind: 'outgoing',
      scheduled: { label: '31/01/2030', day: '2030-01-31' },
      draftId: 'draft-id',
      shipment,
      ...data,
    },
    draft: (key: string, fallback: string) => typed[key] ?? fallback,
    draftChecked: (_key: string, _value: unknown, fallback: boolean) => fallback,
    state: (key: string, fallback: string) => typed[key] ?? fallback,
    fieldError: () => null,
    t: (key: string, params?: Row) => (params ? `${key}${JSON.stringify(params)}` : key),
    busy: false,
    recordChanged: false,
    dialog: { name: 'createShipment', params: {} },
    ...extra,
  } as never
}
const form = (values: Row) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(values)) data.set(key, String(value))
  return data
}

test("K48 a delivery's header leads its parcel's next step; with a parcel, the delivery is not validated apart", () => {
  const actions = (shipment: PickingShipment | null, extra: Row = {}) =>
    html(transfer.pageActions!(context(shipment, extra)))
  // No parcel yet: making one leads, and validating says it goes without a carrier.
  const create = actions(making)
  assert.match(
    create,
    /data-record-dialog="createShipment"><button[^>]*data-variant="primary"[^>]*>.*?stock_backend\.shipment\.create</,
  )
  assert.match(create, /data-record-dialog="validate">.*?stock_backend\.action\.validateWithoutCarrier</)
  // Unsaved changes on the page wait before a parcel is made.
  assert.match(
    actions(making, { recordChanged: true }),
    /data-record-dialog="createShipment"><button[^>]*disabled/,
  )
  // A draft parcel is booked on its own page.
  const book = actions({ create: false, draft: null, parcel: parcel({ state: 'draft' }), step: 'book' })
  assert.match(
    book,
    /<a[^>]*data-variant="primary"[^>]*href="\/admin\/stock\/shipments\/parcel\?lang=vi"[^>]*>.*?stock_backend\.shipment\.book</,
  )
  assert.doesNotMatch(book, /data-record-dialog="validate"/)
  // A booked parcel whose goods are held is handed over from here.
  const handOver = actions({ create: false, draft: null, parcel: parcel(), step: 'handOver' })
  assert.match(handOver, /value="handOver"[\s\S]*?stock_backend\.shipment\.handOverToCarrier/)
  assert.doesNotMatch(handOver, /data-record-dialog="validate"/)
  // Waiting for its goods, it offers neither.
  const waiting = actions({ create: false, draft: null, parcel: parcel(), step: 'waitGoods' })
  assert.doesNotMatch(waiting, /data-record-dialog="validate"|handOverToCarrier|shipment\.create/)
  // A delivery with no parcel to make validates as before.
  const plain = actions(null)
  assert.match(plain, /data-record-dialog="validate">.*?stock_backend\.action\.validate</)
  assert.doesNotMatch(plain, /validateWithoutCarrier|shipment\.create/)
  // The validate dialog says the same as its button.
  assert.equal(
    transfer.dialogs!.validate!.title(context(making)),
    'stock_backend.action.validateWithoutCarrier',
  )
  assert.equal(transfer.dialogs!.validate!.title(context(null)), 'stock_backend.action.validate')
})

test("K48 the shipment dialog: the order's recipient, each carrier priced as typed, the parcel's cash and fees", () => {
  const dialog = transfer.dialogs!.createShipment!
  assert.equal(dialog.size, 'large')
  assert.equal(dialog.description!(context(making)), 'WH/OUT/0001')
  const view = html(dialog.view(context(making)))
  // The recipient from the order: name and phone, then the province and commune pickers and the street.
  assert.match(view, /name="recipientName" value="Buyer"/)
  assert.match(view, /name="recipientStreet" value="12 Test Street"/)
  assert.match(
    view,
    /&quot;name&quot;:&quot;recipientProvince&quot;[\s\S]*?&quot;label&quot;:&quot;Hà Nội&quot;/,
  )
  assert.match(view, /&quot;listInputFields&quot;:\{&quot;province&quot;:&quot;recipientProvince&quot;\}/)
  // Every carrier is a filter pill and a service card priced for this parcel: GHN carries 1 kg for
  // 20 000 đ and takes 4 500 đ to collect 300 000 đ; staff collect for VTP.
  assert.match(
    view,
    /<label data-ui="choice-chip"><input type="radio" name="carrierFilter" value="all" checked/,
  )
  assert.match(view, /name="carrierId" value="ghn" checked/)
  assert.doesNotMatch(view, /name="carrierId" value="vtp" checked/)
  // Each carrier is marked by its code's initials, never a brand's logo.
  assert.match(
    view,
    /choice-card-party"><span data-ui="monogram" aria-hidden="true">GH<\/span><span>Giao Hàng Nhanh[\s\S]*?24\.500\s₫/,
  )
  assert.match(view, /Viettel Post<\/span><\/span><span data-ui="choice-card-figure">30\.000\s₫/)
  assert.match(view, /stock_backend\.shipment\.from\{&quot;fee&quot;:&quot;24\.500\s₫&quot;\}/)
  assert.doesNotMatch(view, /<img/)
  // The fees four to a row under the fields: carrying, collecting, what the shop pays, what the carrier collects.
  assert.match(view, /data-ui="four-across"/)
  assert.match(view, /name="codModeShown" value="stock_backend\.shipment\.codMode\.carrier"[^>]*readonly/)
  assert.match(view, /stock_backend\.shipment\.codMax\{&quot;max&quot;:&quot;300\.000\s₫&quot;\}/)
  assert.match(
    view,
    /shipment\.shippingFee<\/dt><dd[^>]*>20\.000\s₫[\s\S]*?shipment\.codFee<\/dt><dd[^>]*>4\.500\s₫[\s\S]*?shipment\.shopPays<\/dt><dd[^>]*>24\.500\s₫[\s\S]*?shipment\.carrierCollects<\/dt><dd[^>]*>300\.000\s₫/,
  )
  // Typed: 2.01 kg and 100 000 đ with VTP, shown alone; staff collect, so VTP collects nothing.
  const typed = html(
    dialog.view(
      context(making, { typed: { carrierId: 'vtp', carrierFilter: 'vtp', weight: '2.01', cod: '100000' } }),
    ),
  )
  assert.match(typed, /name="carrierId" value="vtp" checked/)
  assert.match(
    typed,
    /<label data-ui="choice-card"[^>]*hidden[^>]*><input type="radio" name="carrierId" value="ghn"/,
  )
  assert.doesNotMatch(
    typed,
    /<label data-ui="choice-card"[^>]*hidden[^>]*><input type="radio" name="carrierId" value="vtp"/,
  )
  assert.match(
    typed,
    /choice-caption">Viettel Post · stock_backend\.shipment\.serviceCount\{&quot;n&quot;:1\}</,
  )
  assert.match(typed, /shipment\.shippingFee<\/dt><dd[^>]*>38\.000\s₫/)
  assert.match(typed, /shipment\.carrierCollects<\/dt><dd[^>]*>0\s₫/)
  assert.match(typed, /value="stock_backend\.shipment\.codMode\.staff"/)
  // A weight that does not read prices nothing rather than a wrong figure.
  assert.match(
    html(dialog.view(context(making, { typed: { weight: 'x' } }))),
    /shipment\.shippingFee<\/dt><dd[^>]*>—/,
  )
  // Two ways out of the dialog, both waiting for the page's unsaved changes.
  const buttons = html(dialog.actions!(context(making)))
  assert.match(
    buttons,
    /value="createShipment" form="stock-transfer-createShipment-form"[\s\S]*?shipment\.saveDraft/,
  )
  assert.match(buttons, /data-variant="primary"[^>]*value="createShipmentBook"[\s\S]*?shipment\.book/)
  const blocked = context(making, { recordChanged: true })
  assert.equal((html(dialog.actions!(blocked)).match(/disabled/g) ?? []).length, 2)
  assert.match(html(dialog.view(blocked)), /stock_backend\.shipment\.saveFirst/)
  // A delivery that took its parcel meanwhile says so.
  assert.match(html(dialog.view(context(null))), /stock_backend\.shipment\.exists/)
  assert.equal(dialog.actions!(context(null)), null)
})

test('K48 the dialog posts what the parcel takes, made once a reading; handing over names its revision', () => {
  const values = {
    carrierId: 'vtp',
    weight: '2.5',
    cod: '100000',
    note: 'Gọi trước',
    recipientName: 'Receiver',
    recipientPhone: '0912345678',
    recipientProvince: 'P01',
    recipientCommune: 'C01',
    recipientStreet: '34 Other Street',
    carrierFilter: 'vtp',
    codModeShown: 'x',
  }
  const made = {
    id: 'draft-id',
    pickingId: 'order:delivery',
    carrierId: 'vtp',
    weight: '2.5',
    cod: '100000',
    note: 'Gọi trước',
    recipientName: 'Receiver',
    recipientPhone: '0912345678',
    recipientProvince: 'P01',
    recipientCommune: 'C01',
    recipientStreet: '34 Other Street',
  }
  const c = context(making)
  assert.equal(transfer.commands!.createShipment!.fn, 'stock.createShipment')
  assert.deepEqual(transfer.commands!.createShipment!.input(form(values), c, {}), { ...made, book: false })
  assert.deepEqual(transfer.commands!.createShipmentBook!.input(form(values), c, {}), { ...made, book: true })
  // The quote follows these fields as they change.
  for (const name of ['carrierId', 'carrierFilter', 'weight', 'cod'])
    assert.ok(transfer.observeDrafts!.includes(name), name)
  const booked = context({ create: false, draft: null, parcel: parcel(), step: 'handOver' })
  const handOver = transfer.commands!.handOver!
  assert.equal(handOver.fn, 'stock.handOverShipment')
  assert.deepEqual(handOver.input(form({}), booked, {}), { id: 'parcel', expectedRevision: 3 })
  assert.equal(
    handOver.confirm!(booked),
    'stock_backend.shipment.handOverPickingMessage{"picking":"WH/OUT/0001"}',
  )
  // A driver advancing the cash pays it in now, which the question says.
  assert.match(
    handOver.confirm!(
      context({ create: false, draft: null, parcel: parcel({ codMode: 'advance' }), step: 'handOver' }),
    )!,
    /handOverPickingMessage.*handOverAdvanceMessage\{"carrier":"Giao Hàng Nhanh","cod":"300\.000\s₫"\}/,
  )
})

test("K48 the rail reads the delivery's parcel, or what a new one would start with", () => {
  const rail = (shipment: PickingShipment) => html(transfer.pageAside!(context(shipment)))
  const booked = rail({ create: false, draft: null, parcel: parcel(), step: 'waitGoods' })
  assert.match(booked, /shipment\.deliveryPanel/)
  assert.match(booked, /href="\/admin\/stock\/shipments\/parcel\?lang=vi"[^>]*>.*?WH\/VD\/0001/)
  assert.match(booked, /data-ui="badge"[^>]*data-tone="info"[\s\S]*?Chờ bàn giao/)
  assert.match(booked, /GHN203000001/)
  assert.match(booked, /12 Test Street, Ba Đình, Hà Nội/)
  assert.match(booked, /300\.000\s₫ · stock_backend\.shipment\.codMode\.carrier/)
  assert.match(booked, /delivery\.fees<\/dt><dd[^>]*>29\.500\s₫/)
  assert.match(booked, /stock_backend\.shipment\.notReady/)
  assert.match(booked, /stock_backend\.shipment\.open/)
  assert.doesNotMatch(
    rail({ create: false, draft: null, parcel: parcel(), step: 'handOver' }),
    /shipment\.notReady/,
  )
  // No parcel: what it would start with, and no second way to make it.
  const fresh = rail(making)
  assert.match(fresh, /stock_backend\.shipment\.noParcel/)
  assert.match(fresh, /Buyer · \+84901234567/)
  assert.match(fresh, /Giao Hàng Nhanh · stock_backend\.shipment\.standardService · 24\.500\s₫/)
  assert.doesNotMatch(fresh, /createShipment/)
})

test("K48 the delivery's facts: its customer alone at half the row, then where, when and as what four across", () => {
  const body = html(transfer.body!(context(making)))
  assert.match(
    body,
    /<dl data-ui="description-list" data-columns="2">.*?kind\.customer.*?Buyer.*?<\/dl><div data-ui="four-across">.*?field\.sourceLocation.*?field\.destinationLocation.*?transfer\.scheduled\.outgoing.*?field\.operationType.*?Giao hàng/s,
  )
  // A transfer dealing with no one starts at its places.
  assert.match(
    html(transfer.body!(context(null, {}, { record: { id: 't', name: 'T', state: 'assigned', moves: [] } }))),
    /modal\.information.*?<div data-ui="four-across"><div[^>]*><dl[^>]*>.*?field\.sourceLocation/s,
  )
})

test('done quantities read as what the operation did: shipped, received or moved', () => {
  const label = (kind: string | null, code?: string) =>
    productsGridConfig(
      context(null, {}, { kind, record: { id: 't', state: 'assigned', moves: [], pickingTypeCode: code } }),
    ).columns.find((column) => column.key === 'quantity')!.label
  assert.equal(label('outgoing'), 'stock_backend.modal.quantity.outgoing')
  assert.equal(label('incoming'), 'stock_backend.modal.quantity.incoming')
  assert.equal(label('internal'), 'stock_backend.modal.quantity.internal')
  assert.equal(label(null, 'outgoing'), 'stock_backend.modal.quantity.outgoing')
  assert.equal(label(null), 'stock_backend.modal.quantity')
})
