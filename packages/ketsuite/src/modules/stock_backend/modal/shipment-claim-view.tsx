import { Badge, Button, DescriptionList, Link, LinkButton, Notice, Stack, Surface } from 'faifo-design'
import type { FieldProps } from 'faifo-design'
import { recordIsland, type RecordContext } from '../../../ui/client/record-runtime.tsx'
import { RecordDialogTrigger, RecordFieldForm } from '../../../ui/client/record-form.tsx'

/**
 * #2338: a shipment's lost or damaged claim — what the page shows of it and the steps it offers. Only the carrier
 * accepting posts; the page links the compensation and offset entries it made.
 */
type Row = Record<string, unknown>
type Entry = { name: string; href: string | null } | null
export type ClaimView = Row & {
  texts: Record<string, string>
  advanceEntryLink: Entry
  compensationEntryLink: Entry
  offsetEntryLink: Entry
  evidence: { id: string; name: string; href: string | null }[]
}
export type ClaimData = {
  record: Row
  lang: 'vi' | 'en'
  claims?: ClaimView[]
  claimPermissions?: Record<'open' | 'save' | 'move' | 'attach' | 'evidence', boolean>
  claimHandlers?: { id: string; name: string }[]
  claimEvidenceHref?: string | null
}
type Context = RecordContext<ClaimData>

const t = (c: Context, key: string, params?: Record<string, unknown>) =>
  c.t(`stock_backend.claim.${key}`, params)
const KINDS = ['lost', 'damaged'] as const
const LIABILITIES = ['undetermined', 'carrier', 'company'] as const
const TONES: Record<string, 'neutral' | 'info' | 'positive' | 'warning' | 'danger'> = {
  open: 'warning',
  submitted: 'info',
  accepted: 'positive',
  rejected: 'danger',
  withdrawn: 'neutral',
}

/** The claim open on the parcel now, if any. */
export const activeClaim = (c: Context) =>
  (c.data.claims ?? []).find((claim) => claim.id === c.data.record.claimId) ?? null
const may = (c: Context, key: 'open' | 'save' | 'move' | 'attach' | 'evidence') =>
  c.data.claimPermissions?.[key] === true

const field = (
  c: Context,
  name: string,
  label: string,
  value: unknown,
  props: Partial<FieldProps> = {},
): FieldProps => ({
  id: `shipment-claim-${name}`,
  name,
  label: t(c, label),
  value: c.draft(name, String(value ?? '')),
  error: c.fieldError(name),
  disabled: c.busy,
  locale: c.data.lang,
  ...props,
})
const choice = (c: Context, name: string, values: readonly string[], value: unknown, required = true) =>
  field(c, name, name, value, {
    type: 'select',
    required,
    options: values.map((entry) => ({ value: entry, label: t(c, `${name}.${entry}`) })),
  })
/** The handler is a person of the company, chosen with the shared relation picker. */
function handlerField(c: Context, value: unknown): FieldProps {
  const base = field(c, 'handlerId', 'handler', value)
  const labels = Object.fromEntries(
    ['choose', 'search', 'noRecords', 'close', 'select', 'clear', 'chosen'].map((key) => [
      key,
      c.t(`backend.relation.${key}`),
    ]),
  )
  return {
    ...base,
    control: recordIsland('backend.relation-select', {
      id: base.id,
      config: {
        name: 'handlerId',
        triggerId: base.id,
        ariaLabel: base.label,
        value: base.value || null,
        options: (c.data.claimHandlers ?? []).map((row) => ({ value: row.id, label: row.name })),
        invalid: Boolean(base.error),
        describedBy: base.error ? `${base.id}-error` : undefined,
        labels: { ...labels, dialogTitle: base.label },
        disabled: c.busy,
      },
    }),
  }
}
/** What the claim says: the same fields to report it and to correct it while the carrier has not answered. */
const detailFields = (c: Context, claim: ClaimView | null) => [
  choice(c, 'kind', KINDS, claim?.kind ?? 'lost'),
  choice(c, 'liability', LIABILITIES, claim?.liability ?? 'undetermined'),
  field(c, 'claimAmount', 'claimAmount', claim?.claimAmount ?? c.data.record.cod, {
    type: 'decimal',
    required: true,
  }),
  handlerField(c, claim ? claim.handlerId : ''),
  field(c, 'carrierReference', 'carrierReference', claim?.carrierReference, { maxLength: 120 }),
  {
    ...field(c, 'description', 'description', claim?.description, {
      type: 'textarea',
      required: true,
      maxLength: 2000,
    }),
    span: 'full' as const,
  },
]
const detailInput = (form: FormData) => ({
  kind: String(form.get('kind') ?? ''),
  liability: String(form.get('liability') ?? ''),
  claimAmount: String(form.get('claimAmount') ?? ''),
  handlerId: String(form.get('handlerId') ?? ''),
  carrierReference: String(form.get('carrierReference') ?? ''),
  description: String(form.get('description') ?? ''),
})

type Item = { id: string; label: string; value: unknown }
const items = (list: (Item | null)[]) =>
  list.filter(
    (entry): entry is { id: string; label: string; value: string } =>
      entry !== null && entry.value != null && entry.value !== '',
  )
const linkOf = (entry: Entry) =>
  entry ? entry.href ? <Link label={entry.name} href={entry.href} /> : entry.name : null

function claimSurface(c: Context, claim: ClaimView) {
  const active = claim.id === c.data.record.claimId
  const decided = claim.state === 'accepted'
  const advanced = Number(claim.advanceAmount ?? 0) > 0
  return (
    <Surface
      title={`${t(c, 'title')} · ${t(c, `kind.${String(claim.kind)}`)}`}
      body={
        <Stack
          items={[
            active && decided && claim.compensationEntryId ? (
              <Notice tone="positive" title={t(c, 'compensated')} message="" />
            ) : active && decided ? (
              <Notice tone="warning" title={t(c, 'awaitingAccounting')} message="" />
            ) : active && advanced ? (
              <Notice tone="info" title={t(c, 'advanceHeld')} message="" />
            ) : null,
            <DescriptionList
              items={items([
                {
                  id: 'state',
                  label: t(c, 'state'),
                  value: (
                    <Badge
                      label={t(c, `state.${String(claim.state)}`)}
                      tone={TONES[String(claim.state)] ?? 'neutral'}
                    />
                  ),
                },
                {
                  id: 'handler',
                  label: t(c, 'handler'),
                  value: claim.handlerName ? String(claim.handlerName) : t(c, 'noHandler'),
                },
                {
                  id: 'liability',
                  label: t(c, 'liability'),
                  value: t(c, `liability.${String(claim.liability)}`),
                },
                { id: 'claimAmount', label: t(c, 'claimAmount'), value: claim.texts.claimAmount },
                { id: 'agreedAmount', label: t(c, 'agreedAmount'), value: claim.texts.agreedAmount },
                advanced ? { id: 'advance', label: t(c, 'advance'), value: claim.texts.advanceAmount } : null,
                { id: 'advanceEntry', label: t(c, 'advanceEntry'), value: linkOf(claim.advanceEntryLink) },
                { id: 'costAmount', label: t(c, 'costAmount'), value: claim.texts.costAmount },
                {
                  id: 'compensationEntry',
                  label: t(c, 'compensationEntry'),
                  value: linkOf(claim.compensationEntryLink),
                },
                { id: 'offsetEntry', label: t(c, 'offsetEntry'), value: linkOf(claim.offsetEntryLink) },
                { id: 'carrierReference', label: t(c, 'carrierReference'), value: claim.carrierReference },
                { id: 'reportedDate', label: t(c, 'reportedDate'), value: claim.texts.reportedDate },
                { id: 'submittedDate', label: t(c, 'submittedDate'), value: claim.texts.submittedDate },
                { id: 'decidedDate', label: t(c, 'decidedDate'), value: claim.texts.decidedDate },
                { id: 'decisionNote', label: t(c, 'note'), value: claim.decisionNote },
                { id: 'withdrawnDate', label: t(c, 'withdrawnDate'), value: claim.texts.withdrawnDate },
                { id: 'withdrawReason', label: t(c, 'reason'), value: claim.withdrawReason },
                { id: 'description', label: t(c, 'description'), value: claim.description },
                {
                  id: 'evidence',
                  label: t(c, 'evidence'),
                  value: claim.evidence.length ? (
                    <Stack
                      items={claim.evidence.map((file) =>
                        file.href ? <Link label={file.name} href={file.href} /> : file.name,
                      )}
                    />
                  ) : (
                    t(c, 'noEvidence')
                  ),
                },
              ])}
            />,
            active &&
            may(c, 'attach') &&
            c.data.claimEvidenceHref &&
            ['open', 'submitted'].includes(String(claim.state)) ? (
              <LinkButton href={c.data.claimEvidenceHref} variant="secondary" label={t(c, 'evidenceAdd')} />
            ) : null,
          ]}
        />
      }
    />
  )
}

/** Every claim the parcel had, the open one first as it comes newest first. */
export const claimSurfaces = (c: Context) => (c.data.claims ?? []).map((claim) => claimSurface(c, claim))

const trigger = (c: Context, name: string, label: string, primary = false) => (
  <RecordDialogTrigger dialog={name}>
    <Button label={t(c, label)} variant={primary ? 'primary' : 'secondary'} disabled={c.busy} />
  </RecordDialogTrigger>
)

/** The claim's steps the reader may take now. */
export function claimActions(c: Context) {
  const record = c.data.record
  const claim = activeClaim(c)
  if (!claim)
    return ['shipping', 'failed'].includes(String(record.state)) && record.handedDate && may(c, 'open')
      ? [trigger(c, 'claimOpen', 'open')]
      : []
  const state = String(claim.state)
  return [
    ...(['open', 'submitted'].includes(state) && may(c, 'save') ? [trigger(c, 'claimEdit', 'edit')] : []),
    ...(state === 'open' && may(c, 'move') ? [trigger(c, 'claimSubmit', 'submit', true)] : []),
    ...(state === 'submitted' && may(c, 'move') ? [trigger(c, 'claimDecide', 'decide', true)] : []),
    ...(['open', 'submitted'].includes(state) && may(c, 'move')
      ? [trigger(c, 'claimWithdraw', 'withdraw')]
      : []),
  ]
}

const submit = (c: Context, label: string) => [
  <Button type="submit" label={t(c, label)} variant="primary" disabled={c.busy} />,
]

export const claimDialogs = {
  claimOpen: {
    title: (c: Context) => t(c, 'openTitle'),
    view: (c: Context) => (
      <RecordFieldForm
        kind={c.kind}
        command="claimOpen"
        fields={detailFields(c, null)}
        body={<Notice tone="info" title={t(c, 'openHint')} message="" />}
        actions={submit(c, 'open')}
      />
    ),
  },
  claimEdit: {
    title: (c: Context) => t(c, 'edit'),
    view: (c: Context) => (
      <RecordFieldForm
        kind={c.kind}
        command="claimEdit"
        fields={detailFields(c, activeClaim(c))}
        actions={[
          <Button type="submit" label={c.t('recordModal.save')} variant="primary" disabled={c.busy} />,
        ]}
      />
    ),
  },
  claimSubmit: {
    title: (c: Context) => t(c, 'submitTitle'),
    view: (c: Context) => (
      <RecordFieldForm
        kind={c.kind}
        command="claimSubmit"
        fields={[
          field(c, 'carrierReference', 'carrierReference', activeClaim(c)?.carrierReference, {
            required: true,
            maxLength: 120,
          }),
        ]}
        body={<Notice tone="info" title={t(c, 'submitHint')} message="" />}
        actions={submit(c, 'submit')}
      />
    ),
  },
  claimDecide: {
    title: (c: Context) => t(c, 'decideTitle'),
    view: (c: Context) => (
      <RecordFieldForm
        kind={c.kind}
        command="claimDecide"
        fields={[
          field(c, 'to', 'decision', 'accepted', {
            type: 'select',
            required: true,
            options: ['accepted', 'rejected'].map((value) => ({ value, label: t(c, `decision.${value}`) })),
          }),
          field(c, 'agreedAmount', 'agreedAmount', activeClaim(c)?.claimAmount, {
            type: 'decimal',
            help: t(c, 'claimAmount') + ': ' + (activeClaim(c)?.texts.claimAmount ?? ''),
          }),
          { ...field(c, 'note', 'note', '', { type: 'textarea', maxLength: 1000 }), span: 'full' as const },
        ]}
        body={<Notice tone="info" title={t(c, 'decideHint')} message="" />}
        actions={submit(c, 'decide')}
      />
    ),
  },
  claimWithdraw: {
    title: (c: Context) => t(c, 'withdrawTitle'),
    view: (c: Context) => (
      <RecordFieldForm
        kind={c.kind}
        command="claimWithdraw"
        fields={[field(c, 'note', 'reason', '', { type: 'textarea', required: true, maxLength: 1000 })]}
        body={<Notice tone="info" title={t(c, 'withdrawHint')} message="" />}
        actions={submit(c, 'withdraw')}
      />
    ),
  },
}

const requestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
const claimRevision = (c: Context) => Number(activeClaim(c)?.revision ?? 0)

export const claimCommands = {
  claimOpen: {
    fn: 'stock.openShipmentClaim',
    input: (form: FormData, c: Context) => ({
      id: c.id,
      requestId: requestId(),
      // A shipment read without its revision skips the check rather than sending NaN.
      expectedRevision: c.data.record.revision == null ? undefined : Number(c.data.record.revision),
      ...detailInput(form),
    }),
    after: 'reload' as const,
  },
  claimEdit: {
    fn: 'stock.saveShipmentClaim',
    input: (form: FormData, c: Context) => ({
      id: String(activeClaim(c)?.id ?? ''),
      expectedRevision: claimRevision(c),
      ...detailInput(form),
    }),
    after: 'reload' as const,
  },
  claimSubmit: {
    fn: 'stock.moveShipmentClaim',
    input: (form: FormData, c: Context) => ({
      id: String(activeClaim(c)?.id ?? ''),
      expectedRevision: claimRevision(c),
      to: 'submitted',
      carrierReference: String(form.get('carrierReference') ?? ''),
    }),
    after: 'reload' as const,
  },
  claimDecide: {
    fn: 'stock.moveShipmentClaim',
    input: (form: FormData, c: Context) => {
      const to = String(form.get('to') ?? '')
      return {
        id: String(activeClaim(c)?.id ?? ''),
        expectedRevision: claimRevision(c),
        to,
        ...(to === 'accepted' ? { agreedAmount: String(form.get('agreedAmount') ?? '') } : {}),
        note: String(form.get('note') ?? ''),
      }
    },
    after: 'reload' as const,
  },
  claimWithdraw: {
    fn: 'stock.moveShipmentClaim',
    input: (form: FormData, c: Context) => ({
      id: String(activeClaim(c)?.id ?? ''),
      expectedRevision: claimRevision(c),
      to: 'withdrawn',
      note: String(form.get('note') ?? ''),
    }),
    after: 'reload' as const,
  },
}
