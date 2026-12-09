import type { Translator } from '@ketvietlab/ketjs'
import { Link, RecordPage, Surface } from 'faifo-design'
import type { JSXChild, TemplateResult } from '@ketvietlab/ketjs-view'
import {
  badge,
  code,
  dataTable,
  emptyState,
  formatMoney,
  FormCluster,
  icon,
  inline,
  Notice,
  RecordForm,
  Section,
  shell,
  stack,
} from '../../../ui/index.ts'
import type { Frame } from '../../../ui/index.ts'
import { addDecimals } from '../../account/money.ts'
import { labelOf, moveTitle } from './shared.tsx'
import { HELP } from '../../product_backend/screens/help-words.ts'
import { billMatchSection, type BillMatchSectionOptions } from './bill-match.tsx'
import { VendorBillHelp } from './vendor-bill-help.tsx'

export type MoveDetailRow = Record<string, unknown>

export type MoveDetailRejection = {
  messages: string[]
  fields: Record<string, string>
  values: Record<string, string>
}

export type MoveDetailScreenOptions = {
  move: MoveDetailRow
  linesGrid?: JSXChild
  partnerBalance?: MoveDetailRow
  taxes?: MoveDetailRow[]
  canPost?: boolean
  canCancel?: boolean
  canReverse?: boolean
  lines: MoveDetailRow[]
  frame: Frame
  accountOptions: Array<{ value: string; label: string }>
  action: string
  collaboration: JSXChild
  /** The transfer a stock-owned entry came from, when the viewer may open it. */
  stockSource?: { name: string; href: string }
  /** How a vendor bill compares with its purchase orders, when Purchasing is composed and readable. */
  billLineEditor?: string
  billMatch?: BillMatchSectionOptions
  printActions?: JSXChild
  rejected?: MoveDetailRejection
  lineId: string
  reversalId: string
}

const stateTone = (state: unknown) => (state === 'posted' ? ('positive' as const) : ('neutral' as const))

export const moveDetailScreen = (_: Translator, options: MoveDetailScreenOptions): TemplateResult => {
  const { move, lines } = options
  const draft = move.state === 'draft'
  const rejectedAccountId = options.rejected?.values.accountId
  const accountOptions =
    rejectedAccountId && !options.accountOptions.some((option) => option.value === rejectedAccountId)
      ? [{ value: rejectedAccountId, label: rejectedAccountId }, ...options.accountOptions]
      : options.accountOptions
  const accountLabels = new Map(accountOptions.map((option) => [option.value, option.label]))
  const residual = lines.reduce((total, line) => addDecimals(total, line.amountResidual ?? '0'), '0')
  const title = moveTitle(_, move)
  const depreciation = move.sourceModule === 'account.asset'
  const showsPaymentState = move.moveType !== 'entry'
  const expectedRevision = String(move.revision ?? 0)
  const actionForms: JSXChild[] = draft
    ? [
        options.canPost ? (
          <RecordForm
            scope="account-move"
            action={options.action}
            submit={_('account_backend.action.post')}
            submitVariant="primary"
            layout="inline"
            hidden={{ action: 'post', expectedRevision }}
            fields={[]}
          />
        ) : null,
        !depreciation && options.canCancel ? (
          <RecordForm
            scope="account-move"
            action={options.action}
            submit={_('account_backend.action.cancel')}
            submitVariant="destructive"
            layout="inline"
            hidden={{ action: 'cancel', expectedRevision }}
            fields={[]}
          />
        ) : null,
      ]
    : // An entry another module posted is undone by that module's own document, not here.
      move.state === 'posted' && options.canReverse && (!move.sourceModule || depreciation)
      ? [
          <RecordForm
            scope="account-move"
            action={options.action}
            submit={_('account_backend.action.reverse')}
            submitVariant="destructive"
            layout="inline"
            hidden={{
              action: 'reverse',
              reversalId: depreciation ? String(move.reversedById || options.reversalId) : options.reversalId,
            }}
            fields={[]}
          />,
        ]
      : []
  if (options.printActions !== undefined) actionForms.push(options.printActions)
  const headerActions = inline([
    actionForms.length ? <FormCluster forms={actionForms} label={_('account_backend.move.actions')} /> : null,
    options.frame.extras?.['topbar.end'] ?? '',
  ])
  const table = lines.length
    ? dataTable(_, {
        rows: lines,
        id: (line) => String(line.id),
        columns: [
          {
            key: 'name',
            label: _('account_backend.field.name'),
            cell: (line) => String(line.name),
            priority: 'primary',
          },
          {
            key: 'account',
            label: _('account_backend.field.accountId'),
            cell: (line) => code(accountLabels.get(String(line.accountId)) ?? String(line.accountId)),
          },
          {
            key: 'debit',
            label: _('account_backend.field.debit'),
            cell: (line) => formatMoney(_, line.debit, move.currency),
            align: 'end',
            kind: 'currency',
          },
          {
            key: 'credit',
            label: _('account_backend.field.credit'),
            cell: (line) => formatMoney(_, line.credit, move.currency),
            align: 'end',
            kind: 'currency',
          },
          {
            key: 'residual',
            label: _('account_backend.field.residual'),
            cell: (line) => formatMoney(_, line.amountResidual, move.currency),
            align: 'end',
            kind: 'currency',
          },
        ],
      })
    : emptyState(_('account_backend.empty'), _('account_backend.emptyHint'), { icon: icon('banknote') })
  const byTax = new Map<string, string>()
  if (Array.isArray(move.taxBreakdown)) {
    for (const fact of move.taxBreakdown as MoveDetailRow[]) {
      const label = fact.amountType === 'percent' ? `${fact.rate}%` : String(fact.name)
      byTax.set(label, addDecimals(byTax.get(label) ?? '0', fact.amount ?? '0'))
    }
  } else {
    // Legacy/source documents have no rate snapshot: use their saved tax labels, never today's rate.
    for (const line of lines) {
      if (!String(line.id).startsWith(`${move.id}:tax`)) continue
      const label = String(line.name)
      byTax.set(
        label,
        addDecimals(byTax.get(label) ?? '0', addDecimals(line.debit ?? '0', line.credit ?? '0')),
      )
    }
  }
  const totals =
    move.moveType === 'entry'
      ? null
      : dataTable(_, {
          rows: [
            { id: 'untaxed', label: _('account_backend.document.untaxed'), amount: move.amountUntaxed },
            ...[...byTax].map(([label, amount], i) => ({ id: `tax-${i}`, label, amount })),
            { id: 'total', label: _('account_backend.document.total'), amount: move.amountTotal },
          ],
          id: (row) => row.id,
          columns: [
            { key: 'label', label: _('account_backend.document.taxTotals'), cell: (row) => row.label },
            {
              key: 'amount',
              label: _('account_backend.document.amount'),
              cell: (row) => formatMoney(_, row.amount, move.currency),
              align: 'end',
            },
          ],
        })
  const partnerBalance = options.partnerBalance
    ? dataTable(_, {
        rows: [
          {
            id: 'receivable',
            label: _('account_backend.document.receivable'),
            amount: options.partnerBalance.receivable,
          },
          {
            id: 'overdueReceivable',
            label: _('account_backend.document.overdueReceivable'),
            amount: options.partnerBalance.overdueReceivable,
          },
          {
            id: 'payable',
            label: _('account_backend.document.payable'),
            amount: options.partnerBalance.payable,
          },
          {
            id: 'overduePayable',
            label: _('account_backend.document.overduePayable'),
            amount: options.partnerBalance.overduePayable,
          },
        ],
        id: (row) => row.id,
        columns: [
          { key: 'label', label: _('account_backend.field.partnerId'), cell: (row) => row.label },
          {
            key: 'amount',
            label: _('account_backend.document.amount'),
            cell: (row) => formatMoney(_, row.amount, move.currency),
            align: 'end',
          },
        ],
      })
    : null
  // A vendor bill or credit note carries the vendor bills guide; other entries have none yet.
  const vendorBill = move.moveType === 'in_invoice' || move.moveType === 'in_refund'
  const lang = _.locale === 'en' ? 'en' : 'vi'
  const page = (
    <RecordPage
      variant="operational"
      scope="account-document-record-page"
      title={title}
      status={inline([
        badge(labelOf(_, 'moveState', move.state), stateTone(move.state), String(move.state)),
        ...(showsPaymentState
          ? [
              badge(
                labelOf(_, 'paymentState', move.paymentState),
                move.paymentState === 'paid' ? 'positive' : 'warning',
                String(move.paymentState),
              ),
            ]
          : []),
      ])}
      actions={headerActions}
      meta={inline([
        // The reference (or partner) the entry was posted under: its identity, in the facts strip.
        ...(String(move.ref ?? move.partnerId ?? '') ? [String(move.ref ?? move.partnerId)] : []),
        badge(
          `${_('account_backend.field.amountTotal')}: ${formatMoney(_, move.amountTotal, move.currency)}`,
          'info',
        ),
        !draft
          ? badge(
              `${_('account_backend.field.residual')}: ${formatMoney(_, residual, move.currency)}`,
              residual ? 'warning' : 'neutral',
            )
          : null,
        badge(`${_('account_backend.field.moveType')}: ${labelOf(_, 'moveType', move.moveType)}`, 'neutral'),
      ])}
      body={stack(
        [
          options.rejected?.messages.length ? (
            <Notice
              tone="danger"
              title={_('account_backend.move.refused')}
              message={options.rejected.messages.join(' ')}
            />
          ) : null,
          options.stockSource ? (
            <Section
              title={_('account_backend.move.fromStockPicking')}
              body={
                <Surface
                  padding="compact"
                  body={<Link label={options.stockSource.name} href={options.stockSource.href} />}
                />
              }
            />
          ) : null,
          options.billLineEditor ? (
            <Link label={_('account_backend.billGrid.edit')} href={options.billLineEditor} />
          ) : null,
          options.billMatch && options.billMatch.match.status !== 'none'
            ? billMatchSection(_, options.billMatch)
            : null,
          options.linesGrid ? (
            <Surface
              title={_('account_backend.lines.title')}
              body={
                <RecordForm
                  id="account-document-lines"
                  scope="account-document-lines"
                  action={options.action}
                  submit={_('account_backend.document.save')}
                  submitVariant="primary"
                  unsavedPrompt={_('account_backend.document.unsaved')}
                  initialDraft={Boolean(options.rejected?.values.lines)}
                  hidden={{
                    action: 'save-lines',
                    expectedRevision:
                      options.rejected?.values.action === 'save-lines'
                        ? (options.rejected.values.expectedRevision ?? expectedRevision)
                        : expectedRevision,
                  }}
                  fields={[
                    {
                      name: 'lines',
                      label: _('account_backend.lines.title'),
                      control: options.linesGrid,
                      standaloneControl: true,
                      span: 'full',
                      error: options.rejected?.fields.lines,
                    },
                  ]}
                  errors={
                    options.rejected?.values.action === 'save-lines' ? options.rejected.messages : undefined
                  }
                />
              }
            />
          ) : null,
          options.rejected?.values.action === 'save-lines' &&
          Object.keys(options.rejected.fields).some((key) => key.startsWith('lines.'))
            ? dataTable(_, {
                rows: Object.entries(options.rejected.fields)
                  .filter(([key]) => key.startsWith('lines.'))
                  .map(([field, message]) => ({ field, message })),
                id: (row) => row.field,
                columns: [
                  {
                    key: 'field',
                    label: _('account_backend.document.row'),
                    cell: (row) =>
                      /^\d+$/.test(row.field.split('.')[1] ?? '')
                        ? String(Number(row.field.split('.')[1]) + 1)
                        : '—',
                  },
                  { key: 'message', label: _('account_backend.move.refused'), cell: (row) => row.message },
                ],
              })
            : null,
          totals,
          <Section
            title={_(draft ? 'account_backend.document.preview' : 'account_backend.document.posted')}
            body={table}
          />,
        ],
        'loose',
      )}
      aside={stack([partnerBalance, options.collaboration], 'loose')}
      asideLabel={_('account_backend.move.collaboration')}
      slots={{ header: 'account.move-header', body: 'account.move-body' }}
    />
  )

  return shell(
    _,
    title,
    vendorBill ? (
      <>
        {page}
        <VendorBillHelp lang={lang} />
      </>
    ) : (
      page
    ),
    {
      ...options.frame,
      topbar: false,
      titled: false,
      ...(vendorBill && options.frame.applications
        ? { applications: { ...options.frame.applications, helpLabel: HELP[lang].trigger } }
        : {}),
    },
  )
}
