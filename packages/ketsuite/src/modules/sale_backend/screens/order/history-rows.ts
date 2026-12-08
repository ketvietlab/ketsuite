// Who changed the order and how (D7), newest first; documents link where the viewer may open them.
// Server only.

import type { Row } from '@ketvietlab/ketjs'
import { dateTime, lookup } from './read.ts'
import type { OrderRead } from './read.ts'
import type { OrderHistoryRow } from './types.ts'

export const orderHistory = async (read: OrderRead): Promise<OrderHistoryRow[] | undefined> => {
  const { record, permissions, translator, reportQuery } = read
  if (!permissions.listOrderEvents) return undefined
  const events = read.creating ? [] : await lookup(read, 'sale.listOrderEvents', { id: read.orderId })
  const documents = new Map<string, { name: string; href: string | null }>()
  for (const row of (record.invoices as Row[]) ?? [])
    documents.set(String(row.id), {
      name: String(row.name ?? row.id),
      href: permissions.viewInvoice
        ? `/admin/accounting/customer-invoices/${encodeURIComponent(String(row.id))}?${reportQuery}`
        : null,
    })
  for (const row of (record.deposits as Row[]) ?? [])
    documents.set(String(row.id), {
      name: String(row.name ?? row.id),
      href: permissions.viewInvoice
        ? `/admin/accounting/entries/${encodeURIComponent(String(row.moveId))}?${reportQuery}`
        : null,
    })
  return events.map((event) => {
    const action = translator(`sale_backend.history.action.${String(event.action)}`)
    const related = event.relatedId ? documents.get(String(event.relatedId)) : undefined
    const named = String((event.details as Row | undefined)?.name ?? '')
    return {
      id: String(event.id),
      when: dateTime(read, event.occurredAt, { dateStyle: 'medium', timeStyle: 'short' }),
      actor: String(event.actorName ?? '') || translator('sale_backend.history.system'),
      action:
        action === `sale_backend.history.action.${String(event.action)}` ? String(event.action) : action,
      detail: [related?.name ?? named, event.reason].filter(Boolean).join(' · ') || '—',
      // A copy names the quotation it came from, which the viewer reads as they read this one.
      detailHref:
        related?.href ??
        (event.action === 'copy' && event.relatedId
          ? `/admin/sales/orders/${encodeURIComponent(String(event.relatedId))}?${reportQuery}`
          : null),
    }
  })
}
