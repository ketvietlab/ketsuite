import {
  ActionGroup,
  Badge,
  Button,
  DescriptionList,
  Field,
  FormGrid,
  Inline,
  Link,
  LinkButton,
  Notice,
  Section,
  Stack,
  Surface,
  Text,
} from 'faifo-design'
import type { FieldProps } from 'faifo-design'
import {
  RECORD_COMMAND_FIELD,
  type RecordCommand,
  type RecordContext,
  type RecordDialog,
} from '../../../ui/client/record-runtime.tsx'
import { RecordActionForm, RecordDialogTrigger, RecordFieldForm } from '../../../ui/client/record-form.tsx'
import { ChoiceCards, ChoiceChips, ChoicePicker, FourAcross } from '../../../ui/choice-cards.tsx'
import { formatMoney } from '../../../ui/money-format.ts'
import { formatNumber } from '../../../ui/number-format.ts'
import { minorText } from '../../account/money.ts'
import { carrierCollects, carryingFee, collectionFee } from '../../stock/shipment-fees.ts'
import { RECIPIENT_KEYS, recipientField } from './recipient-fields.tsx'
import type { DraftCarrier, PickingShipment, ShipmentDraft } from './picking-shipment.ts'

/**
 * K48: a customer delivery's parcel on the delivery's own page. Its header leads the parcel's next step (make
 * it, book it on its page, hand it to the carrier); a dialog makes it, from the recipient the delivery's order
 * gives, a carrier's price as the carrier's tariff reads now, the parcel's weight and what it collects; the rail
 * reads it. Every carrier offers one standard service for now.
 */
type Host = { record: Record<string, unknown>; draftId: string; shipment?: PickingShipment | null }
type Context = RecordContext<Host>

const FORM = 'stock-transfer-createShipment-form'
/** The dialog's fields whose change the quote follows. */
export const SHIPMENT_DRAFTS = ['carrierId', 'carrierFilter', 'weight', 'cod'] as const

const lang = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi')
const t = (c: Context, key: string, params?: Record<string, unknown>) => c.t(`stock_backend.${key}`, params)
const money = (value: unknown, currency: string | null | undefined) =>
  formatMoney({ locale: lang() }, value, currency)

/** What the parcel costs going with a carrier, as booking fixes it: null while a figure typed does not read. */
const quoteFor = (draft: ShipmentDraft, carrier: DraftCarrier, weight: string, cod: string) => {
  try {
    const scale = draft.scale
    const shipping = carryingFee(carrier, weight, scale)
    const collects = carrierCollects({ codMode: carrier.codMode, cod }, scale)
    const codFee = collectionFee(carrier, collects)
    return { shipping, codFee, total: shipping + codFee, collects, scale }
  } catch {
    return null
  }
}

/** The parcel as its dialog reads now: the carrier ticked, the filter shown and the figures typed. */
const typed = (c: Context, draft: ShipmentDraft) => {
  const chosen = c.state('carrierId', draft.carrierId)
  const carrier = draft.carriers.find((row) => row.id === chosen) ?? draft.carriers[0]!
  const filter = c.state('carrierFilter', 'all')
  const weight = c.draft('weight', draft.weight)
  const cod = c.draft('cod', draft.cod)
  return { carrier, filter, weight, cod }
}

/** A carrier's mark: its code's initials. KetSuite ships no carrier's brand. */
const initials = (carrier: DraftCarrier) => carrier.code.slice(0, 2).toUpperCase()

/**
 * The carriers as one row of filter pills, "All carriers" first; below them, apart, each carrier's service with
 * what it costs this parcel now. Every service stays in the form, hidden when filtered out, so the one ticked is
 * posted whatever the filter shows.
 */
function picker(c: Context, draft: ShipmentDraft, now: ReturnType<typeof typed>) {
  const price = (carrier: DraftCarrier) => {
    const quote = quoteFor(draft, carrier, now.weight, now.cod)
    return quote ? money(minorText(quote.total, quote.scale), draft.currency) : '—'
  }
  const filtered = draft.carriers.find((row) => row.id === now.filter)
  const count = (n: number) => t(c, 'shipment.serviceCount', { n })
  const rate = (carrier: DraftCarrier) =>
    Number(carrier.codFeeRate) > 0
      ? t(c, 'shipment.codRate', { rate: formatNumber(lang(), String(carrier.codFeeRate), 2) })
      : ''
  const caption = filtered
    ? [filtered.name, count(1), rate(filtered)].filter(Boolean).join(' · ')
    : `${t(c, 'shipment.allServices')} · ${count(draft.carriers.length)}`
  return (
    <ChoicePicker>
      <ChoiceChips
        name="carrierFilter"
        label={t(c, 'shipment.carrierFilter')}
        disabled={c.busy}
        chips={[
          {
            value: 'all',
            label: t(c, 'shipment.allCarriers'),
            meta: String(draft.carriers.length),
            checked: now.filter === 'all',
          },
          ...draft.carriers.map((carrier) => ({
            value: carrier.id,
            label: carrier.name,
            meta: t(c, 'shipment.from', { fee: price(carrier) }),
            monogram: initials(carrier),
            checked: now.filter === carrier.id,
          })),
        ]}
      />
      <ChoiceCards
        name="carrierId"
        label={t(c, 'shipment.services')}
        caption={caption}
        required={true}
        disabled={c.busy}
        cards={draft.carriers.map((carrier) => ({
          value: carrier.id,
          figure: price(carrier),
          label: t(c, 'shipment.standardService'),
          meta: rate(carrier),
          // Across every carrier, each card names its carrier first.
          party: filtered ? undefined : { name: carrier.name, monogram: initials(carrier) },
          checked: carrier.id === now.carrier.id,
          hidden: !(now.filter === 'all' || now.filter === carrier.id),
        }))}
      />
    </ChoicePicker>
  )
}

const field = (c: Context, name: string, label: string, props: Partial<FieldProps> = {}): FieldProps => ({
  id: `transfer-shipment-${name}`,
  name,
  label: t(c, label),
  locale: lang(),
  ...props,
  value: c.draft(name, String(props.value ?? '')),
  error: c.fieldError(name),
  disabled: c.busy,
})

/** The new parcel: who receives it, which carrier at what price, its weight, cash on delivery and fees. */
function shipmentForm(c: Context, draft: ShipmentDraft) {
  const now = typed(c, draft)
  const quote = quoteFor(draft, now.carrier, now.weight, now.cod)
  const fee = (minor: bigint | undefined) =>
    minor === undefined ? '—' : money(minorText(minor, draft.scale), draft.currency)
  const recipient = Object.fromEntries(
    RECIPIENT_KEYS.map((name) => [
      name,
      <Field
        {...recipientField(
          c,
          field(c, name, `shipment.${name}`, { required: true, value: draft[name] ?? '' }),
          name,
          name === 'recipientProvince'
            ? draft.recipientProvinceName
            : name === 'recipientCommune'
              ? draft.recipientCommuneName
              : null,
        )}
      />,
    ]),
  )
  return (
    <RecordFieldForm
      id={FORM}
      kind={c.kind}
      command={null}
      fields={[]}
      body={
        <Stack
          items={[
            c.recordChanged ? (
              <Notice tone="warning" title={t(c, 'shipment.saveFirst')} message="" />
            ) : (
              <Notice tone="info" title={t(c, 'shipment.createHelp')} message="" />
            ),
            <Section
              title={t(c, 'shipment.recipient')}
              // Who receives on one row; where, from the province down to the street, on the next.
              body={
                <Stack
                  items={[
                    <FormGrid columns={3} items={[recipient.recipientName, recipient.recipientPhone]} />,
                    <FormGrid
                      columns={3}
                      items={[
                        recipient.recipientProvince,
                        recipient.recipientCommune,
                        recipient.recipientStreet,
                      ]}
                    />,
                  ]}
                />
              }
            />,
            <Section
              title={t(c, 'shipment.shipping')}
              actions={
                <Text variant="bodySm" tone="muted">
                  {`${now.carrier.name} · ${t(c, 'shipment.standardService')}`}
                </Text>
              }
              body={picker(c, draft, now)}
            />,
            <Section
              title={t(c, 'shipment.parcelCod')}
              // The parcel's fields and its fees run four to a row, each fee under the field it follows from.
              body={
                <FourAcross>
                  <Stack
                    items={[
                      <FormGrid
                        columns={4}
                        items={[
                          <Field
                            {...field(c, 'weight', 'shipment.weight', {
                              type: 'decimal',
                              inputMode: 'decimal',
                              required: true,
                              value: draft.weight,
                              help: t(c, 'shipment.weightHelp'),
                            })}
                          />,
                          <Field
                            {...field(c, 'cod', 'delivery.cod', {
                              type: 'decimal',
                              inputMode: 'decimal',
                              required: true,
                              value: draft.cod,
                              help: t(c, 'shipment.codMax', { max: money(draft.codLimit, draft.currency) }),
                            })}
                          />,
                          // The company's way of collecting, as the carrier does it; changed on the parcel's page.
                          <Field
                            id="transfer-shipment-codMode"
                            name="codModeShown"
                            label={t(c, 'shipment.codMode')}
                            value={t(c, `shipment.codMode.${now.carrier.codMode}`)}
                            readOnly={true}
                            disabled={c.busy}
                          />,
                        ]}
                      />,
                      <Text variant="bodySm" tone="muted">
                        {t(c, `shipment.codModeHelp.${now.carrier.codMode}`)}
                      </Text>,
                      <DescriptionList
                        columns="auto"
                        items={[
                          {
                            id: 'shipping',
                            label: t(c, 'shipment.shippingFee'),
                            value: fee(quote?.shipping),
                          },
                          { id: 'codFee', label: t(c, 'shipment.codFee'), value: fee(quote?.codFee) },
                          { id: 'shop', label: t(c, 'shipment.shopPays'), value: fee(quote?.total) },
                          {
                            id: 'collects',
                            label: t(c, 'shipment.carrierCollects'),
                            value: fee(quote?.collects),
                          },
                        ]}
                      />,
                      <Field {...field(c, 'note', 'shipment.note', { type: 'textarea' })} span="full" />,
                    ]}
                  />
                </FourAcross>
              }
            />,
          ]}
        />
      }
    />
  )
}

export const createShipmentDialog: RecordDialog<Host> = {
  title: (c) => t(c, 'shipment.createTitle'),
  description: (c) => String(c.data.record.name ?? ''),
  size: 'large',
  view: (c) =>
    c.data.shipment?.draft ? (
      shipmentForm(c, c.data.shipment.draft)
    ) : (
      <Notice tone="warning" title={t(c, 'shipment.exists')} message="" />
    ),
  actions: (c) =>
    c.data.shipment?.draft ? (
      <ActionGroup
        actions={[
          ['createShipment', 'shipment.saveDraft', 'secondary'] as const,
          ['createShipmentBook', 'shipment.book', 'primary'] as const,
        ].map(([command, label, variant]) => (
          <Button
            type="submit"
            form={FORM}
            name={RECORD_COMMAND_FIELD}
            value={command}
            label={t(c, label)}
            variant={variant}
            disabled={c.busy || Boolean(c.recordChanged)}
          />
        ))}
      />
    ) : null,
}

/** The parcel's next step, the page's lead action: make it, book it on its page, or hand it over. */
export const shipmentStepAction = (c: Context) => {
  const shipment = c.data.shipment
  if (shipment?.step === 'create')
    return [
      <RecordDialogTrigger dialog="createShipment">
        <Button
          label={t(c, 'shipment.create')}
          variant="primary"
          disabled={c.busy || Boolean(c.recordChanged)}
        />
      </RecordDialogTrigger>,
    ]
  if (shipment?.step === 'book' && shipment.parcel)
    return [<LinkButton label={t(c, 'shipment.book')} href={shipment.parcel.href} variant="primary" />]
  if (shipment?.step === 'handOver')
    return [
      <RecordActionForm kind={c.kind} command="handOver">
        <Button
          type="submit"
          label={t(c, 'shipment.handOverToCarrier')}
          variant="primary"
          disabled={c.busy || Boolean(c.recordChanged)}
        />
      </RecordActionForm>,
    ]
  return []
}

/**
 * Whether the delivery is completed through its parcel: once there is one to book, hand over or wait for goods,
 * validating it apart would ship it without its carrier.
 */
export const shipmentLeadsValidation = (c: Context) =>
  ['book', 'handOver', 'waitGoods'].includes(String(c.data.shipment?.step))

/** K48: the delivery's parcel on the rail, or what a new one would start with. */
export function shipmentRail(c: Context) {
  const shipment = c.data.shipment
  const list = (items: { id: string; label: string; value: unknown }[]) => (
    <DescriptionList
      columns={1}
      items={items.filter((item): item is { id: string; label: string; value: string } =>
        Boolean(item.value),
      )}
    />
  )
  const parcel = shipment?.parcel
  if (parcel)
    return (
      <Surface
        title={t(c, 'shipment.deliveryPanel')}
        body={
          <Stack
            items={[
              <Inline
                items={[
                  <Link label={parcel.name} href={parcel.href} />,
                  <Badge label={parcel.statusText} tone={parcel.tone} />,
                ]}
              />,
              list([
                { id: 'carrier', label: t(c, 'delivery.carrier'), value: parcel.carrierName },
                { id: 'tracking', label: t(c, 'shipment.tracking'), value: parcel.trackingCode },
                {
                  id: 'recipient',
                  label: t(c, 'shipment.recipient'),
                  value: parcel.recipient ? (
                    <Stack
                      gap="none"
                      items={[
                        <Text>{parcel.recipient}</Text>,
                        parcel.address ? (
                          <Text variant="bodySm" tone="muted">
                            {parcel.address}
                          </Text>
                        ) : null,
                      ]}
                    />
                  ) : null,
                },
                {
                  id: 'cod',
                  label: t(c, 'delivery.cod'),
                  value:
                    Number(parcel.cod) > 0 && parcel.codMode
                      ? `${money(parcel.cod, parcel.currency)} · ${t(c, `shipment.codMode.${parcel.codMode}`)}`
                      : money(parcel.cod, parcel.currency),
                },
                {
                  id: 'fees',
                  label: t(c, 'delivery.fees'),
                  value: parcel.fees ? money(parcel.fees.total, parcel.currency) : null,
                },
              ]),
              // Booked while its goods are not all held, it waits: a parcel is handed over whole.
              shipment.step === 'waitGoods' ? (
                <Text variant="bodySm" tone="muted">
                  {t(c, 'shipment.notReady')}
                </Text>
              ) : null,
              <LinkButton label={t(c, 'shipment.open')} href={parcel.href} variant="secondary" />,
            ]}
          />
        }
      />
    )
  const draft = shipment?.draft
  if (!draft) return null
  const carrier = draft.carriers.find((row) => row.id === draft.carrierId) ?? draft.carriers[0]!
  const quote = quoteFor(draft, carrier, draft.weight, draft.cod)
  const recipient = [draft.recipientName, draft.recipientPhone].filter(Boolean).join(' · ')
  const address = [draft.recipientStreet, draft.recipientCommuneName, draft.recipientProvinceName]
    .filter(Boolean)
    .join(', ')
  return (
    <Surface
      title={t(c, 'shipment.deliveryPanel')}
      body={
        <Stack
          items={[
            <Text variant="bodySm" tone="muted">
              {t(c, 'shipment.noParcel')}
            </Text>,
            list([
              {
                id: 'recipient',
                label: t(c, 'shipment.recipient'),
                value:
                  recipient || address ? (
                    <Stack
                      gap="none"
                      items={[
                        <Text>{recipient || '—'}</Text>,
                        <Text variant="bodySm" tone="muted">
                          {address || '—'}
                        </Text>,
                      ]}
                    />
                  ) : null,
              },
              { id: 'cod', label: t(c, 'delivery.cod'), value: money(draft.cod, draft.currency) },
              {
                id: 'quote',
                label: t(c, 'delivery.carrier'),
                value: [
                  carrier.name,
                  t(c, 'shipment.standardService'),
                  quote ? money(minorText(quote.total, quote.scale), draft.currency) : null,
                ]
                  .filter(Boolean)
                  .join(' · '),
              },
            ]),
          ]}
        />
      }
    />
  )
}

/** The page's parcel commands: make it (as a draft, or booked at once) and hand it to its carrier. */
export const shipmentCommands = (): Record<string, RecordCommand<Host>> => {
  const create = (book: boolean): RecordCommand<Host> => ({
    fn: 'stock.createShipment',
    input: (form, c) => ({
      // This reading's draft id: a retried create makes the parcel once.
      id: c.data.draftId,
      pickingId: c.id,
      carrierId: String(form.get('carrierId') ?? '') || undefined,
      weight: String(form.get('weight') ?? ''),
      cod: String(form.get('cod') ?? ''),
      note: String(form.get('note') ?? ''),
      ...Object.fromEntries(RECIPIENT_KEYS.map((key) => [key, String(form.get(key) ?? '')])),
      book,
    }),
    after: 'reload',
  })
  return {
    createShipment: create(false),
    createShipmentBook: create(true),
    // Handing over validates the delivery: its goods leave, as when it is validated.
    handOver: {
      fn: 'stock.handOverShipment',
      input: (_form, c) => ({
        id: c.data.shipment?.parcel?.id,
        expectedRevision: c.data.shipment?.parcel?.revision,
      }),
      confirm: (c) => {
        const parcel = c.data.shipment?.parcel
        const message = t(c, 'shipment.handOverPickingMessage', { picking: String(c.data.record.name ?? '') })
        // A driver advancing the COD pays it into the fund now (#1963).
        return parcel?.codMode === 'advance' && Number(parcel.cod) > 0
          ? `${message} ${t(c, 'shipment.handOverAdvanceMessage', {
              carrier: parcel.carrierName ?? '',
              cod: money(parcel.cod, parcel.currency),
            })}`
          : message
      },
      after: 'reload',
    },
  }
}
