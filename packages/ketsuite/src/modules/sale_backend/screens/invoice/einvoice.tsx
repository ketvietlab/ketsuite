import type { Translator } from '@ketvietlab/ketjs'
import { ConfirmDialog, DescriptionList, LinkButton, Notice, Stack, Surface, Text } from 'faifo-design'
import { badge, formatMoney, RecordForm } from '../../../../ui/index.ts'
import type { CustomerInvoice } from '../../../sale/invoice/invoice-read.ts'

type Refusal = { ok: false; errors: Array<{ code: string }> }

export type ElectronicInvoice =
  | {
      ok: true
      provider: string | null
      state: string
      revision: number
      supported: boolean
      requiresDraft: boolean
      current: boolean
      errorCode: string | null
      number: string | null
      issuedAt: string | null
      series: { picked?: string | null; planned?: string | null }
      document: { buyer: { name?: string | null; personName?: string | null; taxCode?: string | null } }
    }
  | Refusal

export const electronicInvoiceCommands = {
  draft: 'ketviet_einvoice.sendIssueDraft',
  issue: 'ketviet_einvoice.queueDocument',
} as const

export const actionsFor = (record: ElectronicInvoice | null) => {
  if (!record?.ok || !record.provider) return { draft: false, issue: false }
  const editable = ['editing', 'draft_sent', 'draft_failed'].includes(record.state)
  return {
    draft: record.supported && editable,
    issue: editable && (!record.requiresDraft || (record.state === 'draft_sent' && record.current)),
  }
}

const labelFor = (_: Translator) => (key: string) => _(`sale_backend.invoice.${key}`)
export const invoiceCommandError = (_: Translator, code: string) => {
  const key = `ketviet_einvoice.error.${code}`
  return _.resolves(key) ? _(key) : labelFor(_)('commandFailed')
}

export function electronicInvoicePanel(
  _: Translator,
  record: ElectronicInvoice | null,
  rights: { draft: boolean; issue: boolean },
  href: (dialog: 'draft' | 'issue') => string,
) {
  const label = labelFor(_)
  const available = actionsFor(record)
  const state = record?.ok ? record.state : 'editing'
  const key = `sale_backend.invoice.einvoiceState.${state}`
  const stateLabel = _.resolves(key) ? _(key) : label('einvoiceState.other')
  return Surface({
    title: label('einvoice'),
    actions: badge(stateLabel, state === 'issued' ? 'positive' : state === 'editing' ? 'neutral' : 'info'),
    body: Stack({
      items: [
        record && !record.ok ? (
          <Text tone="muted">{invoiceCommandError(_, record.errors[0]?.code ?? '')}</Text>
        ) : null,
        record?.ok && !record.provider ? <Text tone="muted">{label('providerMissing')}</Text> : null,
        record?.ok && record.provider && state === 'editing' ? (
          <Text tone="muted">{label('einvoiceHelp')}</Text>
        ) : null,
        record?.ok && state !== 'editing'
          ? DescriptionList({
              columns: 1,
              items: [
                {
                  id: 'series',
                  label: label('series'),
                  value: record.series.picked ?? record.series.planned ?? '—',
                },
                { id: 'number', label: label('number'), value: record.number ?? '—' },
                ...(record.issuedAt
                  ? [{ id: 'issuedAt', label: label('issuedAt'), value: record.issuedAt.slice(0, 10) }]
                  : []),
              ],
            })
          : null,
        record?.ok && record.errorCode ? (
          <Text tone="muted">{invoiceCommandError(_, record.errorCode)}</Text>
        ) : null,
        state === 'issued' ? (
          <Notice tone="info" title={label('issued')} message={label('irreversible')} announcement="off" />
        ) : null,
        rights.draft && available.draft ? <LinkButton label={label('draft')} href={href('draft')} /> : null,
        rights.issue && available.issue ? <LinkButton label={label('issue')} href={href('issue')} /> : null,
        rights.issue &&
        record?.ok &&
        record.requiresDraft &&
        !available.issue &&
        ['editing', 'draft_sent', 'draft_failed'].includes(state) ? (
          <Text tone="muted">{label('draftRequired')}</Text>
        ) : null,
        !rights.draft && state === 'editing' ? <Text tone="muted">{label('draftPermission')}</Text> : null,
        !rights.issue && state !== 'issued' ? <Text tone="muted">{label('issuePermission')}</Text> : null,
      ],
    }),
  })
}

export function electronicInvoiceDialog(
  _: Translator,
  invoice: CustomerInvoice,
  record: Extract<ElectronicInvoice, { ok: true }>,
  options: { command: 'draft' | 'issue'; action: string; close: string; operator: string; error?: string },
) {
  const label = labelFor(_)
  const real = options.command === 'issue'
  const title = label(options.command)
  const buyer = record.document.buyer
  const id = 'sale-invoice-confirm-form'
  return ConfirmDialog({
    id: 'sale-invoice-confirm',
    title,
    message: label(real ? 'issuePrompt' : 'draftPrompt'),
    closeHref: options.close,
    closeLabel: label('close'),
    confirmLabel: title,
    confirmVariant: real ? 'destructive' : 'primary',
    confirmForm: id,
    details: Stack({
      items: [
        real ? (
          <Notice
            tone="warning"
            title={label('irreversibleTitle')}
            message={label('irreversible')}
            announcement="off"
          />
        ) : null,
        DescriptionList({
          columns: 2,
          items: [
            { id: 'invoice', label: label('reference'), value: invoice.name },
            { id: 'total', label: label('total'), value: formatMoney(_, invoice.total, invoice.currency) },
            {
              id: 'buyer',
              label: label('buyer'),
              value: [buyer.name || buyer.personName, buyer.taxCode].filter(Boolean).join(' · ') || '—',
            },
            { id: 'operator', label: label('operator'), value: options.operator || '—' },
          ],
        }),
        RecordForm({
          id,
          action: options.action,
          submit: title,
          submitVariant: real ? 'destructive' : 'primary',
          submitPlacement: 'external',
          inPlace: { unknownResult: label('unknownResult') },
          errors: options.error ? [options.error] : [],
          errorTitle: label('commandFailed'),
          hidden: { revision: String(record.revision), invoiceRevision: String(invoice.revision) },
          fields: real ? [{ name: 'ack', label: label('ack'), type: 'checkbox', required: true }] : [],
        }),
      ],
    }),
  })
}
