// A unit of measure's record modal (`record=product.uom:<id>`), opened from the Units of
// measure list (./list.tsx). A unit is a reference unit or counts a quantity of another unit;
// the read is `product_backend.unitContext` (./context.ts) and the save goes through the
// screen's route (`/admin/product/uoms/command`, ./command.ts), which turns the form into
// `uom.saveUnit` and the refusals into the viewer's words. The form schema (./form.ts) is the
// one the route applies again.
import {
  AppSwitcherHelp,
  Button,
  DescriptionList,
  Field,
  Notice,
  RecordActions,
  Section,
  Stack,
} from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { createRecordModal } from '../../../../ui/client/record-runtime.tsx'
import type { RecordContext, RecordDefinition } from '../../../../ui/client/record-runtime.tsx'
import {
  RecordCloseTrigger,
  RecordFieldForm,
  recordStateSelectControl,
} from '../../../../ui/client/record-form.tsx'
import { formatNumber } from '../../../../ui/number-format.ts'
import { PRODUCT_RECORD_LABELS } from '../../record-labels.ts'
import { HELP } from '../help-words.ts'
import { UNIT_FACTOR_MAX, UNIT_NAME_MAX, unitForm } from './form.ts'
import { UnitHelp } from './help.tsx'
import { UNIT_COMMAND_PATH, UNIT_CONTEXT_FN, UNIT_KIND } from './paths.ts'
import type { UnitModalData } from './types.ts'

import { pageLang } from '../../page-lang.ts'
type Context = RecordContext<UnitModalData>
const formId = 'product-uom-form'
const t = (c: Context, key: string, params?: Record<string, unknown>): string =>
  c.t(`product_backend.uom.${key}`, params)
const number = (c: Context, value: number | string): string => formatNumber(c.data.lang, value, 3)

// The reference being chosen names the quantity's unit, so the select feeds view state.
const referenceOf = (c: Context): string =>
  c.state('referenceId', c.draft('referenceId', c.data.record.referenceId))
const referenceName = (c: Context): string =>
  c.data.references.find((row) => row.value === referenceOf(c))?.label.split(' · ')[0] ?? ''
const helpId = (id: string, help: string | null, error: string | null): string | null =>
  [help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || null

const form = (c: Context): JSXChild => {
  const { record, usage } = c.data
  const locked = usage.inUse
  const chosen = referenceOf(c)
  // A unit others count in is a reference unit and stays one: the catalogue keeps one level.
  const referenceHelp = locked
    ? null
    : c.data.derived.length
      ? t(c, 'referenceCounted')
      : t(c, 'referenceHelp')
  const referenceError = c.fieldError('referenceId')
  const options = [{ value: '', label: t(c, 'referenceNone') }, ...c.data.references]
  return (
    <RecordFieldForm
      kind={c.kind}
      id={formId}
      command="save"
      // Disabled controls are not submitted: a unit in use sends its saved name and conversion.
      hidden={locked ? { name: record.name, referenceId: record.referenceId, factor: record.factor } : {}}
      fields={[]}
      body={
        <Stack
          items={[
            <Field
              id="product-uom-name"
              name="name"
              label={t(c, 'field.name')}
              required
              maxLength={UNIT_NAME_MAX}
              help={locked ? null : t(c, 'nameHelp')}
              value={c.draft('name', record.name)}
              error={c.fieldError('name')}
              disabled={c.busy || locked}
            />,
            <Field
              id="product-uom-reference"
              name="referenceId"
              label={t(c, 'field.reference')}
              type="select"
              help={referenceHelp}
              error={referenceError}
              disabled={c.busy || locked}
              value={chosen}
              control={recordStateSelectControl({
                id: 'product-uom-reference',
                name: 'referenceId',
                state: 'referenceId',
                value: chosen,
                options,
                disabled: c.busy || locked,
                invalid: Boolean(referenceError),
                describedBy: helpId('product-uom-reference', referenceHelp, referenceError),
              })}
            />,
            // A reference unit has no quantity: the field leaves rather than standing empty in the gap.
            ...(chosen
              ? [
                  <Field
                    id="product-uom-factor"
                    name="factor"
                    label={t(c, 'field.factor')}
                    required
                    type="decimal"
                    inputMode="decimal"
                    numberLocale={c.data.lang}
                    align="end"
                    maxLength={UNIT_FACTOR_MAX}
                    suffix={referenceName(c)}
                    help={t(c, 'factorHelp', { reference: referenceName(c) })}
                    value={c.draft('factor', record.factor)}
                    error={c.fieldError('factor')}
                    disabled={c.busy || locked}
                  />,
                ]
              : []),
            <Field
              id="product-uom-active"
              name="active"
              label={t(c, 'field.active')}
              type="checkbox"
              submitValue="1"
              help={t(c, 'activeHelp')}
              checked={c.draftChecked('active', '1', record.active)}
              error={c.fieldError('active')}
              disabled={c.busy}
            />,
          ]}
        />
      }
    />
  )
}

const facts = (c: Context): JSXChild => (
  <Section
    title={t(c, 'facts')}
    body={
      <DescriptionList
        columns={1}
        items={[
          ...(c.data.conversion
            ? [
                {
                  id: 'root',
                  label: t(c, 'factRoot'),
                  value: `${number(c, c.data.conversion.quantity)} ${c.data.conversion.root}`,
                },
              ]
            : []),
          { id: 'products', label: t(c, 'factProducts'), value: number(c, c.data.usage.products) },
          { id: 'packagings', label: t(c, 'factPackagings'), value: number(c, c.data.usage.packagings) },
          {
            id: 'derived',
            label: t(c, 'factDerived'),
            value: c.data.derived.length ? c.data.derived.join(', ') : t(c, 'none'),
          },
        ]}
      />
    }
  />
)

// The screen's guide travels with the record: Help in the modal opens it inside the modal.
const HELP_ID = 'product-uom-record-help'

const readonly = (c: Context): JSXChild => (
  <DescriptionList
    columns={1}
    items={[
      { id: 'name', label: t(c, 'field.name'), value: c.data.record.name },
      {
        id: 'reference',
        label: t(c, 'field.reference'),
        value:
          c.data.references.find((row) => row.value === c.data.record.referenceId)?.label ??
          t(c, 'referenceNone'),
      },
      ...(c.data.record.referenceId
        ? [{ id: 'factor', label: t(c, 'field.factor'), value: number(c, c.data.record.factor) }]
        : []),
      { id: 'active', label: t(c, 'field.active'), value: c.data.record.active ? t(c, 'yes') : t(c, 'no') },
    ]}
  />
)

export const uomModalDefinition: RecordDefinition<UnitModalData> = {
  kind: UNIT_KIND,
  labels: () => PRODUCT_RECORD_LABELS[pageLang()],
  size: 'small',
  context: {
    fn: UNIT_CONTEXT_FN,
    input: (id, creating) => ({ ...(creating ? {} : { id }), locale: pageLang() }),
  },
  title: (c) => (c.creating ? t(c, 'createTitle') : c.data.editable ? t(c, 'editTitle') : t(c, 'viewTitle')),
  body: (c) => (
    <>
      <Stack
        items={[
          ...(c.data.usage.inUse
            ? [<Notice tone="info" title={t(c, 'lockedTitle')} message={t(c, 'lockedHelp')} />]
            : []),
          c.data.editable ? form(c) : readonly(c),
          ...(c.creating ? [] : [facts(c)]),
        ]}
      />
      <UnitHelp lang={c.data.lang} id={HELP_ID} />
    </>
  ),
  // Help, then the way out, then the one command: the decision reads left to right.
  actions: (c) => (
    <RecordActions
      actions={[
        <AppSwitcherHelp label={HELP[c.data.lang].trigger} />,
        <RecordCloseTrigger>
          <Button label={c.data.editable ? t(c, 'cancel') : c.t('recordModal.close')} variant="secondary" />
        </RecordCloseTrigger>,
        ...(c.data.editable
          ? [
              <Button
                type="submit"
                form={formId}
                label={c.creating ? t(c, 'create') : t(c, 'save')}
                variant="primary"
                loading={c.busy}
              />,
            ]
          : []),
      ]}
    />
  ),
  commands: {
    save: {
      route: UNIT_COMMAND_PATH,
      form: unitForm,
      input: (form, c) => ({
        id: c.creating ? null : c.id,
        name: String(form.get('name') ?? ''),
        referenceId: String(form.get('referenceId') ?? ''),
        factor: String(form.get('factor') ?? ''),
        active: form.has('active'),
      }),
      after: 'close',
    },
  },
}

export const uomModal = createRecordModal(uomModalDefinition)
