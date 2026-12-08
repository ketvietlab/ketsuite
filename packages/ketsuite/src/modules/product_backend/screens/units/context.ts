// The record modal's one read: the unit (or the defaults of a new one), the units it may count
// in, what uses it, what the viewer may do and the words the modal needs.

import type { Ctx, Row } from '@ketvietlab/ketjs'
import { formIssueMessages } from '../../../backend/forms.ts'
import { formatNumber } from '../../../../ui/number-format.ts'
import { AUTHORIZATION_EFFECTS, effectiveFunctionKeys } from '../../../user/authorization.ts'
import { PRODUCT_RECORD_LABELS } from '../../record-labels.ts'
import { readUnitUsage, unitRowsOf } from '../../units.ts'
import type { UnitUsage } from '../../units.ts'
import { UNIT_READ_FN } from './paths.ts'
import { UNIT_READ_EFFECTS } from './read.ts'
import type { UnitModalData } from './types.ts'

export const UNIT_CONTEXT_EFFECTS = [
  ...AUTHORIZATION_EFFECTS.filter((effect) => !effect.startsWith('write:')),
  ...UNIT_READ_EFFECTS,
]

/** The record modal's data for unit `id`, or for a new unit when `id` is absent. */
export const unitModalData = (
  units: readonly Row[],
  usage: UnitUsage,
  id: string | null,
  options: { lang: 'vi' | 'en'; editable: boolean },
): UnitModalData | null => {
  const rows = unitRowsOf(units, usage)
  const unit = id === null ? null : rows.find((row) => row.id === id)
  if (id !== null && !unit) return null
  const number = (value: number | string) => formatNumber(options.lang, value, 3)
  // A unit's chain is its parent path: a unit whose chain passes through this one counts in it.
  const chainOf = new Map(units.map((row) => [String(row.id), String(row.parentPath ?? '').split('/')]))
  const counted = Boolean(unit && rows.some((row) => row.referenceId === unit.id))
  const references = rows
    .filter(
      (row) =>
        row.id === unit?.referenceId ||
        (row.active &&
          row.referenceId === null &&
          !counted &&
          (!unit || !(chainOf.get(row.id) ?? [row.id]).includes(unit.id))),
    )
    .map((row) => ({
      value: row.id,
      label: row.referenceId ? `${row.name} · ${number(row.rootQuantity)} ${row.family}` : row.name,
    }))
  const archived = options.lang === 'en' ? 'archived' : 'lưu trữ'
  return {
    lang: options.lang,
    editable: options.editable,
    record: unit
      ? {
          id: unit.id,
          name: unit.name,
          referenceId: unit.referenceId ?? '',
          factor: unit.factor === null ? '' : String(Number(unit.factor)),
          active: unit.active,
        }
      : { id: '', name: '', referenceId: '', factor: '', active: true },
    references,
    usage: unit
      ? {
          products: unit.products,
          packagings: unit.packagings,
          locked: unit.locked,
          inUse: unit.locked || unit.products > 0 || unit.packagings > 0,
        }
      : { products: 0, packagings: 0, locked: false, inUse: false },
    derived: unit
      ? rows
          .filter((row) => row.referenceId === unit.id)
          .map((row) => (row.active ? row.name : `${row.name} (${archived})`))
      : [],
    conversion: unit?.referenceId ? { quantity: unit.rootQuantity, root: unit.family } : null,
  }
}

export async function unitContextHandler(ctx: Ctx, args: Row) {
  const allowed = ctx.actor ? await effectiveFunctionKeys(ctx, ctx.actor) : []
  const can = (fn: string): boolean => allowed === null || allowed.includes(fn)
  const editable = can('uom.saveUnit')
  if (args.id ? !can(UNIT_READ_FN) : !editable) return null
  const lang = args.locale === 'en' ? 'en' : 'vi'
  const data = unitModalData(
    await ctx.db.select('uom.Unit'),
    await readUnitUsage(ctx),
    args.id ? String(args.id) : null,
    { lang, editable },
  )
  if (!data) return null
  const messages = Object.fromEntries(
    Object.entries(ctx.manifest.messages?.[lang] ?? {})
      .filter(([key]) => key.startsWith('product_backend.uom.') || key.startsWith('uom.error.'))
      .map(([key, message]) => [
        key,
        typeof message === 'string' ? message : String(message.other ?? Object.values(message)[0] ?? key),
      ]),
  )
  return {
    data,
    messages: { ...messages, ...formIssueMessages(ctx.manifest, lang), ...PRODUCT_RECORD_LABELS[lang] },
  }
}
