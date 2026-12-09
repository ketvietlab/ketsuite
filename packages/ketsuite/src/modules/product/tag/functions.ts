import { randomUUID } from 'node:crypto'
import { KetError, defineFn, translator } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { lockTags, tagFailure, tagNameKey, tagRefusal } from './policy.ts'
import { fold } from '../search/text-fold.ts'
export async function saveTagHandler(ctx: Ctx, args: Row) {
  const name = String(args.name ?? '')
    .trim()
    .normalize('NFC')
  if (!name) return tagRefusal('name', 'required')
  if ([...name].length > 30) return tagRefusal('name', 'tooLong')
  try {
    return await ctx.tx(async (tx) => {
      const current = (await lockTags(tx, [String(args.id)]))[0]
      if (current?.active === false) return tagRefusal('id', 'inactive')
      if (current && args.expectedRevisionId !== current.revisionId)
        return tagRefusal('expectedRevisionId', 'conflict')
      const nameKey = tagNameKey(name)
      if ((await tx.db.select('product.Tag', { nameKey })).some((row) => row.id !== args.id))
        return tagRefusal('name', 'duplicateName')
      const values = { name, nameKey, active: true, revisionId: randomUUID() }
      if (current) await tx.db.update('product.Tag', { id: args.id }, values)
      else await tx.db.insert('product.Tag', { id: args.id, ...values })
      return { ok: true, id: args.id }
    })
  } catch (error) {
    const refused = tagFailure(error)
    if (refused) return refused
    throw error
  }
}
export async function setTagActiveHandler(ctx: Ctx, args: Row) {
  return ctx.tx(async (tx) => {
    const row = (await lockTags(tx, [String(args.id)]))[0]
    if (!row) return tagRefusal('id', 'missing')
    if (args.expectedRevisionId !== row.revisionId) return tagRefusal('expectedRevisionId', 'conflict')
    await tx.db.update('product.Tag', { id: args.id }, { active: args.active, revisionId: randomUUID() })
    return { ok: true, id: args.id }
  })
}
/**
 * A tag written from a picker (the product page's tag field): a typed name becomes a new
 * tag, and the picker's own **Edit** command renames one it lists. It keeps the rules of
 * `saveTag` (30 characters, a name no other tag holds, archived ones included, an archived
 * tag is restored before renaming). The picker sends no revision, so a rename carries the
 * one the tag has when it is read; a change landing in between is still refused as a
 * conflict under the row lock. A refusal is thrown with its message in the caller's
 * language, because the picker shows an error it is answered with and would read a
 * returned `{ ok: false }` as a saved record.
 */
export async function createTagHandler(ctx: Ctx, args: Row) {
  const say = translator(ctx.manifest, args.lang === 'en' ? 'en' : 'vi')
  const refuse = (code: string): never => {
    throw new KetError({ code: 'E_PRODUCT_TAG_REFUSED', module: 'product', message: say(code) })
  }
  const current = (await ctx.db.select('product.Tag', { id: args.id }))[0]
  const saved = await saveTagHandler(ctx, {
    id: args.id,
    name: args.name,
    ...(current ? { expectedRevisionId: current.revisionId } : {}),
  })
  if ('errors' in saved) refuse(saved.errors[0]?.code ?? 'product.error.tag.required')
  return {
    id: args.id,
    name: String(args.name ?? '')
      .trim()
      .normalize('NFC'),
  }
}
export async function listTagsHandler(ctx: Ctx, args: Row) {
  const ids = Array.isArray(args.ids) ? new Set(args.ids.map(String)) : null
  const needle = fold(String(args.search ?? '').trim())
  const rows = (await ctx.db.select('product.Tag'))
    .filter((row) => (ids ? ids.has(String(row.id)) : args.includeArchived === true || row.active !== false))
    .filter((row) => !needle || fold(String(row.name)).includes(needle))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'vi'))
  return typeof args.limit === 'number' && args.limit > 0 ? rows.slice(0, args.limit) : rows
}
export const tagFunctions = {
  saveTag: defineFn({
    input: { id: 'id', name: 'text', expectedRevisionId: 'text?' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:product.Tag', 'write:product.Tag'],
    idempotent: true,
    agent: true,
    handler: saveTagHandler,
  }),
  setTagActive: defineFn({
    input: { id: 'id', active: 'bool', expectedRevisionId: 'text' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:product.Tag', 'write:product.Tag'],
    idempotent: true,
    agent: true,
    handler: setTagActiveHandler,
  }),
  createTag: defineFn({
    input: { id: 'id', name: 'text', lang: 'text?' },
    output: { id: 'id', name: 'text' },
    effects: ['read:product.Tag', 'write:product.Tag'],
    idempotent: true,
    agent: true,
    handler: createTagHandler,
  }),
  listTags: defineFn({
    // `search` and `limit` are what a relation picker sends when it reads the list.
    input: { includeArchived: 'bool?', ids: 'json?', search: 'text?', limit: 'int?' },
    output: { id: 'id', name: 'text', active: 'bool', revisionId: 'text' },
    effects: ['read:product.Tag'],
    agent: true,
    handler: listTagsHandler,
  }),
}
