// What a web order tells the salesperson who opens it.
//
// Sale has no place for a receiver, a ward or a wished-for delivery time, and
// the order screen shows its notes, so the storefront writes them there in the
// site's own language. The cart keeps every value as data too; the note is what
// a person reads, not what code parses.

type Labels = {
  source: (site: string) => string
  customer: (details: string) => string
  address: (address: string) => string
  receiver: (details: string) => string
  deliveryTime: (time: string) => string
  cod: string
  note: (note: string) => string
  lineNote: (product: string, note: string) => string
}

const LABELS: Record<'vi' | 'en', Labels> = {
  vi: {
    source: (site) => `Đơn đặt qua website ${site}`,
    customer: (details) => `Người đặt: ${details}`,
    address: (address) => `Giao đến: ${address}`,
    receiver: (details) => `Người nhận: ${details}`,
    deliveryTime: (time) => `Thời gian giao mong muốn: ${time}`,
    cod: 'Thu tiền: COD (thu khi giao hàng)',
    note: (note) => `Ghi chú của khách: ${note}`,
    lineNote: (product, note) => `Ghi chú cho ${product}: ${note}`,
  },
  en: {
    source: (site) => `Ordered on the website ${site}`,
    customer: (details) => `Ordered by: ${details}`,
    address: (address) => `Deliver to: ${address}`,
    receiver: (details) => `Receiver: ${details}`,
    deliveryTime: (time) => `Preferred delivery time: ${time}`,
    cod: 'Collection: COD (cash on delivery)',
    note: (note) => `Customer note: ${note}`,
    lineNote: (product, note) => `Note for ${product}: ${note}`,
  },
}

export type OrderNoteInput = {
  locale: unknown
  site: string
  customer: { name: string; phone: string; email: string | null }
  address: string
  receiver: { name: string; phone: string } | null
  deliveryTime: string | null
  paymentMethod: 'cod'
  note: string | null
  lineNotes: Array<{ product: string; note: string }>
}

export const orderNotes = (input: OrderNoteInput): string => {
  const labels = LABELS[input.locale === 'en' ? 'en' : 'vi']
  const details = (...parts: Array<string | null>) => parts.filter(Boolean).join(' · ')
  return [
    labels.source(input.site),
    labels.customer(details(input.customer.name, input.customer.phone, input.customer.email)),
    labels.address(input.address),
    input.receiver ? labels.receiver(details(input.receiver.name, input.receiver.phone)) : null,
    input.deliveryTime ? labels.deliveryTime(input.deliveryTime) : null,
    labels.cod,
    input.note ? labels.note(input.note) : null,
    ...input.lineNotes.map((line) => labels.lineNote(line.product, line.note)),
  ]
    .filter(Boolean)
    .join('\n')
}
