import { KetError, defineFn, defineModule } from '@ketvietlab/ketjs'

// The one piece of server state this demo app owns: a customer list shared
// between demo.tsx's own rendering (seeding orders, the closed relation-select's
// initial options) and the two functions below — so the relation-select island
// embedded in /demo2 searches and creates against a real function call, the same
// `/_ket/fn/*` contract a production relation field uses, rather than a client-only
// illusion of one.
export type Customer = { id: string; name: string; ref: string }

export const customers: Customer[] = [
  { id: 'mua-ha-riverside', name: 'Mùa Hạ Riverside', ref: 'KH-0001' },
  { id: 'cong-ty-anh-duong', name: 'Công ty Ánh Dương', ref: 'KH-0002' },
  { id: 'the-local-coffee', name: 'The Local Coffee', ref: 'KH-0003' },
  { id: 'an-nhien-retreat', name: 'An Nhiên Retreat', ref: 'KH-0004' },
  { id: 'khach-san-song-xanh', name: 'Khách sạn Sông Xanh', ref: 'KH-0005' },
  { id: 'bep-nha', name: 'Bếp Nhà', ref: 'KH-0006' },
  { id: 'nang-garden', name: 'Nắng Garden', ref: 'KH-0007' },
  { id: 'huong-viet', name: 'Hương Việt', ref: 'KH-0008' },
  { id: 'la-xanh-bistro', name: 'Lá Xanh Bistro', ref: 'KH-0009' },
  { id: 'cong-huong-studio', name: 'Cộng Hưởng Studio', ref: 'KH-0010' },
  { id: 'moc-coffee', name: 'Mộc Coffee', ref: 'KH-0011' },
  { id: 'binh-minh-hotel', name: 'Bình Minh Hotel', ref: 'KH-0012' },
]

// The seeded customers each carry an order in the demo, so they cannot be removed; one
// added from the picker can. That gives the picker's dialog a refusal to show as well.
const seeded = new Set(customers.map((customer) => customer.id))
let nextRef = customers.length + 1

export const customerName = (id: string): string => customers.find((c) => c.id === id)?.name ?? id

export const demoBackendModule = defineModule({
  name: 'demo',
  category: 'Nội bộ',
  functions: {
    // relation-select sends `search`/`limit` on every keystroke — the same shape
    // its manager.listFunction contract expects everywhere else in the app.
    listCustomers: defineFn({
      input: { search: 'text?', limit: 'int?' },
      output: { id: 'id', name: 'text', ref: 'text' },
      handler: (_ctx, args) => {
        const term = String(args.search ?? '')
          .trim()
          .toLocaleLowerCase('vi')
        const limit = typeof args.limit === 'number' && args.limit > 0 ? args.limit : 80
        return customers
          .filter(
            (customer) =>
              !term ||
              customer.name.toLocaleLowerCase('vi').includes(term) ||
              customer.ref.toLocaleLowerCase('vi').includes(term),
          )
          .slice(0, limit)
      },
    }),
    // The id relation-select posts is a client-generated uuid, decoupled from the
    // display name — the same convention every real relation manager in ketsuite
    // uses (see product.saveCategory). Saving an id the list already holds renames
    // that customer, which is what the dialog's edit form posts.
    createCustomer: defineFn({
      input: { id: 'id', name: 'text' },
      output: { ok: 'bool', id: 'id' },
      idempotent: true,
      handler: (_ctx, args) => {
        const name = String(args.name ?? '').trim()
        if (!name)
          throw new KetError({
            code: 'E_CUSTOMER_NAME_REQUIRED',
            message: 'Tên khách hàng không được để trống',
          })
        const id = String(args.id)
        const held = customers.find((customer) => customer.id === id)
        if (held) held.name = name
        else customers.push({ id, name, ref: `KH-${String(nextRef++).padStart(4, '0')}` })
        return { ok: true, id }
      },
    }),
    removeCustomer: defineFn({
      input: { id: 'id' },
      output: { ok: 'bool' },
      handler: (_ctx, args) => {
        const id = String(args.id)
        if (seeded.has(id))
          throw new KetError({
            code: 'E_CUSTOMER_HAS_ORDERS',
            message: 'Khách hàng đã có đơn hàng nên không xóa được',
          })
        const at = customers.findIndex((customer) => customer.id === id)
        if (at >= 0) customers.splice(at, 1)
        return { ok: true }
      },
    }),
  },
})
