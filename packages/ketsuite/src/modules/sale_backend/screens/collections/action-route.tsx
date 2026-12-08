import { randomUUID } from 'node:crypto'
import { text, type Route, type Row, type ServeContext } from '@ketvietlab/ketjs'
import { adminPage, inLocale } from '../../../backend/screen.ts'
import { formRefusal, readForm, seeOther } from '../../../backend/forms.ts'
import { actionFields } from './action-fields.tsx'
import { actionInput } from './action-input.ts'
import { loadAction, startingValues } from './action-load.ts'
import { actionPage } from './action-page.tsx'
import { collectionActions, collectionFormSchemas, type CollectionAction } from './forms.ts'
import { COLLECTION_PATH } from './paths.ts'

const str = (value: unknown) => String(value ?? '')

/** A POST from another origin is refused: the page is a form, and a form can be posted from anywhere. */
function sameOrigin(req: Parameters<Route>[1]): boolean {
  if (!req.headers.origin) return true
  try {
    return new URL(String(req.headers.origin)).host === req.headers.host
  } catch {
    return false
  }
}

/** One action: GET draws its form, POST runs its command and goes back to the workspace. */
export const collectionActionRoute =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    const action = params.action as CollectionAction,
      spec = collectionActions[action]
    if (!spec) return text('Not found', { status: 404 })
    if (!['GET', 'POST'].includes(req.method ?? 'GET')) return text('GET or POST', { status: 405 })
    if (!(await ctx.allows(spec.fn, url, req)) || !(await ctx.allows('sale.getCollectionChoices', url, req)))
      return text('Forbidden', { status: 403 })
    if (req.method === 'POST' && !sameOrigin(req)) return text('Forbidden', { status: 403 })
    const _ = ctx.translate(ctx.localeOf(url, req))
    const state = await loadAction(ctx, url, req, action)
    if (!state) return text('Not found', { status: 404 })
    const { choices, current, id } = state
    const refusal = formRefusal(_)
    const fieldErrors: Record<string, string> = {}
    let qr: Row | undefined
    let values = startingValues(action, state, url)
    if (req.method === 'POST') {
      values = await readForm(req)
      if (refusal.check(collectionFormSchemas[action]!, values)) {
        const built = await actionInput(ctx, url, req, _, action, values, id)
        if (built.errors.length) refusal.add(built.errors)
        if (!refusal.refused()) {
          const result = (await ctx.call(spec.fn, built.input, url, req)) as Row
          if (result.ok === true && action === 'qr') qr = result
          else if (result.ok === true)
            return seeOther(
              inLocale(
                url,
                `${COLLECTION_PATH}${values.orderId ? `?orderId=${encodeURIComponent(values.orderId)}` : ''}`,
              ),
            )
          if (result.ok !== true) {
            const errors = (result.errors as Row[]) ?? []
            const say = (error: Row) => _(str(error.messageKey ?? error.message ?? error.code))
            for (const error of errors) if (error.field) fieldErrors[str(error.field)] = say(error)
            refusal.add(errors.map(say))
          }
        }
      }
    }
    const fields = await actionFields({
      ctx,
      url,
      req,
      _,
      action,
      choices,
      current,
      values,
      error: (name) => refusal.error(name) ?? fieldErrors[name],
    })
    return adminPage(ctx, url, req, {
      title: `sale_backend.collection.${action}`,
      body: (_, frame) =>
        actionPage({
          _,
          frame,
          url,
          action,
          fields,
          errors: refusal.sentences(),
          hidden: {
            id: values.id || id,
            requestId: values.requestId || randomUUID(),
            expectedRevision: values.expectedRevision || '0',
          },
          current,
          choices,
          qr,
        }),
    })
  }
