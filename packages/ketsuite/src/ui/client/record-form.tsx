// Record form markup, owned by the kit.
//
// A record's views are module code, whether it opens as a modal, a page or a panel;
// markup belongs to `ketsuite/ui`. These
// are the pieces a view needs beyond the design system's fields and buttons: the
// form the runtime submits (optionally naming its command), a select whose choice
// feeds view state before anything is submitted, and a trigger that opens a dialog
// of the same record.

import { ActionGroup, Field, FormGrid, ImageDropZone, Link, LinkButton } from 'faifo-design'
import type { FieldOption, FieldProps, MenuItem } from 'faifo-design'
import type { JSXChild, TemplateResult } from '@ketvietlab/ketjs-view'
import { RECORD_COMMAND_FIELD, RECORD_STATE_ITEM_PREFIX } from './record-runtime.tsx'

/** Related work and Back share the owning record's discard question. */
export const RecordNavigationLink = ({
  returnToRecord,
  inline,
  ...props
}: Parameters<typeof LinkButton>[0] & {
  /** Related work can return to this presentation with its collection filters intact. */
  returnToRecord?: boolean
  /** A link in running text or a facts strip (the design system's `Link`), not an action. */
  inline?: boolean
}): TemplateResult => (
  <span data-record-leave="" data-record-return={returnToRecord ? '' : null}>
    {inline ? <Link label={props.label} href={props.href} /> : <LinkButton {...props} />}
  </span>
)

/**
 * The form with the record's fields, which the record runtime submits: in a modal, on a
 * page or in a panel alike. A `command` becomes the hidden `__command` field; without
 * one, the submitting button names it. (The design system's `RecordForm` is the plain
 * form; `RecordActionForm` and `RecordCommandForm` below carry no field of their own.)
 */
export const RecordFieldForm = (props: {
  kind: string
  fields: readonly FieldProps[]
  columns?: 1 | 2 | 3
  body?: JSXChild
  /** Structural edits and retained drafts remain dirty after a view-state render. */
  dirty?: boolean
  /** Upload a selected or dropped file immediately through this form command. */
  dropzone?: boolean
  /** The page shows the upload as a card (`upload:<form id>` state); the runtime then keeps its failure off the form issues. */
  uploadCard?: boolean
  actions?: readonly JSXChild[]
  command?: string | null
  hidden?: Readonly<Record<string, string>>
  /** Lets a button outside this form submit it via the HTML `form` attribute. */
  id?: string
  /**
   * The command's form schema judges the whole submit, so the browser's own `required` bubble must
   * not stop it first: a submit it blocks reaches neither the runtime nor the field errors, and the
   * reader sees nothing happen. Controls keep `required` for the marker and assistive technology.
   */
  noValidate?: boolean
}): TemplateResult => (
  <form
    data-ui="record-form"
    method="post"
    action=""
    data-record-kind={props.kind}
    data-record-dropzone={props.dropzone ? '' : null}
    data-record-upload-card={props.dropzone && props.uploadCard ? '' : null}
    id={props.id}
    novalidate={props.noValidate ? '' : null}
    data-record-dirty={props.dirty === true ? 'true' : null}
  >
    {props.command ? (
      // autocomplete="off" like every other input the kit writes: the ui contract
      // holds for a hidden field too, and a browser restoring one would submit a
      // command the reader never chose.
      <input type="hidden" name={RECORD_COMMAND_FIELD} value={props.command} autocomplete="off" />
    ) : (
      ''
    )}
    {Object.entries(props.hidden ?? {}).map(([name, value]) => (
      <input type="hidden" name={name} value={value} autocomplete="off" />
    ))}
    {props.fields.length ? (
      <FormGrid
        columns={props.columns === 3 ? 3 : 2}
        items={props.fields.map((item) =>
          Field({
            ...item,
            layout: item.layout ?? 'inline',
            ...(props.columns === 1 ? { span: 'full' as const } : {}),
          }),
        )}
      />
    ) : null}
    {props.body}
    {props.actions?.length ? <div data-ui="form-actions">{ActionGroup({ actions: props.actions })}</div> : ''}
  </form>
)

/**
 * The control of a select whose choice changes what the rest of the form offers.
 * Use it as a design-system field's `control`; `data-record-state` makes the
 * runtime re-render the view with the new choice.
 */
export const recordStateSelectControl = (props: {
  id: string
  name: string
  state: string
  value: string
  options: readonly FieldOption[]
  required?: boolean
  disabled?: boolean
  invalid?: boolean
  /** The field's help and error ids (`<id>-help`, `<id>-error`), read with the choice. */
  describedBy?: string | null
}): TemplateResult => (
  <select
    data-ui="field-control"
    data-record-state={props.state}
    id={props.id}
    name={props.name}
    required={props.required === true}
    disabled={props.disabled === true}
    aria-invalid={props.invalid ? 'true' : null}
    aria-describedby={props.describedBy || null}
  >
    {props.options.map((option) => (
      <option value={option.value} selected={option.value === props.value}>
        {option.label}
      </option>
    ))}
  </select>
)

/**
 * Opens a dialog of the open record. `id` reaches the dialog as `params.id`;
 * without it the dialog opens for a new child (for example a new team member).
 */
export const RecordDialogTrigger = (props: {
  dialog: string
  id?: string | null
  children: JSXChild
}): TemplateResult => (
  <span data-record-dialog={props.dialog} data-record-param-id={props.id ?? null}>
    {props.children}
  </span>
)

/**
 * The address of a dialog of the open record, for a control that is a link rather
 * than a button — a whole table row (`DataTable` `rowHref`). The runtime opens the
 * dialog in place, with `id` as `params.id`; loaded afresh, the address opens it too.
 */
export const recordDialogHref = (
  context: { href: (tab: string) => string; tab: string },
  dialog: string,
  id?: string | null,
): string => {
  const url = new URL(context.href(context.tab), 'http://ket.local')
  url.searchParams.set('dialog', dialog)
  if (id) url.searchParams.set('dialogId', id)
  else url.searchParams.delete('dialogId')
  return `${url.pathname}${url.search}`
}

/** A view-state choice that preserves the current layer's form drafts. */
export const RecordStateTrigger = (props: {
  name: string
  value: string
  /** Discard only this inline editor's named drafts when cancelling it. */
  resetFields?: readonly string[]
  children: JSXChild
}): TemplateResult => (
  <span
    data-record-state-trigger={props.name}
    data-record-value={props.value}
    data-record-reset-fields={props.resetFields ? JSON.stringify(props.resetFields) : null}
  >
    {props.children}
  </span>
)

/**
 * A `Menu` item that sets view state as a `RecordStateTrigger` does, for a menu whose choices act at
 * once: the attributes a product can still take, added where the menu stands. The runtime keeps the
 * drafts, closes the menu and leaves focus on its button. Like a trigger, it saves nothing.
 */
export const recordStateMenuItem = (
  props: Pick<MenuItem, 'id' | 'label' | 'description' | 'leading' | 'disabled' | 'destructive'> & {
    state: string
    value: string
  },
): MenuItem => {
  const { state, value, ...item } = props
  return { ...item, name: `${RECORD_STATE_ITEM_PREFIX}${state}`, value }
}

/**
 * A bare form for an action that names no field of its own — generate, remove.
 * `data-layout="actions"` opts the form out of the record-form grid (built for a
 * field/label pair), which would otherwise stretch a lone submit button to fill it.
 */
export const RecordActionForm = (props: {
  kind: string
  command: string
  hidden?: Record<string, string>
  children: JSXChild
}): TemplateResult => (
  <form data-ui="record-form" data-layout="actions" method="post" action="" data-record-kind={props.kind}>
    <input type="hidden" name={RECORD_COMMAND_FIELD} value={props.command} autocomplete="off" />
    {Object.entries(props.hidden ?? {}).map(([name, value]) => (
      <input type="hidden" name={name} value={value} autocomplete="off" />
    ))}
    {props.children}
  </form>
)

/**
 * A form with no field or button of its own, submitted only through the HTML
 * `form` attribute on buttons placed elsewhere — a menu whose every item names
 * its own command on itself, so one empty form serves the whole menu.
 */
export const RecordCommandForm = (props: { kind: string; id: string }): TemplateResult => (
  <form id={props.id} data-record-kind={props.kind} method="post" action="" hidden />
)

/**
 * Marks its child as a labeled close control the runtime's own click handler
 * recognizes from anywhere in the record's body — distinct from
 * `data-ui="modal-close"`, the icon-only corner control's own styling hook.
 */
export const RecordCloseTrigger = (props: { children: JSXChild }): TemplateResult => (
  <span data-record-close="true">{props.children}</span>
)

/**
 * A record's main image beside the first rows of its form: the viewer (a
 * thumbnail opening the image set), and under it the controls that change it.
 *
 * The whole block is one dropzone form: dropping a photo on the thumbnail, or
 * picking one, submits `uploadCommand` straight away (`data-record-submit`). Remove
 * is a button of that same form naming its own command, so it never carries the
 * file input with it.
 */
export const RecordImageField = (props: {
  kind: string
  id: string
  /** The viewer island (`backend.lightbox`), or null when there is no image yet. */
  viewer: JSXChild | null
  hidden?: Record<string, string>
  accept?: string
  help?: string | null
  error?: string | null
  uploadCommand?: string | null
  removeCommand?: string | null
  labels: { empty: string; upload: string; replace: string; remove: string; drop: string }
  busy?: boolean
}): TemplateResult => {
  const hasImage = props.viewer != null
  const editable = Boolean(props.uploadCommand)
  return (
    <form
      data-ui="record-image"
      id={props.id}
      method="post"
      action=""
      enctype="multipart/form-data"
      data-record-kind={props.kind}
      data-record-dropzone={editable ? 'true' : null}
      data-busy={props.busy ? 'true' : 'false'}
    >
      {editable ? (
        <input type="hidden" name={RECORD_COMMAND_FIELD} value={props.uploadCommand} autocomplete="off" />
      ) : (
        ''
      )}
      {Object.entries(props.hidden ?? {}).map(([name, value]) => (
        <input type="hidden" autocomplete="off" name={name} value={value} />
      ))}
      <ImageDropZone
        label={props.labels.empty}
        viewer={props.viewer}
        help={props.help}
        error={props.error}
        busy={props.busy}
        picker={
          editable ? (
            <label data-ui="image-drop-picker" title={props.labels.drop}>
              <input
                type="file"
                autocomplete="off"
                name="file"
                accept={props.accept ?? 'image/avif,image/gif,image/jpeg,image/png,image/webp'}
                aria-label={hasImage ? props.labels.replace : props.labels.upload}
                data-record-submit="true"
                disabled={props.busy === true}
              />
              <span>{hasImage ? props.labels.replace : props.labels.upload}</span>
            </label>
          ) : null
        }
        actions={
          hasImage && props.removeCommand ? (
            <button
              type="submit"
              data-ui="action"
              data-variant="tertiary"
              data-size="compact"
              name={RECORD_COMMAND_FIELD}
              value={props.removeCommand}
              formnovalidate
              disabled={props.busy === true}
            >
              {props.labels.remove}
            </button>
          ) : null
        }
      />
    </form>
  )
}

/** A form with an independent image column; narrow surfaces stack the image above it. */
export const RecordFormWithImage = (props: { form: JSXChild; image: JSXChild }): TemplateResult => (
  <div data-ui="record-form-with-image">
    {props.form}
    {props.image}
  </div>
)
