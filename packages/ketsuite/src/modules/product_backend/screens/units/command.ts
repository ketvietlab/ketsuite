// The save behind the unit's record modal: `POST {id, name, referenceId, factor, active}` →
// `{ ok, value }`. `value` is `{ ok: true, id }` or `{ ok: false, errors }` with the modal's
// field names and the viewer's words. A unit still the unit of an active product stays active:
// archiving it would leave those products on a unit no one can choose.
import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { json, text } from '@ketvietlab/ketjs'
import type { Route, RouteEntry, ServeContext } from '@ketvietlab/ketjs'
import { parseLocaleNumber } from 'faifo-design'
import { formRefusal, formRefusalIssues } from '../../../backend/forms.ts'
import { UNIT_CONTEXT_FN } from './paths.ts'
import { crossSite } from '../../route-support.ts'
import { UNIT_NAME_MAX, unitForm } from './form.ts'
import type { UnitModalData } from './types.ts'

const MAX_BODY_BYTES = 16 * 1024

const readBody = async (req: IncomingMessage): Promise<Record<string, unknown> | null> => {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Uint8Array).byteLength
    if (size > MAX_BODY_BYTES) return null
    chunks.push(chunk as Uint8Array)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

type Issue = { field: string | null; code: string; message: string }
const refused = (issues: Issue[]) => json({ ok: true, value: { ok: false, errors: issues } })

/** The domain's field names, as the modal's form names them. */
const FORM_FIELD: Record<string, string> = { relativeUomId: 'referenceId', relativeFactor: 'factor' }

/**
 * A posted quantity as a plain decimal above 0, or `null`. The number field's runtime has
 * already put its plain decimal ("0.5") in the form; text that is not one yet (a request that
 * did not come from the modal) is read in the reader's language by `parseLocaleNumber`.
 */
export const unitFactor = (raw: string, lang: 'vi' | 'en'): string | null => {
  const typed = raw.trim()
  // The modal posts the canonical plain decimal: "0.125" is 0.125, whatever the language, so a plain
  // decimal is read as it stands. Only text that is not one ("0,125", "1.250.000") is read in the
  // reader's language. A raw request that posts "1.000" therefore means 1, not one thousand.
  const plain = /^\d+(\.\d+)?$/u.test(typed) ? typed : parseLocaleNumber(typed, lang)
  return plain && Number(plain) > 0 ? plain : null
}

export const unitCommandRoute: RouteEntry =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'POST') return text('POST', { status: 405 })
    if (crossSite(req)) return text('Forbidden', { status: 403 })
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const _ = ctx.translate(lang)
    const body = await readBody(req)
    const id = typeof body?.id === 'string' && body.id ? body.id : null
    if (!body || (body.id != null && !id) || typeof body.name !== 'string')
      return json({ ok: false, error: { message: _('product_backend.uom.error.invalid') } }, { status: 400 })
    let context: { data: UnitModalData } | null
    try {
      context = (await ctx.call(UNIT_CONTEXT_FN, { ...(id ? { id } : {}), locale: lang }, url, req)) as {
        data: UnitModalData
      } | null
    } catch {
      context = null
    }
    if (!context?.data.editable)
      return json({ ok: false, error: { message: _('product_backend.uom.error.denied') } }, { status: 403 })
    const current = context.data
    // A long name keeps the code the unit screen has always answered with.
    // A unit in use answers 409 `inUse` below first, whatever its name's length.
    if (!(id && current.usage.inUse) && body.name.trim().length > UNIT_NAME_MAX)
      return refused([
        {
          field: 'name',
          code: 'nameLength',
          message: _('product_backend.uom.error.nameLength', { max: UNIT_NAME_MAX }),
        },
      ])
    // The one schema the modal checked before sending: the same rule, applied again here.
    const refusal = formRefusal(_)
    const values = refusal.check(unitForm, { ...body, active: body.active !== false })
    if (!values) return refused(formRefusalIssues(refusal, unitForm))
    const { name } = values
    const referenceId = values.referenceId ?? ''
    const factor = referenceId ? unitFactor(values.factor ?? '', lang) : '1'
    // Units are named and counted on every product, packaging and document that uses them:
    // once in use, the name and the conversion stay (P34).
    if (id && current.usage.inUse) {
      const kept = current.record
      const changed =
        name !== kept.name ||
        referenceId !== kept.referenceId ||
        (referenceId !== '' && (factor === null || Number(factor) !== Number(kept.factor)))
      if (changed)
        return json(
          {
            ok: false,
            error: {
              message: _('product_backend.uom.error.inUse'),
              issues: [{ field: 'name', code: 'inUse', message: _('product_backend.uom.error.inUse') }],
            },
          },
          { status: 409 },
        )
    }
    const issues: Issue[] = []
    if (referenceId && !current.references.some((choice) => choice.value === referenceId))
      issues.push({
        field: 'referenceId',
        code: 'reference',
        message: _('product_backend.uom.error.reference'),
      })
    if (factor === null)
      issues.push({ field: 'factor', code: 'factor', message: _('product_backend.uom.error.factor') })
    const active = values.active
    // Archived units leave every choice, so no product or packaging may still need one.
    if (id && !active && current.record.active && current.usage.products + current.usage.packagings > 0)
      issues.push({
        field: 'active',
        code: 'archiveUsed',
        message: _('product_backend.uom.error.archiveUsed', {
          count: current.usage.products + current.usage.packagings,
        }),
      })
    if (issues.length) return refused(issues)
    let result: { ok?: boolean; id?: string; errors?: unknown }
    try {
      result = (await ctx.call(
        'uom.saveUnit',
        {
          id: id ?? randomUUID(),
          name,
          relativeUomId: referenceId || null,
          relativeFactor: factor,
          active,
        },
        url,
        req,
      )) as typeof result
    } catch {
      return json({ ok: false, error: { message: _('product_backend.uom.error.denied') } }, { status: 403 })
    }
    if (result.ok) return json({ ok: true, value: { ok: true, id: result.id } })
    const errors = Array.isArray(result.errors) ? (result.errors as Array<Record<string, unknown>>) : []
    return refused(
      errors.map((error) => {
        const field = typeof error.field === 'string' ? (FORM_FIELD[error.field] ?? error.field) : null
        const code = typeof error.code === 'string' ? error.code : ''
        const params = (error.params && typeof error.params === 'object' ? error.params : {}) as Record<
          string,
          unknown
        >
        const known = code ? _(code, params) : code
        return {
          field,
          code: code || 'invalid',
          message:
            known && known !== code
              ? known
              : field === 'referenceId'
                ? _('product_backend.uom.error.reference')
                : field === 'factor'
                  ? _('product_backend.uom.error.factor')
                  : _('product_backend.uom.error.invalid'),
        }
      }),
    )
  }
