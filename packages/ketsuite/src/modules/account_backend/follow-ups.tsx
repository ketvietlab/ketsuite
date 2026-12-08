import { text } from '@ketvietlab/ketjs'
import type { RouteEntry, Row } from '@ketvietlab/ketjs'
import { RecordPage, Stack, Section, Text, Notice } from 'faifo-design'
import { ListPage, shell, RecordForm, dataTable, linkButton, formatMoney } from '../../ui/index.ts'
import { type adminPage, inLocale, jointFor } from '../backend/screen.ts'
import { readForm, seeOther } from '../backend/forms.ts'
import { rowListAnswer, rowListBar, rowListTarget } from '../backend/row-list-read.ts'
import { rowListIslands, rowListLabels, rowListReadRoute } from '../backend/row-list-islands.ts'
import { followUpListSearch } from './follow-up-search.ts'
import { FOLLOW_UP_CHANNELS, FOLLOW_UP_STATES } from '../account/follow-ups.ts'

const PATH = '/admin/accounting/follow-ups'
const READ = `${PATH}/read`
const barOptions = {
  name: 'account-follow-ups',
  bodyId: 'account-follow-ups-list',
  functions: {
    apply: 'account_backend.applySearchFilter',
    saveFavorite: 'account_backend.saveSearchFavorite',
    deleteFavorite: 'account_backend.deleteSearchFavorite',
    setDefaultFavorite: 'account_backend.setDefaultSearchFavorite',
  },
}
type Customer = {
  id: string
  partnerName: string
  case: Row | null
  invoices: Row[]
  total: string
  currency: string
  today: string
}

export const followUpRoutes = (page: typeof adminPage): Record<string, RouteEntry> => ({
  [PATH]: (ctx) => async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows('account.customerFollowUps', url, req))) return text('Forbidden', { status: 403 })
    return page(ctx, url, req, {
      title: 'account_backend.follow.title',
      active: PATH,
      body: async (_, frame) => {
        const target = rowListTarget(url, `${url.pathname}${url.search}`, PATH)!
        const islands = rowListIslands({
          read: inLocale(url, READ),
          href: `${target.pathname}${target.search}`,
          marker: 'account-follow-ups-list',
          lang: _.locale,
          columns: [
            {
              key: 'partnerName',
              label: _('account_backend.follow.customer'),
              priority: 'primary',
              width: 'wide',
              format: { kind: 'text', field: 'partnerName' },
              sortKey: 'partnerName',
            },
            {
              key: 'invoiceCount',
              label: _('account_backend.follow.invoices'),
              align: 'end',
              format: { kind: 'number', field: 'invoiceCount' },
            },
            {
              key: 'amount',
              label: _('account_backend.follow.total'),
              align: 'end',
              format: { kind: 'text', field: 'amount' },
            },
            {
              key: 'state',
              label: _('account_backend.follow.state'),
              format: { kind: 'text', field: 'stateLabel' },
            },
            {
              key: 'nextActionDate',
              label: _('account_backend.follow.next'),
              format: { kind: 'text', field: 'nextActionDate' },
              sortKey: 'nextActionDate',
            },
          ],
          labels: rowListLabels(_, {
            empty: _('account_backend.follow.empty'),
            emptyHint: _('account_backend.follow.emptyHint'),
            noMatch: _('account_backend.follow.noMatch'),
            announce: _('account_backend.follow.announce'),
            announceNone: _('account_backend.follow.noMatch'),
          }),
          controls: {
            kind: 'bar',
            config: await rowListBar(ctx, url, req, followUpListSearch, target, barOptions),
          },
          open: { kind: 'page', path: `${PATH}/{id}?lang=${encodeURIComponent(_.locale)}` },
          chooseColumns: true,
        })
        return shell(
          _,
          _('account_backend.follow.title'),
          <ListPage
            variant="operational"
            frame={frame}
            title={_('account_backend.follow.title')}
            controls={islands.controls}
            body={islands.body}
            footer={islands.footer}
          />,
          { ...frame, topbar: false, chrome: null },
        )
      },
    })
  },
  [READ]: rowListReadRoute(async (ctx, url, req, href) => {
    if (!(await ctx.allows('account.customerFollowUps', url, req))) return null
    const target = rowListTarget(url, href, PATH)
    if (!target) return undefined
    const _ = ctx.translate(ctx.localeOf(url, req))
    const customers = (await ctx.call('account.customerFollowUps', {}, url, req)) as Customer[]
    const rows = customers.map((row) => ({
      id: row.id,
      partnerName: row.partnerName,
      invoiceCount: row.invoices.length,
      amount: formatMoney(_, row.total, row.currency),
      state: String(row.case?.state ?? 'open'),
      stateLabel: _(`account_backend.follow.${row.case?.state ?? 'open'}`),
      nextActionDate: String(row.case?.nextActionAt ?? '').slice(0, 10) || '—',
    }))
    return rowListAnswer(ctx, url, req, {
      spec: followUpListSearch,
      target,
      rows,
      view: (row) => row,
      search: barOptions,
    })
  }),
  [`${PATH}/{id}`]: (ctx) => async (url, req, params) => {
    if (!['GET', 'POST'].includes(req.method ?? 'GET')) return text('GET, POST', { status: 405 })
    if (!(await ctx.allows('account.customerFollowUps', url, req))) return text('Forbidden', { status: 403 })
    const read = () =>
      ctx.call('account.customerFollowUps', { partnerId: params.id }, url, req) as Promise<Customer[]>
    let row = (await read())[0]
    if (!row) return text('Not found', { status: 404 })
    const canOpenInvoice = await ctx.allows('account.getMove', url, req)
    const returnTarget = rowListTarget(url, url.searchParams.get('returnTo'), PATH)
    const returnHref = returnTarget
      ? `${returnTarget.pathname}${returnTarget.search}#row=${encodeURIComponent(params.id!)}`
      : inLocale(url, PATH)
    const canSave = await ctx.allows('account.saveCustomerFollowUp', url, req)
    let carry: Record<string, string> | undefined
    let errors: { field: string; code: string }[] = []
    if (req.method === 'POST') {
      if (!canSave) return text('Forbidden', { status: 403 })
      const origin = req.headers.origin
      if (req.headers['sec-fetch-site'] === 'cross-site' || (origin && origin !== url.origin))
        return text('Forbidden', { status: 403 })
      carry = await readForm(req)
      const result = (await ctx.call(
        'account.saveCustomerFollowUp',
        {
          partnerId: params.id,
          state: carry.state,
          channel: carry.channel,
          notes: carry.notes,
          ...(carry.promiseDate ? { promiseDate: carry.promiseDate } : {}),
          ...(carry.promiseAmount ? { promiseAmount: carry.promiseAmount } : {}),
          ...(carry.disputeReason ? { disputeReason: carry.disputeReason } : {}),
          ...(carry.nextActionDate ? { nextActionDate: carry.nextActionDate } : {}),
        },
        url,
        req,
      )) as { ok: boolean; errors?: typeof errors }
      if (result.ok) {
        const saved = new URL(url)
        saved.searchParams.set('saved', '1')
        return seeOther(`${saved.pathname}${saved.search}`)
      }
      errors = result.errors ?? []
      row = (await read())[0]!
    }
    const customer = row
    const snapshot = customer.case?.snapshot as Row | undefined
    const qr = await jointFor(ctx, url, req, 'account_backend:follow-up.payment', {
      resModel: 'account.FollowUpCase',
      resId: customer.id,
      lang: ctx.localeOf(url, req),
    })
    return page(ctx, url, req, {
      title: 'account_backend.follow.title',
      active: PATH,
      body: (_, frame) => {
        const t = (key: string) => _(`account_backend.follow.${key}`)
        const values = carry ?? {
          state: String(customer.case?.state ?? 'open'),
          channel: String(snapshot?.channel ?? 'phone'),
          notes: String(snapshot?.notes ?? ''),
          promiseDate: String(customer.case?.promiseDate ?? ''),
          promiseAmount: String(customer.case?.promiseAmount ?? ''),
          disputeReason: String(customer.case?.disputeReason ?? ''),
          nextActionDate: String(customer.case?.nextActionAt ?? '').slice(0, 10),
        }
        const requested = url.searchParams.get('previewChannel') ?? String(snapshot?.channel ?? 'phone')
        const channel = FOLLOW_UP_CHANNELS.includes(requested as (typeof FOLLOW_UP_CHANNELS)[number])
          ? requested
          : 'phone'
        const money = formatMoney(_, customer.total, customer.currency)
        return shell(
          _,
          t('title'),
          <RecordPage
            title={customer.partnerName}
            variant="operational"
            context={linkButton({ href: returnHref, label: t('back') })}
            body={
              <Stack
                items={[
                  req.method === 'GET' && url.searchParams.has('saved') && (
                    <Notice tone="positive" title={t('saved')} message="" />
                  ),
                  <Section
                    title={t('invoices')}
                    body={
                      <>
                        <Text as="p" variant="bodySm" breakWord>
                          {t('asOf')} {customer.today} · {t('total')}: {money}
                        </Text>
                        {customer.invoices.length ? (
                          dataTable(_, {
                            rows: customer.invoices,
                            id: (r) => String(r.id),
                            responsive: 'stack',
                            ...(canOpenInvoice
                              ? {
                                  rowHref: (r: Row) =>
                                    inLocale(
                                      url,
                                      `/admin/accounting/customer-invoices/${encodeURIComponent(String(r.id))}`,
                                    ),
                                }
                              : {}),
                            columns: [
                              { key: 'name', label: t('invoice'), cell: (r) => String(r.name) },
                              { key: 'dueDate', label: t('due'), cell: (r) => String(r.dueDate) },
                              {
                                key: 'amount',
                                label: t('remaining'),
                                align: 'end',
                                cell: (r) => formatMoney(_, String(r.amount), customer.currency),
                              },
                            ],
                          })
                        ) : (
                          <Text as="p" variant="bodySm" breakWord>
                            {t('settled')}
                          </Text>
                        )}
                      </>
                    }
                  />,
                  <Section
                    title={t('result')}
                    body={
                      <>
                        <RecordForm
                          {...{
                            action: `${url.pathname}${url.search}`,
                            submit: t('save'),
                            submitVariant: 'primary',
                            submitPlacement: canSave ? 'inside' : 'external',
                            errors: errors.map((e) => _(e.code)),
                            fields: [
                              {
                                name: 'state',
                                label: t('state'),
                                type: 'select',
                                options: FOLLOW_UP_STATES.map((value) => ({ value, label: t(value) })),
                              },
                              {
                                name: 'channel',
                                label: t('channel'),
                                type: 'select',
                                options: FOLLOW_UP_CHANNELS.map((value) => ({ value, label: t(value) })),
                              },
                              { name: 'promiseDate', label: t('promiseDate'), type: 'date' },
                              {
                                name: 'promiseAmount',
                                label: `${t('promiseAmount')} (${customer.currency})`,
                                type: 'decimal',
                              },
                              {
                                name: 'disputeReason',
                                label: t('disputeReason'),
                                type: 'textarea',
                                span: 'full',
                              },
                              { name: 'nextActionDate', label: t('next'), type: 'date' },
                              { name: 'notes', label: t('notes'), type: 'textarea', span: 'full' },
                            ].map((field) => ({
                              ...field,
                              value: values[field.name],
                              disabled: !canSave,
                              error: errors.find((e) => e.field === field.name)
                                ? _(errors.find((e) => e.field === field.name)!.code)
                                : undefined,
                            })) as Parameters<typeof RecordForm>[0]['fields'],
                          }}
                        />
                      </>
                    }
                  />,
                  <Section
                    title={t('preview')}
                    body={
                      <>
                        <Notice tone="info" title={t('preview')} message={t('previewOnly')} />
                        <RecordForm
                          {...{
                            action: url.pathname,
                            method: 'get',
                            submit: t('preview'),
                            submitVariant: 'secondary',
                            hidden: { lang: _.locale, returnTo: returnHref },
                            fields: [
                              {
                                name: 'previewChannel',
                                label: t('channel'),
                                type: 'select',
                                value: channel,
                                options: FOLLOW_UP_CHANNELS.map((value) => ({ value, label: t(value) })),
                              },
                            ],
                          }}
                        />
                        <Text as="p" variant="bodySm" breakWord>
                          {t(`${channel}Intro`)} {customer.partnerName}. {t('total')}: {money}.
                        </Text>
                        {customer.invoices.map((invoice) => (
                          <Text as="p" variant="bodySm" breakWord>
                            {String(invoice.name)} · {t('due')}: {String(invoice.dueDate)} ·{' '}
                            {formatMoney(_, String(invoice.amount), customer.currency)}
                          </Text>
                        ))}
                        {channel === 'internal' && snapshot?.notes ? (
                          <Text as="p" variant="bodySm" breakWord>
                            {String(snapshot.notes)}
                          </Text>
                        ) : null}
                        {qr}
                      </>
                    }
                  />,
                ]}
              />
            }
          />,
          { ...frame, topbar: false, chrome: null },
        )
      },
    })
  },
})
