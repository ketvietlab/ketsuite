import type { JSXChild } from '@ketvietlab/ketjs-view'
import {
  DataTable,
  DescriptionList,
  EmptyState,
  Grid,
  LinkButton,
  Metric,
  Section,
  Stack,
  Surface,
  Text,
} from 'faifo-design'
import { recordIsland } from '../../../../ui/client/record-runtime.tsx'
import {
  pictureAddForm,
  pictureRemoveForm,
  pictureReorderForm,
  pictureReorderFormId,
} from '../picture-grid.tsx'
import { ProductSupplierGrid } from './supplier-grid.tsx'
import { IMAGE_ADD_FORM, IMAGE_REMOVE_FORM, productPictureGrid, variantImageForm } from './variant-line.tsx'
import { TemplateVariantsCard } from './variants-card.tsx'

import { FieldGroup } from './field-group.tsx'
import { fieldId, isCombo } from './fields.tsx'
import { can, dayOf, editable, money, num, qty, seesMoney, t } from './shared.ts'
import type { Context, VendorRow } from './types.ts'

export const metrics = (c: Context): JSXChild => {
  const { stock, sales, margin, links } = c.data
  const items: JSXChild[] = []
  if (stock?.tracked) {
    items.push(
      <Metric
        label={t(c, 'metricAvailable')}
        value={qty(c, stock.totals.available)}
        detail={t(c, 'detailStock', {
          onHand: num(c, stock.totals.onHand, 3),
          reserved: num(c, stock.totals.reserved, 3),
        })}
        tone={stock.totals.available > 0 ? 'positive' : 'danger'}
      />,
      <Metric
        label={t(c, 'metricIncoming')}
        value={qty(c, stock.totals.incoming)}
        detail={t(c, 'detailForecast', { forecast: qty(c, stock.totals.forecasted) })}
        href={links?.forecast ?? null}
      />,
    )
  }
  if (sales)
    items.push(
      <Metric
        label={t(c, 'metricSold', { n: sales.days })}
        value={qty(c, sales.quantity)}
        detail={
          sales.revenue === null
            ? t(c, 'detailSoldQty', { orders: sales.orders })
            : t(c, 'detailSold', { orders: sales.orders, revenue: money(c, sales.revenue) })
        }
        href={links?.orders ?? null}
      />,
    )
  if (margin) {
    let tone: 'danger' | 'warning' | 'positive' = 'positive'
    if (margin.percent < 0) tone = 'danger'
    else if (margin.percent < 20) tone = 'warning'
    items.push(
      <Metric
        label={t(c, 'metricMargin')}
        value={`${num(c, margin.percent, 1)}%`}
        detail={t(c, 'detailMargin', { profit: money(c, margin.profit), uom: c.data.uomName ?? '' })}
        tone={tone}
      />,
    )
  } else if (
    // A priced product without a cost keeps the slot: the gap is why the margin is unknown.
    !isCombo(c) &&
    seesMoney(c) &&
    c.data.record.saleOk !== false &&
    Number(c.data.record.listPrice) > 0
  )
    items.push(
      <Metric
        label={t(c, 'metricMargin')}
        value={'—'}
        detail={t(c, 'detailNoCost')}
        href={editable(c) && !c.data.hasVariants && can(c, 'setCost') ? `#${fieldId('costPrice')}` : null}
      />,
    )
  // Four fixed slots keep each figure the same size on every product, whatever applies to it.
  return items.length ? <Grid columns={4} mobileColumns={2} items={items} /> : ''
}

export const mediaCard = (c: Context): JSXChild => {
  // Whoever may neither see nor add images has no use for the card (permissions.viewImages).
  if (!can(c, 'viewImages') && !can(c, 'uploadImage')) return null
  // A picture grid: saved pictures open in the design system's viewer; a chosen picture uploads at
  // once through its own form (the grid sits inside the page's save form) and becomes the cover.
  const grid = productPictureGrid(c) ?? (
    <EmptyState visual="start" title={t(c, 'noImages')} message={t(c, 'noImagesHelp')} />
  )
  // Other modules' image tooling (`product_backend:template.media`) sits under the pictures.
  const extension = (c.data.mediaExtension ?? []).map((entry) =>
    recordIsland(entry.island, { templateId: c.id }),
  )
  return (
    <Surface title={t(c, 'media')} body={extension.length ? <Stack items={[grid, ...extension]} /> : grid} />
  )
}

/**
 * The forms the picture grids send with, kept outside the page's save form: one uploads a product
 * picture, one takes a picture off (its command asks first), one per variant uploads its picture,
 * and one for the product and one per variant save a new order of their pictures.
 */
export const pictureForms = (c: Context): JSXChild[] => {
  if (c.creating || !c.data.record.active) return []
  const forms: JSXChild[] = []
  if (can(c, 'uploadImage')) {
    forms.push(pictureAddForm(c, { id: IMAGE_ADD_FORM, command: 'addImage' }))
    for (const variant of c.data.variants ?? [])
      forms.push(
        pictureAddForm(c, {
          id: variantImageForm(variant.id),
          command: 'addVariantImage',
          hidden: { productId: variant.id },
        }),
      )
  }
  if (can(c, 'removeImage'))
    forms.push(pictureRemoveForm(c, { id: IMAGE_REMOVE_FORM, command: 'removeImage' }))
  if (can(c, 'reorderImage')) {
    forms.push(pictureReorderForm(c, { id: pictureReorderFormId(IMAGE_ADD_FORM), command: 'reorderImages' }))
    for (const variant of c.data.variants ?? [])
      forms.push(
        pictureReorderForm(c, {
          id: pictureReorderFormId(variantImageForm(variant.id)),
          command: 'reorderVariantImages',
          hidden: { productId: variant.id },
        }),
      )
  }
  return forms
}

const pricingMargin = (c: Context): JSXChild => {
  if (c.creating || isCombo(c)) return ''
  if (!seesMoney(c))
    return (
      <Text variant="bodySm" tone="muted">
        {t(c, 'noMoney')}
      </Text>
    )
  const margin = c.data.margin
  return (
    <Section
      title={t(c, 'marginLabel')}
      description={t(c, c.data.hasVariants ? 'savedBasisVariants' : 'savedBasis')}
      body={
        <DescriptionList
          columns="auto"
          items={[
            { id: 'profit', label: t(c, 'profit'), value: margin ? money(c, margin.profit) : '—' },
            {
              id: 'margin',
              label: t(c, 'marginLabel'),
              value: margin ? `${num(c, margin.percent, 1)}%` : '—',
            },
          ]}
        />
      }
    />
  )
}

export const pricingCard = (c: Context): JSXChild => {
  const prices = [
    'listPrice',
    'compareAtPrice',
    ...(seesMoney(c) && !c.data.hasVariants && !isCombo(c) ? ['costPrice'] : []),
  ]
  return (
    <Surface
      title={t(c, isCombo(c) ? 'prices' : 'pricing')}
      body={
        <Stack
          divided={true}
          items={[
            <FieldGroup
              context={c}
              title={t(c, 'prices')}
              names={prices}
              description={seesMoney(c) && c.data.hasVariants ? t(c, 'costVariants') : null}
            />,
            pricingMargin(c),
          ]}
        />
      }
    />
  )
}

export const variantsCard = (c: Context): JSXChild => <TemplateVariantsCard context={c} />

export const extensionCards = (c: Context): JSXChild[] =>
  (c.data.extensionTabs ?? []).map((block) => (
    <Surface
      title={block.label}
      body={recordIsland(block.island, { templateId: c.id, locale: c.data.lang })}
    />
  ))

export const vendorsCard = (c: Context): JSXChild => {
  if (isCombo(c)) return null
  if (c.data.suppliers) return <ProductSupplierGrid context={c} />
  const vendors = c.data.vendors
  if (!vendors) return ''
  return (
    <Surface
      title={t(c, 'vendors')}
      actions={
        c.data.links?.vendorPricelists ? (
          <LinkButton
            label={t(c, 'openPricelists')}
            href={c.data.links.vendorPricelists}
            variant="tertiary"
          />
        ) : undefined
      }
      body={
        vendors.length ? (
          <DataTable<VendorRow>
            rows={vendors}
            id={(row) => row.id}
            responsive="stack"
            label={t(c, 'vendors')}
            columns={[
              {
                key: 'vendor',
                label: t(c, 'vendor'),
                priority: 'primary',
                width: 'medium',
                cell: (row) => row.vendor,
              },
              {
                key: 'vendorCode',
                label: t(c, 'vendorCode'),
                kind: 'identifier',
                priority: 'tertiary',
                cell: (row) => row.vendorCode ?? '—',
              },
              ...(seesMoney(c)
                ? [
                    {
                      key: 'price',
                      label: t(c, 'purchasePrice'),
                      align: 'end' as const,
                      kind: 'currency' as const,
                      cell: (row: VendorRow) => money(c, row.price),
                    },
                  ]
                : []),
              {
                key: 'minQty',
                label: t(c, 'minQty'),
                align: 'end',
                kind: 'number',
                cell: (row) => qty(c, row.minQty),
              },
              {
                key: 'lead',
                label: t(c, 'lead'),
                align: 'end',
                kind: 'number',
                cell: (row) => t(c, 'days', { n: row.delay }),
              },
              {
                key: 'validTo',
                label: t(c, 'validTo'),
                kind: 'date',
                priority: 'tertiary',
                cell: (row) => (row.dateEnd ? dayOf(c, row.dateEnd) : t(c, 'open')),
              },
            ]}
          />
        ) : (
          <EmptyState visual="empty" title={t(c, 'noVendors')} message={t(c, 'noVendorsHelp')} />
        )
      }
    />
  )
}

export const activityCard = (c: Context): JSXChild =>
  c.data.collaboration?.length ? (
    <Surface
      title={t(c, 'activity')}
      body={
        <Stack
          items={c.data.collaboration.map((entry) =>
            recordIsland(entry.island, { resModel: 'product.Template', resId: c.id, lang: c.data.lang }),
          )}
        />
      }
    />
  ) : (
    ''
  )
