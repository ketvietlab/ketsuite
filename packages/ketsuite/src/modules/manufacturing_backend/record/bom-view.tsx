import {
  ActionGroup,
  AppSwitcherHelp,
  Badge,
  Button,
  DescriptionList,
  Field,
  FormGrid,
  Inline,
  Link,
  Notice,
  Stack,
  Surface,
  Text,
} from 'faifo-design'
import type { FieldProps, RelationSelectConfig } from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { createRecordPage, recordIsland } from '../../../ui/client/record-runtime.tsx'
import type { RecordContext, RecordDefinition } from '../../../ui/client/record-runtime.tsx'
import {
  RecordCloseTrigger,
  RecordDialogTrigger,
  RecordFieldForm,
  RecordNavigationLink,
} from '../../../ui/client/record-form.tsx'
import { HELP } from '../../product_backend/screens/help-words.ts'
import { USER_RECORD_LABELS } from '../../user/modal-labels.ts'
import { BOM_FORM, byproductsGrid, linesGrid, operationsGrid, postedRows } from './bom-grid.tsx'

type Row = Record<string, unknown>
export type BomData = {
  record: Row
  lang: 'vi' | 'en'
  draftId: string
  can: {
    save: boolean
    submit: boolean
    approve: boolean
    reject: boolean
    newVersion: boolean
    archive: boolean
    products: boolean
    /** The product page and the variant page open for this reader: the way back from the BOM. */
    productPage: boolean
    variantPage: boolean
  }
  choices: Record<string, Row[]>
}
type Context = RecordContext<BomData>

export const CONSUMPTION = ['flexible', 'warning', 'strict'] as const
const STATE_TONE: Record<string, 'neutral' | 'warning' | 'positive'> = {
  draft: 'neutral',
  review: 'warning',
  active: 'positive',
  archived: 'neutral',
}
const lang = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi')
const t = (c: Context, key: string, params?: Record<string, string>) =>
  c.t(`manufacturing_backend.${key}`, params)
const nameOf = (rows: Row[] | undefined, id: unknown, label = 'name') => {
  const row = rows?.find((candidate) => candidate.id === id)
  return row ? String(row[label] ?? row.name) : String(id ?? '—')
}
const title = (c: Context) =>
  c.creating
    ? t(c, 'bom.create')
    : `${String(c.data.record.familyCode ?? nameOf(c.data.choices.products, c.data.record.productId, 'displayName'))} v${String(c.data.record.version)}`

/** The variant the BOM makes, as the catalogue names it (template, code, values). */
const madeVariant = (c: Context): Row | undefined =>
  c.data.choices.products?.find((row) => row.id === c.data.record.productId)
const quantityText = (c: Context, quantity: unknown, unitId: unknown) =>
  [String(quantity ?? ''), unitId ? nameOf(c.data.choices.units, unitId) : '']
    .filter((part) => part !== '')
    .join(' ')
const productHref = (c: Context, templateId: string, variantId?: string) =>
  `/admin/product/templates/${encodeURIComponent(templateId)}${
    variantId ? `/variants/${encodeURIComponent(variantId)}` : ''
  }?lang=${c.data.lang}`
/**
 * A link out of the BOM page: the record runtime asks before a draft is dropped and hands the
 * product page a `returnTo` back here.
 */
const leaveLink = (label: string, href: string) => (
  <RecordNavigationLink returnToRecord inline label={label} href={href} />
)

/**
 * Under the title, what the BOM is for: the product (back to its page), the variant (back to the
 * variant's page), the version and the batch it is written for. A reader who cannot open the
 * catalogue reads the names without links.
 */
const strip = (c: Context) => {
  if (c.creating) return undefined
  const record = c.data.record
  const variant = madeVariant(c)
  const templateId = variant?.templateId ? String(variant.templateId) : ''
  const productName = String(variant?.templateName ?? variant?.displayName ?? record.productId ?? '')
  const variantName = [variant?.defaultCode, variant?.displayName ?? variant?.name]
    .filter((part) => part != null && part !== '')
    .map(String)
    .join(' · ')
  return (
    <DescriptionList
      layout="strip"
      label={t(c, 'bom.record')}
      items={[
        {
          id: 'product',
          label: t(c, 'field.product'),
          value:
            templateId && c.data.can.productPage
              ? leaveLink(productName, productHref(c, templateId))
              : productName,
        },
        {
          id: 'variant',
          label: t(c, 'field.variant'),
          value:
            templateId && variantName && c.data.can.variantPage
              ? leaveLink(variantName, productHref(c, templateId, String(record.productId)))
              : variantName,
        },
        { id: 'version', label: t(c, 'bom.versionShort'), value: `v${String(record.version)}` },
        {
          id: 'quantity',
          label: t(c, 'field.batch'),
          value: quantityText(c, record.productQty, record.productUomId),
        },
      ].filter((item) => item.value !== '')}
    />
  )
}

/** A relation picker of the design system: it names a product, never shows its id. */
const productPicker = (c: Context, base: FieldProps): FieldProps => {
  const labels = Object.fromEntries(
    [
      'choose',
      'search',
      'more',
      'noRecords',
      'loading',
      'loadError',
      'close',
      'select',
      'retry',
      'clear',
      'chosen',
    ].map((word) => [word, c.t(`backend.relation.${word}`)]),
  )
  const manager: RelationSelectConfig['manager'] = c.data.can.products
    ? { listFunction: 'product.listVariants', searchInDropdown: true, labelField: 'displayName' }
    : undefined
  return {
    ...base,
    control: recordIsland('backend.relation-select', {
      id: String(base.id),
      config: {
        name: String(base.name),
        triggerId: String(base.id),
        ariaLabel: String(base.label),
        value: String(base.value ?? '') || null,
        required: true,
        disabled: base.disabled,
        invalid: Boolean(base.error),
        describedBy: base.error ? `${base.id}-error` : undefined,
        options: (c.data.choices.products ?? []).map((row) => ({
          value: String(row.id),
          label: String(row.displayName ?? row.name),
        })),
        labels: { ...labels, dialogTitle: String(base.label) },
        ...(manager ? { manager } : {}),
      },
    }),
  }
}

type Width = 'xs' | 'sm' | 'md'
const settingsFields = (c: Context): FieldProps[] => {
  const record = c.data.record
  const disabled = c.busy || !c.data.can.save
  const select = (
    name: string,
    value: string,
    choices: { value: string; label: string }[],
    width?: Width,
  ): FieldProps => ({
    id: `manufacturing-bom-${name}`,
    name,
    label: t(c, `field.${name === 'productId' ? 'product' : name === 'productUomId' ? 'uom' : name}`),
    type: 'select',
    value: c.draft(name, value),
    options: choices,
    error: c.fieldError(name),
    disabled,
    ...(width ? { width } : {}),
  })
  const figure = (
    name: string,
    label: string,
    width: Width,
    extra: Partial<FieldProps> = {},
  ): FieldProps => ({
    id: `manufacturing-bom-${name}`,
    name,
    label: t(c, label),
    type: 'decimal',
    width,
    value: c.draft(name, String(record[name] ?? '')),
    error: c.fieldError(name),
    disabled,
    ...extra,
  })
  // Only the first version names the family; later ones take its code when approved.
  const ownsCode = !record.familyId || record.familyId === record.id
  return [
    // A saved BOM names its product in the strip under the title; a new one chooses it here.
    ...(c.creating ? [productPicker(c, { ...select('productId', '', []), required: true })] : []),
    ...(ownsCode
      ? [
          {
            id: 'manufacturing-bom-code',
            name: 'code',
            label: t(c, 'field.code'),
            width: 'sm' as const,
            value: c.draft('code', String(record.code ?? '')),
            error: c.fieldError('code'),
            disabled,
          },
        ]
      : []),
    figure('productQty', 'field.batch', 'sm', {
      required: true,
      help: c.creating ? t(c, 'bom.unitFollowsProduct') : null,
      value: c.draft('productQty', String(record.productQty ?? '1')),
    }),
    // A new BOM counts in its product's own unit; a saved one may be changed to a convertible one.
    ...(c.creating
      ? []
      : [
          select(
            'productUomId',
            String(record.productUomId ?? ''),
            (c.data.choices.units ?? []).map((row) => ({ value: String(row.id), label: String(row.name) })),
            'md',
          ),
        ]),
    select(
      'consumption',
      String(record.consumption ?? 'warning'),
      CONSUMPTION.map((value) => ({ value, label: t(c, `consumption.${value}`) })),
      'md',
    ),
    // Confirming a sale of the product drafts an order for each line (P12).
    {
      id: 'manufacturing-bom-toOrder',
      name: 'toOrder',
      label: t(c, 'field.toOrder'),
      type: 'checkbox',
      value: c.draft('toOrder', record.toOrder === true ? '1' : '') === '1',
      help: t(c, 'bom.toOrderHelp'),
      error: c.fieldError('toOrder'),
      disabled,
    },
    // With a unit weight, each batch of output is weighed and must fall within the tolerance;
    // with a pH range, each lot of output waits in quarantine until its quality check passes.
    figure('unitWeight', 'field.unitWeight', 'sm'),
    figure('weightTolerance', 'field.weightTolerance', 'sm'),
    figure('phMin', 'field.phMin', 'xs'),
    figure('phMax', 'field.phMax', 'xs'),
  ]
}

const FIGURES = ['unitWeight', 'weightTolerance', 'phMin', 'phMax']
const CHECK_FIELDS = ['toOrder', ...FIGURES]

/**
 * What the BOM makes, then what its batches are checked against: two titled cards of one form.
 * A control is as wide as its value (Faifo Design, "A control as wide as its value"), and the four
 * short figures share one row, what they are for said once under it.
 */
const settings = (c: Context) => {
  const fields = settingsFields(c)
  const what = fields.filter((field) => !CHECK_FIELDS.includes(String(field.name)))
  const checks = fields.filter((field) => CHECK_FIELDS.includes(String(field.name)))
  const card = (key: string, body: JSXChild) => <Surface title={t(c, key)} body={body} />
  if (!c.data.can.save) {
    const facts = (items: FieldProps[]) => (
      <DescriptionList
        columns="auto"
        items={items.map((field) => ({
          id: String(field.name),
          label: String(field.label),
          value:
            field.type === 'checkbox'
              ? t(c, field.value ? 'bom.yes' : 'bom.no')
              : (field.options?.find((option) => option.value === field.value)?.label ??
                String(field.value || '—')),
        }))}
      />
    )
    return <Stack items={[card('bom.what', facts(what)), card('bom.checks', facts(checks))]} />
  }
  const product = what.filter((field) => field.name === 'productId')
  const figures = checks.filter((field) => FIGURES.includes(String(field.name)))
  return (
    <RecordFieldForm
      id={BOM_FORM}
      kind={c.kind}
      command={c.creating ? 'create' : 'save'}
      fields={[]}
      hidden={c.creating ? { creating: '1' } : undefined}
      body={
        <Stack
          items={[
            card(
              'bom.what',
              <Stack
                items={[
                  product.length ? <Field {...product[0]!} /> : null,
                  <FormGrid
                    columns={3}
                    items={what
                      .filter((field) => field.name !== 'productId')
                      .map((field) => <Field {...field} />)}
                  />,
                ]}
              />,
            ),
            card(
              'bom.checks',
              <Stack
                items={[
                  <Field {...checks.find((field) => field.name === 'toOrder')!} />,
                  <Inline
                    gap="default"
                    blockAlign="start"
                    items={figures.map((field) => <Field {...field} />)}
                  />,
                  <Text
                    variant="bodySm"
                    tone="muted"
                    children={`${t(c, 'bom.unitWeightHelp')} ${t(c, 'bom.phHelp')}`}
                  />,
                ]}
              />,
            ),
          ]}
        />
      }
    />
  )
}

/** A grid in its own card; a refusal that names the grid is said above it, with the row it is about. */
const gridCard = (
  c: Context,
  kind: 'operations' | 'lines' | 'byproducts',
  help: string,
  id: string,
  config: (c: Context) => ReturnType<typeof linesGrid>,
) => (
  <Surface
    title={t(c, `bom.${kind}`)}
    body={
      <Stack
        items={[
          c.data.can.save ? <Text variant="bodySm" tone="muted" children={t(c, `bom.${help}`)} /> : null,
          c.fieldError(kind) ? <Notice tone="danger" title={String(c.fieldError(kind))} message="" /> : null,
          // Read or edited, the rows are one FaifoGrid: it scrolls inside its own frame.
          recordIsland('backend.ket-grid', { id, config: config(c) }),
        ]}
      />
    }
  />
)

const reasonForm = (c: Context, command: string, help: string) => (
  <RecordFieldForm
    id={`manufacturing-bom-${command}-form`}
    kind={c.kind}
    command={command}
    fields={[
      {
        id: `manufacturing-bom-${command}-reason`,
        name: 'reason',
        label: t(c, 'field.reason'),
        type: 'textarea',
        required: true,
        help,
        value: c.draft('reason', ''),
        error: c.fieldError('reason'),
        disabled: c.busy,
      },
    ]}
  />
)
const confirmForm = (c: Context, command: string, title: string, message: string) => (
  <Stack
    items={[
      <Notice tone="info" title={title} message={message} />,
      <RecordFieldForm
        id={`manufacturing-bom-${command}-form`}
        kind={c.kind}
        command={command}
        fields={[]}
      />,
    ]}
  />
)
const submitButton = (
  c: Context,
  command: string,
  label: string,
  variant: 'primary' | 'destructive' = 'primary',
) => (
  <Button
    type="submit"
    form={`manufacturing-bom-${command}-form`}
    label={label}
    variant={variant}
    loading={c.busy}
  />
)
const dialogButton = (dialog: string, label: string, variant: 'primary' | 'secondary' = 'secondary') => (
  <RecordDialogTrigger dialog={dialog}>
    <Button label={label} variant={variant} />
  </RecordDialogTrigger>
)

/** The three grids as one save sends them: saved rows with the reader's edits merged in. */
const saved = (form: FormData, c: Context) => {
  const owner = c.creating ? c.data.draftId : c.id
  const merged = (name: 'operations' | 'lines' | 'byproducts') =>
    JSON.stringify(postedRows(form.get(name) as string | null, (c.data.record[name] as Row[]) ?? [], owner))
  return { operations: merged('operations'), lines: merged('lines'), byproducts: merged('byproducts') }
}

const personOf = (c: Context, id: unknown) =>
  id ? String(c.data.choices.people?.find((person) => person.id === id)?.name ?? '') : ''
const dateOf = (c: Context, value: unknown) =>
  value
    ? new Intl.DateTimeFormat(c.data.lang === 'en' ? 'en-US' : 'vi-VN', {
        dateStyle: 'medium',
        timeZone: 'Asia/Ho_Chi_Minh',
      }).format(new Date(String(value)))
    : ''
const stateBadge = (c: Context, state: unknown) => (
  <Badge label={t(c, `bomState.${String(state)}`)} tone={STATE_TONE[String(state)] ?? 'neutral'} />
)

/**
 * Beside the record: what the BOM is (product, batch, policy, time for a batch, who sent and who
 * approved it), then every version of its family, this one in bold and the others linked.
 */
const rail = (c: Context) => {
  const record = c.data.record
  const variant = madeVariant(c)
  const own = ((record.versions as Row[]) ?? []).find((version) => version.id === record.id)
  const minutes = ((record.operations as Row[]) ?? []).reduce(
    (sum, operation) => sum + Number(operation.durationExpected ?? 0),
    0,
  )
  return (
    <Stack
      items={[
        <Surface
          title={t(c, 'bom.record')}
          body={
            <DescriptionList
              columns={1}
              items={[
                {
                  id: 'product',
                  label: t(c, 'field.product'),
                  value: String(variant?.displayName ?? record.productId ?? ''),
                },
                {
                  id: 'quantity',
                  label: t(c, 'field.batch'),
                  value: quantityText(c, record.productQty, record.productUomId),
                },
                {
                  id: 'consumption',
                  label: t(c, 'field.consumption'),
                  value: t(c, `consumption.${String(record.consumption ?? 'warning')}`),
                },
                {
                  id: 'minutes',
                  label: t(c, 'bom.minutesTotal'),
                  value: minutes ? t(c, 'bom.minutes', { minutes: String(minutes) }) : '',
                },
                { id: 'requestedBy', label: t(c, 'bom.requestedBy'), value: personOf(c, own?.requestedBy) },
                { id: 'approvedBy', label: t(c, 'bom.approvedBy'), value: personOf(c, own?.approvedBy) },
                { id: 'approvedAt', label: t(c, 'bom.approvedAt'), value: dateOf(c, own?.approvedAt) },
              ].filter((item) => item.value !== '')}
            />
          }
        />,
        <Surface
          title={t(c, 'bom.versions')}
          body={
            <Stack
              gap="compact"
              items={((record.versions as Row[]) ?? []).map((version) => (
                <Inline
                  items={[
                    version.id === record.id ? (
                      <Text as="strong" fontWeight="semibold" children={`v${String(version.version)}`} />
                    ) : (
                      <Link
                        label={`v${String(version.version)}`}
                        href={`/admin/manufacturing/boms/${encodeURIComponent(String(version.id))}?lang=${c.data.lang}`}
                      />
                    ),
                    stateBadge(c, version.state),
                    version.approvedAt ? (
                      <Text variant="bodySm" tone="muted" children={dateOf(c, version.approvedAt)} />
                    ) : null,
                  ]}
                />
              ))}
            />
          }
        />,
      ]}
    />
  )
}

export const bomDefinition: RecordDefinition<BomData> = {
  kind: 'manufacturing.bom',
  size: 'large',
  labels: () => USER_RECORD_LABELS[lang()],
  context: {
    route: (id) => `/admin/manufacturing/boms/${encodeURIComponent(id)}/context?lang=${lang()}`,
    query: ['company', 'branch'],
  },
  title,
  status: (c) => stateBadge(c, c.data.record.state),
  pageActions: (c) => (
    <ActionGroup
      actions={[
        <RecordCloseTrigger>
          <Button label={t(c, 'action.back')} variant="secondary" />
        </RecordCloseTrigger>,
        <AppSwitcherHelp label={HELP[c.data.lang].trigger} />,
        ...(c.data.can.archive ? [dialogButton('archive', t(c, 'action.archive'))] : []),
        ...(c.data.can.reject ? [dialogButton('reject', t(c, 'bom.reject'))] : []),
        ...(c.data.can.newVersion ? [dialogButton('newVersion', t(c, 'bom.newVersion'))] : []),
        ...(c.data.can.submit ? [dialogButton('submit', t(c, 'bom.submit'))] : []),
        ...(c.data.can.approve ? [dialogButton('approve', t(c, 'bom.approve'), 'primary')] : []),
        ...(c.data.can.save
          ? [
              <Button
                type="submit"
                form={BOM_FORM}
                label={t(c, c.creating ? 'action.create' : 'action.save')}
                variant="primary"
                loading={c.busy}
              />,
            ]
          : []),
      ]}
    />
  ),
  header: strip,
  // The page holds FaifoGrids: Faifo Design keeps the wide record measure and stacks the rail under
  // the record once the two no longer fit side by side (RecordPage, "Facts and the rail").
  pageAsideBreakpoint: 'wide',
  pageAsideWhenStacked: 'after',
  pageAsideLabel: (c) => t(c, 'bom.record'),
  pageAside: (c) => (c.creating ? undefined : rail(c)),
  body: (c) => (
    <Stack
      items={[
        c.data.record.state === 'draft' && c.data.record.reason ? (
          <Notice tone="warning" title={t(c, 'bom.returned')} message={String(c.data.record.reason)} />
        ) : null,
        c.data.record.state === 'review' ? (
          <Notice tone="info" title={t(c, 'bom.inReview')} message={String(c.data.record.reason ?? '')} />
        ) : null,
        settings(c),
        gridCard(c, 'operations', 'operationsHelp', 'manufacturing-bom-operations', operationsGrid),
        gridCard(c, 'lines', 'linesHelp', 'manufacturing-bom-lines', linesGrid),
        // A recipe without by-products shows none until someone edits it.
        c.data.can.save || ((c.data.record.byproducts as Row[]) ?? []).length
          ? gridCard(c, 'byproducts', 'byproductsHelp', 'manufacturing-bom-byproducts', byproductsGrid)
          : null,
      ]}
    />
  ),
  dialogs: {
    submit: {
      title: (c) => t(c, 'bom.submit'),
      view: (c) => reasonForm(c, 'submit', t(c, 'bom.submitHelp')),
      actions: (c) => submitButton(c, 'submit', t(c, 'bom.submit')),
    },
    reject: {
      title: (c) => t(c, 'bom.reject'),
      view: (c) => reasonForm(c, 'reject', t(c, 'bom.rejectHelp')),
      actions: (c) => submitButton(c, 'reject', t(c, 'bom.reject')),
    },
    approve: {
      title: (c) => t(c, 'bom.approve'),
      view: (c) => confirmForm(c, 'approve', t(c, 'bom.approve'), t(c, 'bom.approveHelp')),
      actions: (c) => submitButton(c, 'approve', t(c, 'bom.approve')),
    },
    newVersion: {
      title: (c) => t(c, 'bom.newVersion'),
      view: (c) => confirmForm(c, 'newVersion', t(c, 'bom.newVersion'), t(c, 'bom.newVersionHelp')),
      actions: (c) => submitButton(c, 'newVersion', t(c, 'bom.newVersion')),
    },
    archive: {
      title: (c) => t(c, 'action.archive'),
      view: (c) => confirmForm(c, 'archive', t(c, 'action.archive'), t(c, 'bom.archiveHelp')),
      actions: (c) => submitButton(c, 'archive', t(c, 'action.archive'), 'destructive'),
    },
  },
  commands: {
    save: {
      route: '/admin/manufacturing/boms/record-command',
      input: (form, c) => ({
        id: c.id,
        code: String(form.get('code') ?? c.data.record.code ?? ''),
        // A saved BOM names its product in the strip, not in a field: it keeps the one it has.
        productId: String(form.get('productId') ?? c.data.record.productId ?? ''),
        productQty: String(form.get('productQty') ?? ''),
        productUomId: String(form.get('productUomId') ?? ''),
        consumption: String(form.get('consumption') ?? ''),
        unitWeight: String(form.get('unitWeight') ?? ''),
        weightTolerance: String(form.get('weightTolerance') ?? ''),
        phMin: String(form.get('phMin') ?? ''),
        phMax: String(form.get('phMax') ?? ''),
        toOrder: form.get('toOrder') ? '1' : '',
        ...saved(form, c),
      }),
      clearRecordDrafts: ['operations', 'lines', 'byproducts'],
      after: 'reload',
    },
    // The first save names the BOM and goes to its page; a refusal stays here with every row kept.
    create: {
      route: '/admin/manufacturing/boms/record-command',
      input: (form, c) => ({
        id: c.data.draftId,
        creating: '1',
        code: String(form.get('code') ?? ''),
        productId: String(form.get('productId') ?? ''),
        productQty: String(form.get('productQty') ?? ''),
        productUomId: '',
        consumption: String(form.get('consumption') ?? ''),
        unitWeight: String(form.get('unitWeight') ?? ''),
        weightTolerance: String(form.get('weightTolerance') ?? ''),
        phMin: String(form.get('phMin') ?? ''),
        phMax: String(form.get('phMax') ?? ''),
        toOrder: form.get('toOrder') ? '1' : '',
        ...saved(form, c),
      }),
      navigate: (value, c) =>
        `/admin/manufacturing/boms/${encodeURIComponent(String((value as Row).id))}?lang=${c.data.lang}`,
    },
    submit: {
      fn: 'manufacturing.submitBom',
      input: (form, c) => ({ id: c.id, reason: String(form.get('reason') ?? '') }),
      after: 'reload',
    },
    reject: {
      fn: 'manufacturing.rejectBom',
      input: (form, c) => ({ id: c.id, reason: String(form.get('reason') ?? '') }),
      after: 'reload',
    },
    approve: { fn: 'manufacturing.approveBom', input: (_form, c) => ({ id: c.id }), after: 'reload' },
    archive: { fn: 'manufacturing.archiveBom', input: (_form, c) => ({ id: c.id }), after: 'reload' },
    newVersion: {
      fn: 'manufacturing.newBomVersion',
      input: (_form, c) => ({ id: c.id, newId: c.data.draftId }),
      navigate: (value, c) =>
        `/admin/manufacturing/boms/${encodeURIComponent(String((value as Row).id))}?lang=${c.data.lang}`,
    },
  },
}

export const bomPage = createRecordPage(bomDefinition, {
  path: (id) => `/admin/manufacturing/boms/${encodeURIComponent(id)}`,
})
