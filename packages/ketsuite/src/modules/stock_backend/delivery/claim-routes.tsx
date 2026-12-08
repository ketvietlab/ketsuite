import { text, type Row, type Route, type ServeContext } from '@ketvietlab/ketjs'
import { FileUpload, Notice, Stack } from 'faifo-design'
import { RecordForm, RecordScreen, Surface } from '../../../ui/index.ts'
import { adminPage, inLocale } from '../../backend/screen.ts'
import { seeOther } from '../../backend/forms.ts'
import { receiveAttachment, serveAttachment, type Attachment } from '../../storage/routes.ts'

const shipmentPath = (id: unknown) => `/admin/stock/shipments/${encodeURIComponent(String(id))}`

/** Same-origin form posts only: the upload writes a file and a claim. */
const crossSite = (req: Parameters<Route>[1]) => {
  if (req.headers['sec-fetch-site'] === 'cross-site') return true
  try {
    return Boolean(req.headers.origin && new URL(String(req.headers.origin)).host !== req.headers.host)
  } catch {
    return true
  }
}

/**
 * #2338: adds one evidence file to a shipment's open claim. The file is private to the claim, and the claim
 * accepts it only while the carrier has not answered.
 */
export const claimEvidenceRoute =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (!['GET', 'POST'].includes(req.method ?? 'GET')) return text('GET or POST', { status: 405 })
    // The claim's own grants decide the upload; no general storage right is needed or granted.
    for (const fn of ['stock.getShipment', 'stock.attachShipmentClaimEvidence'])
      if (!(await ctx.allows(fn, url, req))) return text('Forbidden', { status: 403 })
    const shipment = (await ctx.call('stock.getShipment', { id: params.id }, url, req)) as Row | null
    if (!shipment) return text('Not found', { status: 404 })
    const claim = ((shipment.claims as Row[] | undefined) ?? []).find(
      (row) => row.id === shipment.claimId && ['open', 'submitted'].includes(String(row.state)),
    )
    if (!claim) return text('Not found', { status: 404 })
    let failed = false
    if (req.method === 'POST') {
      if (crossSite(req)) return text('Forbidden', { status: 403 })
      let file: Attachment | undefined
      try {
        file = await receiveAttachment(ctx, url, req, {
          resModel: 'stock.ShipmentClaim',
          resId: String(claim.id),
          public: false,
          maxBytes: 5 * 1024 * 1024,
          // The receiver names the exact claim it stores for, checked above.
          persistAttachment: async (input) =>
            (await ctx.callUnchecked('storage.createAttachment', input, url, req)) as Attachment,
        })
        const result = (await ctx.call(
          'stock.attachShipmentClaimEvidence',
          { id: claim.id, attachmentId: file.id },
          url,
          req,
        )) as Row
        if (result.ok === true) return seeOther(inLocale(url, shipmentPath(shipment.id)))
        failed = true
      } catch {
        failed = true
      }
      // A file the claim refused is no one's: remove it rather than leave a stray private upload.
      if (file)
        await ctx.callUnchecked('storage.removeAttachment', { id: file.id }, url, req).catch(() => undefined)
    }
    return adminPage(ctx, url, req, {
      title: 'stock_backend.claim.evidenceAdd',
      body: (_, frame) => {
        const label = (key: string) => _(`stock_backend.claim.${key}`)
        return (
          <RecordScreen
            translator={_}
            title={`${label('evidenceAdd')} · ${String(shipment.name)}`}
            frame={frame}
            body={
              <Stack
                items={[
                  failed ? (
                    <Notice tone="warning" title={label('evidenceAdd')} message={label('evidenceFailed')} />
                  ) : null,
                  <Surface
                    body={
                      <RecordForm
                        action={`${url.pathname}${url.search}`}
                        enctype="multipart/form-data"
                        submit={label('evidenceAdd')}
                        submitVariant="primary"
                        cancelHref={inLocale(url, shipmentPath(shipment.id))}
                        cancelLabel={_('stock_backend.action.back')}
                        fields={[
                          {
                            name: 'file',
                            standaloneControl: true,
                            label: label('evidence'),
                            control: (
                              <FileUpload
                                id="shipment-claim-evidence"
                                span="full"
                                name="file"
                                label={label('evidence')}
                                accept="image/png,image/jpeg,image/webp,application/pdf"
                                required
                                help={label('evidenceHelp')}
                              />
                            ),
                          },
                        ]}
                      />
                    }
                  />,
                ]}
              />
            }
          />
        )
      },
    })
  }

/**
 * One evidence file of a claim, for a reader who may see the claim. A file the claim does not list is not found,
 * the same answer as a refusal, so the route says nothing about other files.
 */
export const claimEvidenceFileRoute =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return text('GET or HEAD', { status: 405 })
    if (!(await ctx.allows('stock.getShipmentClaimEvidence', url, req)))
      return text('not found', { status: 404 })
    const { attachment } = (await ctx.call(
      'stock.getShipmentClaimEvidence',
      { id: params.claimId, attachmentId: params.attachmentId },
      url,
      req,
    )) as { attachment: Attachment | null }
    if (!attachment) return text('not found', { status: 404 })
    return serveAttachment(ctx, url, req, attachment)
  }

/** Where a claim's evidence file opens. */
export const claimEvidenceHref = (claimId: unknown, attachmentId: unknown, query: string) =>
  `/admin/stock/shipment-claims/${encodeURIComponent(String(claimId))}/evidence/${encodeURIComponent(
    String(attachmentId),
  )}${query ? `?${query}` : ''}`
