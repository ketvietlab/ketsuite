import { randomUUID } from 'node:crypto'
import { text, type Route, type Row, type ServeContext } from '@ketvietlab/ketjs'
import { Notice, Stack, type FaifoGridPosted } from 'faifo-design'
import { RecordScreen, RecordForm, Surface, type FormField } from '../../../ui/index.ts'
import { adminPage } from '../../backend/screen.ts'
import { readForm, seeOther } from '../../backend/forms.ts'
import { editGridControl } from '../../backend/edit-grid.ts'
import { ketGridLocale } from '../../../ui/ket-grid-locale.ts'
import { moneyMinor, minorText, exactDecimal } from '../../account/money.ts'
import { scoped } from './shared.ts'
import { DeliveryHelp } from './help.tsx'

export const handoverRoute =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (!['GET', 'POST'].includes(req.method ?? 'GET')) return text('GET or POST', { status: 405 })
    for (const fn of ['stock.handOverShipments', 'stock.getShipment'])
      if (!(await ctx.allows(fn, url, req))) return text('Forbidden', { status: 403 })
    if (req.method === 'POST' && req.headers.origin !== url.origin) return text('Forbidden', { status: 403 })
    const ids = url.searchParams.getAll('id')
    if (!ids.length || ids.length > 100 || new Set(ids).size !== ids.length)
      return text('Invalid selection', { status: 400 })
    const _ = ctx.translate(ctx.localeOf(url, req)),
      label = (key: string) => _(`stock_backend.handover.${key}`)
    const parcels: Row[] = []
    for (const id of ids) {
      const row = (await ctx.call('stock.getShipment', { id }, url, req)) as Row | null
      if (!row) return text('Not found', { status: 404 })
      parcels.push(row)
    }
    // Cash only changes hands for parcels the branch advanced: only those need the collection read.
    // A warehouse role hands carrier-COD parcels over with its own grant, as before the receipt.
    const funded = parcels.filter((row) => row.codMode === 'advance')
    let funds: Row[] = []
    if (funded.length) {
      if (!(await ctx.allows('sale.getCollectionChoices', url, req)))
        return text('Forbidden', { status: 403 })
      funds = ((await ctx.call('sale.getCollectionChoices', {}, url, req)) as Row).funds as Row[]
      if (funded.some((row) => !funds.some((fund) => fund.id === row.collectionFundId)))
        return text('Not found', { status: 404 })
    }
    let values: Record<string, string> = { receiptId: randomUUID(), handedBy: '', amount: '', reason: '' }
    const errors: string[] = []
    if (req.method === 'POST') {
      values = await readForm(req)
      // Only monetary patches of the server-selected shipments are accepted. Display labels,
      // row locks, additions and removals are never authoritative client input.
      let draft: FaifoGridPosted | null = null
      try {
        draft = JSON.parse(values.allocations ?? '') as FaifoGridPosted
      } catch {
        /* invalid draft */
      }
      const patches = draft?.updated
      const valid =
        draft &&
        Array.isArray(draft.added) &&
        draft.added.length === 0 &&
        Array.isArray(draft.removed) &&
        draft.removed.length === 0 &&
        Array.isArray(patches) &&
        new Set(patches.map((row) => row?.id)).size === patches.length &&
        patches.every(
          (row) =>
            row &&
            ids.includes(row.id) &&
            row.values &&
            Object.keys(row.values).every((key) => key === 'amount'),
        )
      const rows = valid
        ? parcels.map((row) => ({
            shipmentId: row.id,
            amount:
              patches!.find((patch) => patch.id === row.id)?.values.amount ??
              String(row.codMode === 'advance' ? (row.advanceAmount ?? row.cod) : '0'),
          }))
        : null
      if (!rows) errors.push(label('invalid'))
      else {
        const result = (await ctx.call(
          'stock.handOverShipments',
          {
            ids,
            receiptId: values.receiptId,
            handedBy: values.handedBy,
            amount: values.amount,
            reason: values.reason || '',
            allocations: rows.map((row) => ({ shipmentId: row.shipmentId, amount: row.amount })),
          },
          url,
          req,
        )) as Row
        if (result.ok) return seeOther(scoped(url, '/admin/stock/shipments'))
        errors.push(...((result.errors as Row[]) ?? []).map((error) => _(String(error.messageKey))))
      }
    }
    const rows = parcels.map((row) => ({
      id: String(row.id),
      shipmentId: String(row.id),
      name: row.name,
      // A carrier-COD parcel names a fund too, but no cash of it passes here.
      fund:
        row.codMode === 'advance'
          ? (funds.find((fund) => fund.id === row.collectionFundId)?.name ?? row.collectionFundId)
          : '',
      carrier: row.carrierName ?? row.carrierId,
      amount: String(row.codMode === 'advance' ? (row.advanceAmount ?? row.cod) : '0'),
    }))
    const scale = Math.max(0, ...rows.map((row) => exactDecimal(row.amount).scale))
    const planned = minorText(
      rows.reduce((sum, row) => sum + moneyMinor(row.amount, scale), 0n),
      scale,
    )
    if (req.method === 'GET') values.amount = planned
    const fields: FormField[] = [
      { name: 'handedBy', label: label('handedBy'), required: true, value: values.handedBy },
      { name: 'amount', label: label('amount'), required: true, value: values.amount },
      {
        name: 'allocations',
        label: label('allocations'),
        span: 'full',
        control: await editGridControl(ctx, url, req, 'handover-allocations', {
          name: 'allocations',
          label: label('allocations'),
          ...ketGridLocale(_.locale === 'en' ? 'en' : 'vi'),
          rows,
          carry: values.allocations,
          columns: [
            { key: 'name', label: label('shipment'), type: 'text', width: 180 },
            { key: 'fund', label: label('fund'), type: 'text', width: 180 },
            { key: 'carrier', label: label('carrier'), type: 'text', width: 160 },
            {
              key: 'amount',
              label: label('amount'),
              type: 'text',
              editable: true,
              required: true,
              width: 160,
            },
          ],
        }),
      },
      { name: 'reason', label: label('reason'), type: 'textarea', value: values.reason },
    ]
    return adminPage(ctx, url, req, {
      title: 'stock_backend.handover.title',
      body: (_, frame) => (
        <RecordScreen
          translator={_}
          frame={frame}
          title={label('title')}
          body={
            <Stack
              items={[
                <Notice
                  tone="info"
                  title={label('title')}
                  message={`${label('help')} ${label('planned')}: ${planned}`}
                />,
                <DeliveryHelp lang={_.locale === 'en' ? 'en' : 'vi'} screen="shipments" />,
                <Surface
                  body={
                    <RecordForm
                      id="shipment-handover"
                      action={`${url.pathname}${url.search}`}
                      inPlace={{ unknownResult: label('unknownResult') }}
                      fields={fields}
                      hidden={{ receiptId: values.receiptId }}
                      errors={errors}
                      submit={label('confirm')}
                      submitVariant="primary"
                      cancelHref={scoped(url, '/admin/stock/shipments')}
                      cancelLabel={label('back')}
                    />
                  }
                />,
              ]}
            />
          }
        />
      ),
    })
  }
