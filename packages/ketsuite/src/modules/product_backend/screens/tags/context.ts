// The record modal's one read: the tag (or the defaults of a new one), what the viewer may
// do with it and the words the modal needs.

import { randomUUID } from 'node:crypto'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { effectiveFunctionKeys, AUTHORIZATION_READ_EFFECTS } from '../../../user/authorization.ts'
import type { TagModalData } from './types.ts'
import { TAG_READ_EFFECTS, tagData, text } from './usage.ts'

export const TAG_CONTEXT_EFFECTS = [...TAG_READ_EFFECTS, ...AUTHORIZATION_READ_EFFECTS]

export async function tagContextHandler(ctx: Ctx, args: Row) {
  if (!ctx.actor) return null
  const allowed = await effectiveFunctionKeys(ctx, ctx.actor)
  const can = (fn: string) => allowed === null || allowed.includes(fn)
  if (!can('product.listTags') || (!args.id && !can('product.saveTag'))) return null
  const data = await tagData(ctx),
    current = args.id ? data.tags.find((row) => row.id === args.id) : undefined
  if (args.id && !current) return null
  const active = current?.active !== false
  const modal: TagModalData = {
    lang: args.locale === 'en' ? 'en' : 'vi',
    record: {
      id: current ? text(current.id) : randomUUID(),
      name: text(current?.name),
      active,
      revisionId: text(current?.revisionId),
    },
    permissions: { edit: active && can('product.saveTag'), lifecycle: can('product.setTagActive') },
    usage: current ? data.usage(text(current.id)) : { products: 0, names: [] },
  }
  const messages = Object.fromEntries(
    Object.entries(ctx.manifest.messages?.[modal.lang] ?? {})
      .filter(
        ([key]) =>
          key.startsWith('product_backend.tag.') ||
          key.startsWith('product.error.tag.') ||
          key.startsWith('recordModal.') ||
          key.startsWith('backend.validation.'),
      )
      .map(([key, value]) => [key, typeof value === 'string' ? value : String(value.other ?? key)]),
  )
  return { data: modal, messages }
}
