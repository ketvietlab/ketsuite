import { formatDateTime } from '../../../ui/format.ts'
import type { Translator } from '@ketvietlab/ketjs'
import type { SearchFilterConfig } from 'faifo-design'
import type { RowListProps } from '../../../ui/client/row-list-island.tsx'
import { rowListLabels } from '../../backend/row-list-islands.ts'
import type { RowListSearchOptions } from '../../backend/row-list-read.ts'
export const vendorPriceSearchOptions = (_: Translator): RowListSearchOptions => ({
  name: 'purchase-vendor-pricelist-filter',
  bodyId: 'purchase-vendor-pricelist-list',
  functions: {
    apply: 'purchase_backend.applySearchFilter',
    saveFavorite: 'purchase_backend.saveSearchFavorite',
    deleteFavorite: 'purchase_backend.deleteSearchFavorite',
    setDefaultFavorite: 'purchase_backend.setDefaultSearchFavorite',
  },
  labels: { searchPlaceholder: _('purchase_backend.pricelists.title') },
})
export const vendorPriceListProps = (
  _: Translator,
  options: { href: string; read: string; bar: SearchFilterConfig },
): RowListProps => ({
  ...options,
  marker: 'purchase-vendor-pricelist-list',
  lang: _.locale,
  columns: [
    {
      key: 'vendor',
      label: _('purchase_backend.field.vendor'),
      width: 'wide',
      priority: 'primary',
      format: { kind: 'text', field: 'vendor' },
    },
    {
      key: 'product',
      label: _('purchase_backend.field.product'),
      format: { kind: 'text', field: 'product' },
    },
    {
      key: 'min',
      label: _('purchase_backend.field.minQty'),
      format: { kind: 'text', field: 'min' },
      align: 'end',
    },
    {
      key: 'price',
      label: _('purchase_backend.field.priceUnit'),
      format: { kind: 'text', field: 'price' },
      align: 'end',
    },
    {
      key: 'discount',
      label: _('purchase_backend.field.discount'),
      format: { kind: 'text', field: 'discount' },
      align: 'end',
    },
    {
      key: 'delay',
      label: _('purchase_backend.field.delay'),
      format: { kind: 'text', field: 'delay' },
      align: 'end',
    },
    {
      key: 'validity',
      label: _('purchase_backend.field.validity'),
      format: { kind: 'text', field: 'validity' },
      wrap: true,
    },
  ],
  labels: rowListLabels(_, {
    empty: _('purchase_backend.empty'),
    emptyHint: _('purchase_backend.emptyHint'),
    announce: _.locale === 'en' ? '{from}–{to} of {total} prices' : '{from}–{to} / {total} giá',
    announceNone: _('purchase_backend.empty'),
  }),
  controls: { kind: 'bar', config: options.bar },
  open: { kind: 'record', record: 'purchase.vendorPrice' },
  chooseColumns: true,
})

export const vendorPriceValidity = (_: Translator, row: Record<string, unknown>) => {
  const day = (value: unknown) =>
    formatDateTime(_.locale, new Date(`${value}T00:00:00Z`), { dateStyle: 'short', timeZone: 'UTC' })
  const range =
    row.validFrom && row.validUntil
      ? `${day(row.validFrom)} – ${day(row.validUntil)}`
      : row.validFrom
        ? `${_('purchase_backend.validity.from')} ${day(row.validFrom)}`
        : row.validUntil
          ? `${_('purchase_backend.validity.until')} ${day(row.validUntil)}`
          : _('purchase_backend.validity.always')
  return `${_(`purchase_backend.validity.${row.validity ?? 'current'}`)} · ${range}`
}
