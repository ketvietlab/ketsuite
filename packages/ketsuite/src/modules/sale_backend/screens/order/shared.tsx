// What every card, dialog and command of the order page shares: the words, the state tests,
// and the field and button builders. Views stay render-pure; nothing here reads the browser
// except the page language.

import { Button } from 'faifo-design'
import type { FieldProps } from 'faifo-design'
import { RecordActionForm, RecordDialogTrigger } from '../../../../ui/client/record-form.tsx'
import type { OrderContext } from './types.ts'

export type Context = OrderContext

export const pageLang = (): 'vi' | 'en' =>
  typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi'

export const t = (c: Context, key: string, params?: Record<string, unknown>) =>
  c.t(`sale_backend.${key}`, params)

export const locallyOwned = (c: Context) =>
  !c.data.record.orderAuthority || c.data.record.orderAuthority === 'local'

/** An open, locally owned quotation: its terms and lines can change. */
export const canEdit = (c: Context) =>
  locallyOwned(c) && ['draft', 'sent'].includes(String(c.data.record.state)) && !c.data.record.locked

/** An order that still takes a delivery promise or a catalogue draft: also a confirmed one. */
export const canPlan = (c: Context) =>
  locallyOwned(c) && !c.data.record.locked && ['draft', 'sent', 'sale'].includes(String(c.data.record.state))

export const options = (c: Context, name: string) =>
  (c.data.choices[name] ?? []).map((row) => ({ value: String(row.id), label: String(row.name) }))

export const field = (
  c: Context,
  name: string,
  label: string,
  props: Partial<FieldProps> = {},
): FieldProps => ({
  // The layer that owns the input names it: a field in a dialog does not share the record's ids.
  id: `sale-${c.draftScope === 'dialog' ? (c.dialog?.name ?? 'record') : 'record'}-${name}`,
  name,
  label: t(c, `field.${label}`),
  locale: c.data.lang,
  ...props,
  value: c.draft(name, String(props.value ?? '')),
  error: c.fieldError(name),
  disabled: c.busy || props.disabled,
})

export const action = (
  c: Context,
  command: string,
  label: string,
  primary = false,
  variant: 'secondary' | 'destructive' = 'secondary',
) => (
  <RecordActionForm kind={c.kind} command={command}>
    <Button
      type="submit"
      label={t(c, `action.${label}`)}
      variant={primary ? 'primary' : variant}
      disabled={c.busy}
    />
  </RecordActionForm>
)

export const dialog = (c: Context, name: string, label: string) => (
  <RecordDialogTrigger dialog={name}>
    <Button label={t(c, `action.${label}`)} disabled={c.busy} />
  </RecordDialogTrigger>
)

/** The named form values that are not empty, as a command input. */
export const input = (form: FormData, keys: string[]) =>
  Object.fromEntries(
    keys.flatMap((key) => {
      const value = String(form.get(key) ?? '')
      return value ? [[key, value]] : []
    }),
  )

/** A delivery's or invoice's state in words; an unknown state shows as stored. */
export const stateLabel = (c: Context, kind: 'delivery' | 'invoice', state: unknown) => {
  const key = `sale_backend.${kind}.state.${String(state)}`
  const label = c.t(key)
  return label === key ? String(state ?? '') : label
}
