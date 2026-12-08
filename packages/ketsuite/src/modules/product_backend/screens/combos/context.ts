// The record modal's one read: the combo (or the defaults of a new one), the SKUs it may
// offer, what the viewer may do with it and the words the modal needs.

import { randomUUID } from 'node:crypto'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { effectiveFunctionKeys, AUTHORIZATION_READ_EFFECTS } from '../../../user/authorization.ts'
import type { ComboModalData } from './types.ts'
import { COMBO_READ_EFFECTS, comboData, text } from './usage.ts'

export const COMBO_CONTEXT_EFFECTS = [...COMBO_READ_EFFECTS, ...AUTHORIZATION_READ_EFFECTS]

export async function comboContextHandler(ctx: Ctx, args: Row) {
  if (!ctx.actor) return null
  const allowed = await effectiveFunctionKeys(ctx, ctx.actor)
  const can = (fn: string) => allowed === null || allowed.includes(fn)
  if (!can('product.listCombos') || (!args.id && !can('product.saveCombo'))) return null
  const data = await comboData(ctx),
    current = args.id ? data.combos.find((row) => row.id === args.id) : undefined
  if (args.id && !current) return null
  const active = current?.active !== false
  const heldItems = current
    ? data.items
        .filter((row) => row.comboId === current.id)
        .sort((a, b) => Number(a.sequence) - Number(b.sequence))
    : []
  const heldIds = new Set(heldItems.map((item) => text(item.productId)))
  const usage = current ? data.usage(text(current.id)) : { products: 0, names: [] }
  const modal: ComboModalData = {
    lang: args.locale === 'en' ? 'en' : 'vi',
    record: {
      id: current ? text(current.id) : randomUUID(),
      name: text(current?.name),
      active,
      revisionId: text(current?.revisionId),
      items: heldItems.map((row) => ({
        id: text(row.id),
        productId: text(row.productId),
        extraPrice: text(row.extraPrice),
      })),
    },
    choices: data.skus.flatMap((row) => {
      const template = data.products.find((template) => template.id === row.templateId)
      if (
        !template ||
        template.type === 'combo' ||
        (!heldIds.has(text(row.id)) &&
          (row.active === false || template.active === false || template.saleOk === false))
      )
        return []
      return [{ value: text(row.id), label: `${text(row.defaultCode)} · ${text(template.name)}` }]
    }),
    permissions: {
      edit: active && can('product.saveCombo'),
      lifecycle: can('product.setComboActive') && (!active || usage.products === 0),
    },
    usage,
  }
  const messages = Object.fromEntries(
    Object.entries(ctx.manifest.messages?.[modal.lang] ?? {})
      .filter(
        ([key]) =>
          key.startsWith('product_backend.combo.') ||
          key.startsWith('product.error.combo.') ||
          key.startsWith('recordModal.') ||
          key.startsWith('backend.validation.'),
      )
      .map(([key, value]) => [key, typeof value === 'string' ? value : String(value.other ?? key)]),
  )
  return { data: modal, messages }
}
