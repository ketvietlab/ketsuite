import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { optionalRead } from '../../../backend/optional-read.ts'
import type { AnyRow } from '../../../backend/screen.ts'

type Translator = ReturnType<ServeContext['translate']>

/** The choices the list's filter bar names (D19): salespeople, teams, customers and products. */
export const orderFilterChoices = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  _: Translator,
  quotations: boolean,
) => {
  const choices = await optionalRead<AnyRow | null>(
    ctx,
    'sale.getOrderFilterChoices',
    { quotations },
    url,
    req,
    null,
  )
  if (!choices) return undefined
  const pick = (rows: unknown) =>
    ((rows as AnyRow[] | undefined) ?? []).map((row) => ({ value: String(row.id), label: String(row.name) }))
  return {
    userId: pick(choices.salespeople),
    teamId: ((choices.teams as AnyRow[] | undefined) ?? []).map((row) => ({
      value: String(row.id),
      label:
        row.active === false ? `${String(row.name)} (${_('sale_backend.team.archived')})` : String(row.name),
    })),
    partnerId: pick(choices.customers),
    ...(quotations ? {} : { templateId: pick(choices.products) }),
  }
}
