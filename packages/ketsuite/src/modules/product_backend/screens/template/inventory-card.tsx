import type { JSXChild } from '@ketvietlab/ketjs-view'
import {
  ActionGroup,
  Badge,
  Button,
  DataTable,
  Inline,
  LinkButton,
  Section,
  Stack,
  Surface,
  Text,
} from 'faifo-design'
import { RecordDialogTrigger } from '../../../../ui/client/record-form.tsx'
import { shelfLifeFields } from '../../../stock/lot-policy.ts'
import { ProductPackagingGrid } from './packaging-grid.tsx'

import { FieldGroup } from './field-group.tsx'
import { FORM_ID, can, num, t } from './shared.ts'
import type { Context, Figures, TemplateModalData, WarehouseRow } from './types.ts'

const levelsOf = (warehouse: WarehouseRow): { min: number; max: number } | null =>
  warehouse.orderpoints.length
    ? warehouse.orderpoints.reduce(
        (sum, rule) => ({ min: sum.min + rule.minQuantity, max: sum.max + rule.maxQuantity }),
        { min: 0, max: 0 },
      )
    : null

const stockTable = (c: Context): JSXChild => {
  const stock = c.data.stock!
  if (!stock.tracked) return <Text children={t(c, 'untracked')} variant="bodySm" tone="muted" />
  if (!stock.warehouses.length) return <Text children={t(c, 'noStock')} variant="bodySm" tone="muted" />
  const figure = (key: keyof Figures) => ({
    key,
    label: t(c, key),
    align: 'end' as const,
    kind: 'number' as const,
    priority: key === 'available' || key === 'onHand' ? ('secondary' as const) : ('tertiary' as const),
    cell: (row: WarehouseRow) => num(c, row[key], 3),
  })
  const level = (key: 'min' | 'max') => ({
    key: `${key}Stock`,
    label: t(c, `${key}Stock`),
    align: 'end' as const,
    kind: 'number' as const,
    priority: 'tertiary' as const,
    cell: (row: WarehouseRow) => {
      const levels = levelsOf(row)
      return levels ? (
        num(c, levels[key], 3)
      ) : (
        <Text children={t(c, 'levelsNone')} variant="bodySm" tone="muted" />
      )
    },
  })
  return (
    <DataTable<WarehouseRow>
      rows={stock.warehouses}
      id={(row) => row.id}
      responsive="stack"
      label={t(c, 'stockByWarehouse')}
      columns={[
        {
          // Nine figures sit beside it: without a width the name is squeezed letter by letter.
          key: 'warehouse',
          label: t(c, 'warehouse'),
          priority: 'primary',
          width: 'medium',
          cell: (row) => row.name,
        },
        ...(['onHand', 'reserved', 'available', 'incoming', 'outgoing', 'forecasted'] as const).map(figure),
        level('min'),
        level('max'),
        ...(can(c, 'orderpoints')
          ? [
              {
                key: 'actions',
                label: t(c, 'actions'),
                align: 'end' as const,
                cell: (row: WarehouseRow) => (
                  <RecordDialogTrigger
                    dialog="levels"
                    id={row.id}
                    children={<Button label={t(c, 'editLevels')} variant="tertiary" disabled={c.busy} />}
                  />
                ),
              },
            ]
          : []),
      ]}
    />
  )
}

type Packaging = NonNullable<TemplateModalData['packagings']>[number]

export const packagingOf = (c: Context): Packaging | undefined =>
  (c.data.packagings ?? []).find((row) => row.id === c.dialog?.params.id)

// The units a product is sold, bought and scanned in besides its own. A product with
// variants keeps a barcode per variant per packaging, set in the variant's dialog.
const packagingSection = (c: Context): JSXChild => {
  if (c.data.packagingGrid === null) return ''
  if (c.data.packagingGrid) return <ProductPackagingGrid context={c} formId={FORM_ID} />
  const rows = c.data.packagings ?? []
  const unit = c.data.uomName ?? ''
  const barcodes = !c.data.hasVariants
  const actions = [
    c.data.links?.uoms ? (
      <LinkButton label={t(c, 'manageUoms')} href={c.data.links.uoms} variant="tertiary" />
    ) : (
      ''
    ),
    can(c, 'addPackaging') && c.data.record.uomId ? (
      <RecordDialogTrigger
        dialog="addPackaging"
        children={<Button label={t(c, 'addPackaging')} variant="secondary" disabled={c.busy} />}
      />
    ) : (
      ''
    ),
  ].filter(Boolean)
  return (
    <Section
      title={t(c, 'packagings')}
      actions={actions.length ? <ActionGroup actions={actions} /> : undefined}
      body={
        rows.length ? (
          <Stack
            items={[
              <DataTable<Packaging>
                rows={rows}
                id={(row) => row.id}
                responsive="stack"
                label={t(c, 'packagings')}
                columns={[
                  {
                    key: 'unit',
                    label: t(c, 'packagingUnit'),
                    priority: 'primary',
                    cell: (row) =>
                      row.active === false ? (
                        <Inline
                          gap="compact"
                          blockAlign="center"
                          items={[
                            row.name,
                            <Badge label={t(c, 'packagingArchived')} tone="neutral" size="small" />,
                          ]}
                        />
                      ) : (
                        row.name
                      ),
                  },
                  {
                    key: 'quantity',
                    label: t(c, 'packagingQuantity'),
                    align: 'end',
                    kind: 'number',
                    cell: (row) => `${num(c, row.quantity, 3)} ${unit}`.trim(),
                  },
                  ...(barcodes
                    ? [
                        {
                          key: 'barcode',
                          label: t(c, 'packagingBarcode'),
                          kind: 'identifier' as const,
                          cell: (row: Packaging) => row.barcode ?? '—',
                        },
                      ]
                    : []),
                  ...(can(c, 'removePackaging') || (barcodes && can(c, 'packagingBarcodes'))
                    ? [
                        {
                          key: 'actions',
                          label: t(c, 'actions'),
                          align: 'end' as const,
                          cell: (row: Packaging) => (
                            <ActionGroup
                              actions={[
                                barcodes && can(c, 'packagingBarcodes') ? (
                                  <RecordDialogTrigger
                                    dialog="packagingBarcode"
                                    id={row.id}
                                    children={
                                      <Button
                                        label={t(c, 'editPackagingBarcode')}
                                        variant="tertiary"
                                        disabled={c.busy}
                                      />
                                    }
                                  />
                                ) : (
                                  ''
                                ),
                                can(c, 'removePackaging') ? (
                                  <RecordDialogTrigger
                                    dialog="removePackaging"
                                    id={row.id}
                                    children={
                                      <Button
                                        label={t(c, 'removePackagingShort')}
                                        variant="tertiary"
                                        disabled={c.busy}
                                      />
                                    }
                                  />
                                ) : (
                                  ''
                                ),
                              ].filter(Boolean)}
                            />
                          ),
                        },
                      ]
                    : []),
                ]}
              />,
              c.data.hasVariants ? (
                <Text children={t(c, 'packagingVariantHelp')} variant="bodySm" tone="muted" />
              ) : (
                ''
              ),
            ]}
          />
        ) : (
          <Text children={t(c, 'noPackagings', { uom: unit })} variant="bodySm" tone="muted" />
        )
      }
    />
  )
}

const storageFields = (c: Context): string[] => {
  if (!c.data.stockEnabled) return ['uomId']
  if (c.data.inventoryTracking !== 'combined') return ['isStorable', 'tracking', ...shelfLifeFields, 'uomId']
  const type = c.draft('type', c.data.record.type)
  if (type !== 'goods') return ['uomId']
  return ['inventoryTracking', ...shelfLifeFields, 'uomId']
}

export const inventoryCard = (c: Context): JSXChild => (
  <Surface
    title={t(c, 'inventory')}
    body={
      <Stack
        divided={true}
        items={[
          <FieldGroup context={c} title={t(c, 'storage')} names={storageFields(c)} />,
          c.creating ? '' : packagingSection(c),
          <FieldGroup
            context={c}
            title={t(c, 'shipping')}
            names={[...(c.data.hasVariants ? [] : ['weight', 'volume']), 'saleDelay', 'hsCode', 'origin']}
            description={c.data.hasVariants ? t(c, 'measureVariants') : null}
          />,
          !c.creating && c.data.stock ? (
            <Section
              title={t(c, 'stockByWarehouse')}
              actions={
                c.data.links?.forecast ? (
                  <LinkButton label={t(c, 'openForecast')} href={c.data.links.forecast} variant="tertiary" />
                ) : undefined
              }
              body={stockTable(c)}
            />
          ) : (
            ''
          ),
        ]}
      />
    }
  />
)
