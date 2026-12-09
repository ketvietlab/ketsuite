import { randomUUID } from 'node:crypto'
import { json, text } from '@ketvietlab/ketjs'
import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { optionalRead } from '../../backend/optional-read.ts'
import { RECORD_NEW_ID } from '../../../ui/record-islands.tsx'
import { USER_RECORD_LABELS } from '../../user/modal-labels.ts'

/**
 * What a bill of materials page renders from: the version, what this reader may do with it in
 * its state, and the choices its two grids offer.
 */
export const bomContext =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const creating = params.id === RECORD_NEW_ID
    if (!(await ctx.allows(creating ? 'manufacturing.saveBom' : 'manufacturing.getBom', url, req)))
      return text('Forbidden', { status: 403 })
    // A new BOM is a blank draft: nothing is stored until the first save names its id.
    const record = creating
      ? ({
          id: RECORD_NEW_ID,
          state: 'draft',
          version: 1,
          productQty: '1',
          consumption: 'warning',
          lines: [],
          operations: [],
          byproducts: [],
          versions: [],
        } satisfies Row)
      : ((await ctx.call('manufacturing.getBom', { id: params.id }, url, req)) as Row | null)
    if (!record) return text('Not found', { status: 404 })
    const may = (fn: string) => ctx.allows(`manufacturing.${fn}`, url, req)
    const state = String(record.state)
    const [saveBom, submitBom, approveBom, rejectBom, newBomVersion, archiveBom] = await Promise.all(
      ['saveBom', 'submitBom', 'approveBom', 'rejectBom', 'newBomVersion', 'archiveBom'].map(may),
    )
    const productIds = [
      String(record.productId),
      ...((record.lines as Row[]) ?? []).map((line) => String(line.productId)),
      ...((record.byproducts as Row[]) ?? []).map((line) => String(line.productId)),
    ].filter((id) => id !== 'undefined' && id !== 'null')
    // The people who sent and approved each version, named on the rail when this reader may read users.
    const people = [
      ...new Set(
        ((record.versions as Row[]) ?? [])
          .flatMap((version) => [version.requestedBy, version.approvedBy])
          .filter((id): id is string => typeof id === 'string' && id !== ''),
      ),
    ]
    // The product page and the variant page are linked back only for a reader who may open them.
    const opens = async (fn: string) =>
      Boolean(ctx.manifest.functions?.[fn]) && (await ctx.allows(fn, url, req))
    const [workCenters, units, referenced, products, users, productPage, variantPage] = await Promise.all([
      optionalRead<Row[]>(ctx, 'manufacturing.listWorkCenters', { includeArchived: true }, url, req, []),
      optionalRead<Row[]>(ctx, 'uom.listUnits', {}, url, req, []),
      optionalRead<Row[]>(ctx, 'product.listVariants', { ids: [...new Set(productIds)] }, url, req, []),
      optionalRead<Row[]>(ctx, 'product.listVariants', { limit: 100 }, url, req, []),
      people.length
        ? optionalRead<Row[]>(ctx, 'user.listUsers', { ids: people, includeArchived: true }, url, req, [])
        : Promise.resolve([] as Row[]),
      creating ? Promise.resolve(false) : opens('product.getTemplate'),
      creating ? Promise.resolve(false) : opens('product.getVariant'),
    ])
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const manifest = await ctx.live(req)
    return json({
      data: {
        record,
        lang,
        draftId: randomUUID(),
        can: {
          save: saveBom && state === 'draft',
          submit: !creating && submitBom && state === 'draft',
          approve: approveBom && state === 'review',
          reject: rejectBom && state === 'review',
          newVersion: newBomVersion && state === 'active',
          archive: !creating && archiveBom && ['draft', 'active'].includes(state),
          products: await ctx.allows('product.listVariants', url, req),
          productPage,
          variantPage,
        },
        choices: {
          // An archived center stays named on the operations that already use it.
          workCenters: workCenters.filter(
            (row) =>
              row.active !== false ||
              ((record.operations as Row[]) ?? []).some((operation) => operation.workCenterId === row.id),
          ),
          units,
          people: users.map((user) => ({
            id: String(user.id),
            name: String(user.name ?? user.login ?? user.id),
          })),
          products: [...referenced, ...products].filter(
            (row, index, all) => all.findIndex((other) => other.id === row.id) === index,
          ),
        },
      },
      messages: {
        ...Object.fromEntries(
          Object.entries(manifest.messages?.[lang] ?? {}).filter(
            ([key]) =>
              key.startsWith('manufacturing_backend.') ||
              key.startsWith('manufacturing.error.') ||
              key.startsWith('backend.relation.'),
          ),
        ),
        ...USER_RECORD_LABELS[lang],
      },
    })
  }
