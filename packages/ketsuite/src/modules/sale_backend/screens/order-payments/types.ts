export type PaymentRow = {
  id: string
  name: string
  kind: 'deposit' | 'invoice' | 'refund'
  method?: string
  amount: string
  date: string
  state: 'requested' | 'recorded' | 'reconciled' | 'cancelled' | 'legacy'
  approval?: string
  actor?: string
  reference?: string
  note?: string
  cancelReason?: string
  own: boolean
}

export type OrderPayments = {
  items: PaymentRow[]
  sources: Array<{ id: string; name: string; kind: string; method?: string; available: string }>
  currency: string
  total: string
  received: string
  applied: string
  unapplied: string
}
