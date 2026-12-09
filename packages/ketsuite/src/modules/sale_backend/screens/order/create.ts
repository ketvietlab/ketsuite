import { randomUUID } from 'node:crypto'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { readForm } from '../../../backend/forms.ts'
import { optional } from '../../../backend/screen.ts'

export const createQuotation = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
): Promise<unknown> => {
  const form = await readForm(req)
  return ctx.call(
    'sale.createOrder',
    {
      id: randomUUID(),
      partnerId: form.partnerId ?? '',
      warehouseId: form.warehouseId ?? '',
      ...optional(form, 'clientOrderRef'),
      ...optional(form, 'pricelistId'),
      ...optional(form, 'paymentTermId'),
      ...optional(form, 'validityDate'),
      ...optional(form, 'notes'),
    },
    url,
    req,
  )
}
