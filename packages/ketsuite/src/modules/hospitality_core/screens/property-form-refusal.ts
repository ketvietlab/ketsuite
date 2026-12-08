import type { Translator } from '@ketvietlab/ketjs'
import { formRefusal } from '../../backend/forms.ts'
import { propertyProfileFormSchema } from '../functions/property-profile-form.ts'
import type { PropertyFormValues } from './shared.tsx'

type Issue = { field?: string; code?: string; messageKey?: string; params?: Record<string, unknown> }
/** Preserve raw posted controls separately from normalized command values and field marks. */
export function propertyFormRefusal(
  t: Translator,
  raw: Record<string, string>,
  values: PropertyFormValues,
  issues?: readonly Issue[],
) {
  values.raw = raw
  const refused = formRefusal(t)
  if (!issues)
    refused.check(propertyProfileFormSchema, {
      ...raw,
      ...(values.editing && !Object.hasOwn(raw, 'street1') ? { street1: values.street1 ?? '' } : {}),
    })
  const errors: Record<string, string> = Object.fromEntries(
    Object.keys(propertyProfileFormSchema.fields).flatMap((field) => {
      const message = refused.error(field)
      return message ? [[field, message]] : []
    }),
  )
  for (const issue of issues ?? []) {
    const key = issue.messageKey ?? (issue.code ? `hospitality_core.validation.${issue.code}` : '')
    if (issue.field && key && t.resolves(key)) errors[issue.field] = t(key, issue.params)
  }
  values.fieldErrors = errors
  return {
    refused: refused.refused() || !!issues?.length,
    sentences: [...Object.values(errors), ...refused.sentences()],
  }
}
