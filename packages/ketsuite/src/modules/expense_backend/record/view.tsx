import {
  ActionGroup,
  AppSwitcherHelp,
  Badge,
  Button,
  DescriptionList,
  Field,
  FormGrid,
  Link,
  Notice,
  Stack,
  Surface,
} from 'faifo-design'
import type { FieldProps, RelationManager, RelationSelectConfig, RelationSelectLabels } from 'faifo-design'
import {
  createRecordPage,
  recordIsland,
  type RecordContext,
  type RecordDefinition,
} from '../../../ui/client/record-runtime.tsx'
import {
  RecordActionForm,
  RecordCloseTrigger,
  RecordDialogTrigger,
  RecordFieldForm,
  recordStateSelectControl,
} from '../../../ui/client/record-form.tsx'
import { USER_RECORD_LABELS } from '../../user/modal-labels.ts'
import { HELP } from '../../product_backend/screens/help-words.ts'
import { ExpenseHelp } from '../screens/help.tsx'
import { formatMoney } from '../../../ui/money-format.ts'

type Row = Record<string, unknown>
type Option = { value: string; label: string; fund?: boolean; account?: string; rate?: string }
export type Data = {
  record: Row
  draftId: string
  lang: 'vi' | 'en'
  commands: string[]
  lines: Array<{ account: string; debit: string; credit: string }>
  configured: boolean
  entry: { id: string; name: string; state: string; href: string | null } | null
  warnings: Array<{ code: string; params: Record<string, string> }>
  choices: Record<'branches' | 'categories' | 'bankAccounts' | 'employees' | 'taxes', Option[]>
  /** Whether the reader may search categories, and create a missing one from the picker. */
  categoryAccess?: { list: boolean; create: boolean }
  /** The accounts a new category may post to; empty unless the reader may create one. */
  accounts?: Option[]
}
type Context = RecordContext<Data>

const language = () =>
  typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi'
const t = (c: Context, key: string, params?: Record<string, unknown>) => c.t(`expense.${key}`, params)
const formId = 'expense-form'
const can = (c: Context, command: string) => c.data.commands.includes(command)
const editable = (c: Context) => can(c, 'saveExpense')
// Expenses are kept in đồng; a claimed amount keeps the decimals it was entered with.
const money = (c: Context, value: unknown) =>
  formatMoney({ locale: c.data.lang }, Number(value ?? 0), 'VND', { maximumFractionDigits: 2 })
const TONES: Record<string, 'neutral' | 'info' | 'warning' | 'positive' | 'danger'> = {
  submitted: 'warning',
  approved: 'info',
  posted: 'positive',
  refused: 'danger',
}

/** A choice that changes what else the form asks: the runtime re-renders with it. */
const choice = (c: Context, name: string) => c.state(name, c.draft(name, String(c.data.record[name] ?? '')))

const field = (c: Context, name: string, props: Partial<FieldProps> = {}): FieldProps => ({
  id: `expense-${name}`,
  name,
  label: t(c, name),
  value: c.draft(name, String(c.data.record[name] ?? '')),
  error: c.fieldError(name),
  disabled: c.busy,
  locale: c.data.lang,
  ...props,
})
const select = (c: Context, name: string, options: Option[], props: Partial<FieldProps> = {}): FieldProps =>
  field(c, name, {
    type: 'select',
    options: [{ value: '', label: '—' }, ...options.map((row) => ({ value: row.value, label: row.label }))],
    ...props,
  })
const stateSelect = (c: Context, name: string, values: readonly string[], prefix: string): FieldProps =>
  field(c, name, {
    required: true,
    control: recordStateSelectControl({
      id: `expense-${name}`,
      name,
      state: name,
      value: choice(c, name),
      required: true,
      disabled: c.busy,
      invalid: Boolean(c.fieldError(name)),
      describedBy: c.fieldError(name) ? `expense-${name}-error` : null,
      options: values.map((value) => ({ value, label: t(c, `${prefix}_${value}`) })),
    }),
  })

const relationLabels = (c: Context): RelationSelectLabels => ({
  choose: c.t('backend.relation.choose'),
  search: c.t('backend.relation.search'),
  more: c.t('backend.relation.more'),
  noRecords: c.t('backend.relation.noRecords'),
  loading: c.t('backend.relation.loading'),
  loadError: c.t('backend.relation.loadError'),
  dialogTitle: t(c, 'categoryRelation'),
  close: c.t('backend.relation.close'),
  select: c.t('backend.relation.select'),
  create: c.t('backend.relation.create'),
  edit: c.t('backend.relation.edit'),
  save: c.t('backend.relation.save'),
  cancel: c.t('backend.relation.cancel'),
  remove: c.t('backend.relation.remove'),
  confirmRemove: c.t('backend.relation.confirmRemove'),
  retry: c.t('backend.relation.retry'),
  clear: c.t('backend.relation.clear'),
  chosen: c.t('backend.relation.chosen'),
  createTitle: t(c, 'categoryCreateTitle'),
  createNamed: t(c, 'categoryCreateNamed'),
})

/** Whoever may create a category from the picker: no category yet is not a dead end for them. */
const createsCategory = (c: Context) => c.data.categoryAccess?.create === true && editable(c)

/**
 * The spend's category, as a picker that searches the company's categories by name and, for
 * whoever may configure expenses, offers a typed name as a new category in a small dialog
 * with its expense account; the new category is chosen at once and the record runtime reads
 * the page again keeping what is being typed. `expense.createCategory` checks the caller
 * again, answers a name in use with that category, and refuses any change to one that exists,
 * so the picker sets `editable: false` and offers no Edit command: renames, accounts and
 * archiving stay on the settings screen.
 */
const categoryField = (c: Context): FieldProps => {
  const base = field(c, 'categoryId', { required: true })
  const value = String(base.value ?? '')
  const options = c.data.choices.categories.map((row) => ({
    value: row.value,
    label: row.label,
    ...(row.account ? { description: row.account } : {}),
  }))
  // A spend keeps the category it was saved with, even one archived since.
  if (value && !options.some((row) => row.value === value) && c.data.record.categoryId === value)
    options.push({ value, label: String(c.data.record.category ?? value) })
  const creates = createsCategory(c)
  const manager: RelationManager | undefined = c.data.categoryAccess?.list
    ? {
        listFunction: 'expense.listCategories',
        resolveParam: 'id',
        descriptionField: 'account',
        ...(creates
          ? {
              saveFunction: 'expense.createCategory',
              editable: false,
              saveDefaults: { lang: c.data.lang },
              fields: [
                { name: 'name', label: t(c, 'categoryName'), required: true },
                {
                  name: 'accountId',
                  label: t(c, 'categoryAccount'),
                  type: 'select' as const,
                  required: true,
                  options: (c.data.accounts ?? []).map((row) => ({ value: row.value, label: row.label })),
                },
              ],
            }
          : {}),
      }
    : undefined
  // The help shown under the field is the one the control is described by.
  const help = creates ? t(c, 'categoryCreateHelp') : base.help
  const describedBy =
    [help ? `${base.id}-help` : '', base.error ? `${base.id}-error` : ''].filter(Boolean).join(' ') || null
  const config: RelationSelectConfig = {
    name: 'categoryId',
    ariaLabel: base.label,
    triggerId: base.id,
    invalid: Boolean(base.error),
    describedBy,
    value: value || null,
    required: true,
    disabled: base.disabled === true,
    options,
    labels: relationLabels(c),
    ...(manager ? { manager } : {}),
  }
  return {
    ...base,
    help,
    control: recordIsland('backend.relation-select', { id: base.id, config }),
  }
}

function spendFields(c: Context): FieldProps[] {
  const document = choice(c, 'document')
  return [
    field(c, 'date', { type: 'date', required: true }),
    select(c, 'branchId', c.data.choices.branches, { required: true }),
    categoryField(c),
    field(c, 'ref', { required: true, maxLength: 200 }),
    field(c, 'amount', { type: 'decimal', required: true }),
    ...(document === 'einvoice' || document === 'paper'
      ? [
          select(c, 'taxId', c.data.choices.taxes, {
            options: [
              { value: '', label: t(c, 'noTax') },
              ...c.data.choices.taxes.map((row) => ({ value: row.value, label: row.label })),
            ],
          }),
        ]
      : []),
    field(c, 'note', { type: 'textarea', span: 'full', maxLength: 2000 }),
  ]
}

function paymentFields(c: Context): FieldProps[] {
  const source = choice(c, 'source') || 'fund'
  const document = choice(c, 'document') || 'paper'
  const noInvoice = choice(c, 'noInvoice') || 'list02'
  return [
    stateSelect(c, 'source', ['fund', 'bank', 'employee', 'advance'], 'source'),
    ...(source === 'bank'
      ? [select(c, 'bankAccountId', c.data.choices.bankAccounts, { required: true })]
      : []),
    ...(source === 'employee' || source === 'advance'
      ? [select(c, 'employeePartnerId', c.data.choices.employees, { required: true })]
      : []),
    stateSelect(c, 'document', ['einvoice', 'paper', 'awaiting', 'none'], 'document'),
    ...(document === 'einvoice' || document === 'paper'
      ? [field(c, 'invoiceNumber', { maxLength: 40 })]
      : []),
    ...(document === 'none' ? [stateSelect(c, 'noInvoice', ['list02', 'nonDeductible'], 'noInvoice')] : []),
    field(c, 'sellerName', { maxLength: 120, required: document === 'none' && noInvoice === 'list02' }),
    field(c, 'sellerIdNumber', { maxLength: 20, required: document === 'none' && noInvoice === 'list02' }),
    field(c, 'sellerAddress', { maxLength: 200 }),
    field(c, 'sellerTaxCode', { maxLength: 20 }),
  ]
}

/** One form across two cards: what was spent, then where the money came from and its proof. */
const grid = (fields: FieldProps[]) => (
  <FormGrid columns={2} items={fields.map((item) => Field({ ...item, layout: item.layout ?? 'inline' }))} />
)

const label = (options: Option[], id: unknown) => options.find((row) => row.value === id)?.label ?? ''

function summary(c: Context) {
  const r = c.data.record
  const item = (id: string, value: unknown) =>
    value == null || value === '' ? null : { id, label: t(c, id), value: String(value) }
  const document =
    r.document === 'none' && r.noInvoice
      ? t(c, `noInvoice_${String(r.noInvoice)}`)
      : t(c, `document_${String(r.document)}`)
  return (
    <Stack
      items={[
        <Surface
          title={t(c, 'details')}
          body={
            <DescriptionList
              items={[
                item(
                  'date',
                  String(r.date ?? '')
                    .split('-')
                    .reverse()
                    .join('/'),
                ),
                item('branchId', r.branch),
                item('categoryId', r.category),
                item('ref', r.ref),
                item('amount', money(c, r.amount)),
                Number(r.vatAmount ?? 0) ? item('vatAmount', money(c, r.vatAmount)) : null,
                item('total', money(c, r.total)),
                item('note', r.note),
              ].filter((entry): entry is { id: string; label: string; value: string } => entry !== null)}
            />
          }
        />,
        <Surface
          title={t(c, 'payment')}
          body={
            <DescriptionList
              items={[
                item('source', t(c, `source_${String(r.source)}`)),
                r.source === 'bank'
                  ? item('bankAccountId', label(c.data.choices.bankAccounts, r.bankAccountId))
                  : null,
                r.employeePartnerId
                  ? item('employeePartnerId', label(c.data.choices.employees, r.employeePartnerId))
                  : null,
                item('document', document),
                item('invoiceNumber', r.invoiceNumber),
                item('sellerName', r.sellerName),
                item('sellerIdNumber', r.sellerIdNumber),
                item('sellerAddress', r.sellerAddress),
                item('sellerTaxCode', r.sellerTaxCode),
              ].filter((entry): entry is { id: string; label: string; value: string } => entry !== null)}
            />
          }
        />,
        <Surface
          title={t(c, 'history')}
          body={
            <DescriptionList
              items={[
                item('createdBy', r.createdByName),
                item('approvedBy', r.approvedByName),
                item('postedBy', r.postedByName),
                item('reason', r.reason),
              ].filter((entry): entry is { id: string; label: string; value: string } => entry !== null)}
            />
          }
        />,
      ]}
    />
  )
}

function aside(c: Context) {
  const entry = c.data.entry
  return (
    <Stack
      items={[
        c.data.warnings.length ? (
          <Notice
            tone="warning"
            title={t(c, 'warnings')}
            message={c.data.warnings.map((row) => t(c, `warning_${row.code}`, row.params)).join(' ')}
          />
        ) : null,
        !c.data.configured ? <Notice tone="warning" title={t(c, 'notConfigured')} message="" /> : null,
        <Surface
          title={entry ? t(c, 'entry') : t(c, 'posting')}
          body={
            <Stack
              items={[
                entry ? entry.href ? <Link href={entry.href} label={entry.name} /> : entry.name : null,
                // The aside is narrow: each line reads as its account, then the side and amount.
                c.data.lines.length ? (
                  <DescriptionList
                    items={c.data.lines.map((line, index) => ({
                      id: String(index),
                      label: String(line.account || '—'),
                      value: Number(line.debit)
                        ? `${t(c, 'debit')} ${money(c, line.debit)}`
                        : `${t(c, 'credit')} ${money(c, line.credit)}`,
                    }))}
                  />
                ) : null,
              ]}
            />
          }
        />,
      ]}
    />
  )
}

const reasonDialog = (command: 'refuseExpense' | 'cancelExpense', hint: string) => ({
  title: (c: Context) => t(c, command),
  size: 'small' as const,
  view: (c: Context) => (
    <RecordFieldForm
      kind={c.kind}
      command={command}
      columns={1}
      fields={[
        field(c, 'reason', { id: `expense-${command}-reason`, type: 'textarea', required: true, value: '' }),
      ]}
      body={<Notice tone="info" title={t(c, hint)} message="" />}
      actions={[
        <Button
          type="submit"
          label={t(c, command)}
          variant={command === 'refuseExpense' ? 'destructive' : 'primary'}
          disabled={c.busy}
        />,
      ]}
    />
  ),
})

const draftInput = (form: FormData, c: Context) => {
  const value = (name: string) => {
    const raw = form.get(name)
    return raw == null || raw === '' ? null : String(raw)
  }
  const source = value('source') ?? 'fund'
  const document = value('document') ?? 'paper'
  return {
    id: c.creating ? c.data.draftId : c.id,
    expectedRevision: Number(c.data.record.revision ?? 0),
    date: value('date') ?? '',
    branchId: value('branchId') ?? '',
    categoryId: value('categoryId') ?? '',
    ref: value('ref') ?? '',
    amount: value('amount') ?? '',
    taxId: document === 'einvoice' || document === 'paper' ? value('taxId') : null,
    source,
    bankAccountId: source === 'bank' ? value('bankAccountId') : null,
    employeePartnerId: source === 'employee' || source === 'advance' ? value('employeePartnerId') : null,
    document,
    invoiceNumber: document === 'einvoice' || document === 'paper' ? value('invoiceNumber') : null,
    noInvoice: document === 'none' ? value('noInvoice') : null,
    sellerName: value('sellerName'),
    sellerIdNumber: value('sellerIdNumber'),
    sellerAddress: value('sellerAddress'),
    sellerTaxCode: value('sellerTaxCode'),
    note: value('note'),
  }
}
const decision = (_form: FormData, c: Context) => ({
  id: c.id,
  expectedRevision: Number(c.data.record.revision),
})

export const expenseDefinition: RecordDefinition<Data> = {
  kind: 'expense.expense',
  labels: () => USER_RECORD_LABELS[language()],
  observeDrafts: ['source', 'document', 'noInvoice'],
  context: {
    route: (id, creating) =>
      `/admin/sales/expenses/${creating ? 'new' : encodeURIComponent(id)}/context?lang=${language()}`,
    query: ['company', 'branch'],
  },
  title: (c) => (c.creating ? t(c, 'newExpense') : String(c.data.record.name)),
  status: (c) =>
    c.creating ? null : (
      <Badge
        label={t(c, `state_${String(c.data.record.state)}`)}
        tone={TONES[String(c.data.record.state)] ?? 'neutral'}
      />
    ),
  pageAside: (c) => (c.creating ? undefined : aside(c)),
  pageAsideLabel: (c) => t(c, 'posting'),
  pageAsideWhenStacked: 'after',
  pageActions: (c) => (
    <ActionGroup
      actions={[
        ...(can(c, 'cancelExpense')
          ? [
              <RecordDialogTrigger dialog="cancelExpense">
                <Button label={t(c, 'cancelExpense')} disabled={c.busy} />
              </RecordDialogTrigger>,
            ]
          : []),
        ...(can(c, 'refuseExpense')
          ? [
              <RecordDialogTrigger dialog="refuseExpense">
                <Button label={t(c, 'refuseExpense')} disabled={c.busy} />
              </RecordDialogTrigger>,
            ]
          : []),
        ...(can(c, 'resolveDocument')
          ? [
              <RecordDialogTrigger dialog="resolveDocument">
                <Button label={t(c, 'resolveDocument')} variant="primary" disabled={c.busy} />
              </RecordDialogTrigger>,
            ]
          : []),
        ...(can(c, 'approveExpense')
          ? [
              <RecordActionForm kind={c.kind} command="approveExpense">
                <Button type="submit" label={t(c, 'approveExpense')} variant="primary" disabled={c.busy} />
              </RecordActionForm>,
            ]
          : []),
        ...(can(c, 'postExpense')
          ? [
              <RecordActionForm kind={c.kind} command="postExpense">
                <Button
                  type="submit"
                  label={t(c, 'postExpense')}
                  variant="primary"
                  disabled={c.busy || !c.data.configured}
                />
              </RecordActionForm>,
            ]
          : []),
        <ExpenseHelp lang={c.data.lang} />,
        <AppSwitcherHelp label={HELP[c.data.lang].trigger} />,
        <RecordCloseTrigger>
          <Button label={c.t('recordModal.close')} />
        </RecordCloseTrigger>,
        ...(editable(c)
          ? [
              <Button
                type="submit"
                form={formId}
                name="__command"
                value="saveExpense"
                label={t(c, 'saveExpense')}
                disabled={c.busy}
              />,
              <Button
                type="submit"
                form={formId}
                name="__command"
                value="submitExpense"
                label={t(c, 'submitExpense')}
                variant="primary"
                disabled={c.busy}
              />,
            ]
          : []),
      ]}
    />
  ),
  body: (c) =>
    editable(c) ? (
      <Stack
        items={[
          // Whoever may create a category does it in the field; anyone else is told who can.
          c.data.choices.categories.length || createsCategory(c) ? null : (
            <Notice tone="warning" title={t(c, 'noCategories')} message="" />
          ),
          c.data.record.reason ? (
            <Notice tone="danger" title={t(c, 'reason')} message={String(c.data.record.reason)} />
          ) : null,
          <RecordFieldForm
            id={formId}
            kind={c.kind}
            command="saveExpense"
            fields={[]}
            body={
              <Stack
                items={[
                  <Surface title={t(c, 'details')} body={grid(spendFields(c))} />,
                  <Surface title={t(c, 'payment')} body={grid(paymentFields(c))} />,
                ]}
              />
            }
          />,
        ]}
      />
    ) : (
      <Stack
        items={[
          // Only a spend still on its way can be acted on; a finished one is read by everyone.
          c.data.commands.length ||
          !['draft', 'submitted', 'approved'].includes(String(c.data.record.state)) ? null : (
            <Notice tone="info" title={t(c, 'readOnly')} message="" />
          ),
          summary(c),
        ]}
      />
    ),
  dialogs: {
    refuseExpense: reasonDialog('refuseExpense', 'refuseConfirm'),
    cancelExpense: reasonDialog('cancelExpense', 'cancelConfirm'),
    resolveDocument: {
      title: (c) => t(c, 'resolveDocument'),
      size: 'small',
      view: (c) => {
        const document =
          choice(c, 'document') === 'awaiting' ? 'einvoice' : choice(c, 'document') || 'einvoice'
        return (
          <RecordFieldForm
            kind={c.kind}
            command="resolveDocument"
            columns={1}
            fields={[
              stateSelect(c, 'document', ['einvoice', 'paper', 'none'], 'document'),
              ...(document === 'none'
                ? [stateSelect(c, 'noInvoice', ['list02', 'nonDeductible'], 'noInvoice')]
                : [field(c, 'invoiceNumber', { required: true, maxLength: 40 })]),
              ...(document === 'none'
                ? [field(c, 'sellerName', { maxLength: 120 }), field(c, 'sellerIdNumber', { maxLength: 20 })]
                : []),
            ]}
            actions={[
              <Button type="submit" label={t(c, 'resolveDocument')} variant="primary" disabled={c.busy} />,
            ]}
          />
        )
      },
    },
  },
  commands: {
    saveExpense: {
      fn: 'expense.saveExpense',
      input: draftInput,
      refreshOnRefusal: true,
      after: 'open',
    },
    submitExpense: {
      fn: 'expense.submitExpense',
      input: draftInput,
      refreshOnRefusal: true,
      after: 'open',
    },
    approveExpense: {
      fn: 'expense.approveExpense',
      input: decision,
      refreshOnRefusal: true,
      after: 'reload',
    },
    postExpense: {
      fn: 'expense.postExpense',
      input: decision,
      confirm: (c) => t(c, 'postConfirm'),
      refreshOnRefusal: true,
      after: 'reload',
    },
    refuseExpense: {
      fn: 'expense.refuseExpense',
      input: (form, c) => ({ ...decision(form, c), reason: String(form.get('reason') ?? '') }),
      after: 'reload',
    },
    cancelExpense: {
      fn: 'expense.cancelExpense',
      input: (form, c) => ({ ...decision(form, c), reason: String(form.get('reason') ?? '') }),
      after: 'reload',
    },
    resolveDocument: {
      fn: 'expense.resolveDocument',
      input: (form, c) => ({
        ...decision(form, c),
        document: String(form.get('document') ?? ''),
        invoiceNumber: form.get('invoiceNumber') ? String(form.get('invoiceNumber')) : null,
        noInvoice: form.get('noInvoice') ? String(form.get('noInvoice')) : null,
        sellerName: form.get('sellerName') ? String(form.get('sellerName')) : null,
        sellerIdNumber: form.get('sellerIdNumber') ? String(form.get('sellerIdNumber')) : null,
      }),
      after: 'reload',
    },
  },
}

export const expensePage = createRecordPage(expenseDefinition, {
  path: (id) => `/admin/sales/expenses/${encodeURIComponent(id)}`,
})
