// The record modal's one read: the import receipt (or the defaults of a new import), what the
// viewer may do with it and the words the modal needs.

import { randomUUID } from 'node:crypto'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { readProductImport } from '../../../product/import/history.ts'
import { importTimezone, importPermissions } from './access.ts'
import { IMPORT_EXPORT_PATH } from './paths.ts'
import type { ImportModalData } from './types.ts'

export async function importContextHandler(ctx: Ctx, args: Row) {
  const allowed = await importPermissions(ctx)
  if (!allowed.read || (!args.id && !allowed.create)) return null
  const lang = args.locale === 'en' ? 'en' : 'vi'
  const detail = args.id ? await readProductImport(ctx, { id: args.id, locale: lang }) : null
  if (args.id && !detail?.record) return null
  const record = (detail?.record ?? { id: randomUUID(), name: '', data: '' }) as ImportModalData['record']
  if (record.actor)
    record.actorName = String(
      (await ctx.db.select('user.User', { id: record.actor }))[0]?.name ?? record.actor,
    )
  const query = new URLSearchParams({ lang, ...(ctx.scope.company ? { company: ctx.scope.company } : {}) })
  const items = ((detail?.items ?? []) as Row[]).map((item) => ({
    ...item,
    href: item.exists
      ? `/admin/product/templates/${encodeURIComponent(String(item.templateId))}?${query}`
      : '',
  }))
  const data: ImportModalData = {
    lang,
    timezone: await importTimezone(ctx),
    record,
    items,
    permissions: { create: allowed.create },
    download: `${IMPORT_EXPORT_PATH}?${query}`,
  }
  const messages = Object.fromEntries(
    Object.entries(ctx.manifest.messages?.[lang] ?? {})
      .filter(
        ([key]) =>
          key.startsWith('product_backend.import.') ||
          key.startsWith('product.error.import.') ||
          key.startsWith('recordModal.'),
      )
      .map(([key, value]) => [key, typeof value === 'string' ? value : String(value.other ?? key)]),
  )
  return { data, messages }
}
