import {
  Badge,
  Disclosure,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Inline,
  LinkButton,
  Menu,
  MoneyField,
  Notice,
  Section,
  Stack,
  Surface,
  Text,
  Thumbnail,
} from 'faifo-design'
import { recordIsland } from '../../../../ui/client/record-runtime.tsx'
import { relationLabels } from '../../../backend/relation-select.ts'
import { RECORD_NEW_ID, RECORD_PARAM } from '../../../../ui/record-islands.tsx'
import { RecordStateTrigger, recordStateMenuItem } from '../../../../ui/client/record-form.tsx'
import { variantCombinationPreview } from '../../../../ui/client/variant-combinations.ts'
import { productImageUrl } from '../../../../ui/client/product-image.ts'
import { icon } from '../../../../ui/icons.ts'
import { money, num, t } from './shared.ts'
import type { Context } from './types.ts'
import {
  defaultLineVariant,
  variantCountFields,
  variantFieldNames,
  variantManufacturingBadge,
  variantManufacturingSection,
  variantPictureGrid,
} from './variant-line.tsx'
import { variantFieldGroups, variantOwnFieldNames } from './variant-fields.tsx'
import { iconPlus, iconSettings } from 'faifo-design/icons'

const valueName = (id: string) => `attributeValues.${id}`
/** The card key of a combination: its value ids, sorted. The page form names its price `variantPrice.<key>`. */
export const variantKeyOf = (values: Record<string, string>) => Object.values(values).sort().join(',')
const keyOf = variantKeyOf
const editable = (c: Context) => c.data.record.active && c.data.permissions.configureAttributes && !c.busy
const keysOf = (c: Context) =>
  c
    .state(
      'attributeKeys',
      (c.data.variantSetup?.lines ?? [])
        .filter((l) => l.createVariant !== 'no_variant')
        .map((l) => l.attributeId)
        .join(','),
    )
    .split(',')
    .filter(Boolean)
const linesOf = (c: Context) =>
  keysOf(c).flatMap((id) => {
    const attribute = c.data.variantSetup?.catalogue.find((a) => a.attributeId === id)
    if (!attribute) return []
    const saved = c.data.variantSetup?.lines.find((l) => l.attributeId === id)
    const ids = c
      .state(valueName(id), (saved?.values ?? []).map((v) => v.valueId).join(','))
      .split(',')
      .filter(Boolean)
    return [{ ...attribute, values: ids.flatMap((id) => attribute.values.filter((v) => v.valueId === id)) }]
  })
/**
 * The attribute's own modal over this page (P27): the page's address naming that record, so the
 * runtime opens `product.attribute` where the attribute is picked and the page keeps what was typed.
 * A dialog of the page that may be open is not carried along.
 */
const attributeHref = (c: Context, id: string): string => {
  const url = new URL(c.href(c.tab), 'http://ket.local')
  url.searchParams.delete('dialog')
  url.searchParams.delete('dialogId')
  url.searchParams.set(RECORD_PARAM, `product.attribute:${id}`)
  return `${url.pathname}${url.search}`
}
/** An attribute in the add menu: its first values, so two alike are told apart before one is added. */
const attributeSummary = (values: ReadonlyArray<{ name: string }>): string => {
  const names = values.map((value) => value.name)
  const shown = names.slice(0, 4).join(', ')
  return names.length > 4 ? `${shown}, +${names.length - 4}` : shown
}
export const variantPageHidden = (c: Context): Record<string, string> =>
  c.data.record.type !== 'combo' && c.data.variantSetup && editable(c)
    ? { attributeKeys: keysOf(c).join(',') }
    : {}

export function variantPageInput(form: FormData, c: Context) {
  const result: Record<string, unknown> = {}
  if (c.data.permissions.configureAttributes && form.has('attributeKeys')) {
    result.attributeLines = String(form.get('attributeKeys') ?? '')
      .split(',')
      .filter(Boolean)
      .map((attributeId) => ({
        attributeId,
        values: String(form.get(valueName(attributeId)) ?? '')
          .split(',')
          .filter(Boolean)
          .map((valueId) => ({ valueId, priceExtra: '0' })),
      }))
  }
  if (c.data.permissions.saveVariantSetup) {
    const prices = [...form.entries()].filter(([name]) => name.startsWith('variantPrice.'))
    if (prices.length)
      result.variantPrices = Object.fromEntries(
        prices.map(([name, value]) => [name.slice('variantPrice.'.length), String(value).trim() || null]),
      )
  }
  return result
}
/**
 * A product without attributes is its one default variant: its line, named after the product, holds
 * what that variant owns (its count ratio, what manufacturing holds of it), as each variant's does.
 */
function defaultLine(c: Context) {
  const row = defaultLineVariant(c)
  if (!row) return null
  const manufacturing = variantManufacturingSection(c, row)
  const refused = variantFieldNames(row.id).some((name) => Boolean(c.fieldError(name)))
  return (
    <Surface
      tone="subtle"
      body={
        <Disclosure
          summary={c.data.record.name}
          open={refused}
          leading={
            <Thumbnail src={row.image ? productImageUrl(row.image, 'thumb') : null} alt="" size="small" />
          }
          meta={
            <Inline
              items={[
                <Text variant="bodySm">{row.defaultCode ?? '—'}</Text>,
                variantManufacturingBadge(c, row),
              ]}
            />
          }
          body={
            <Stack divided={Boolean(manufacturing)} items={[variantCountFields(c, row), manufacturing]} />
          }
        />
      }
    />
  )
}

export function TemplateVariantsCard({ context: c }: { context: Context }) {
  if (!c.data.variantSetup) return <></>
  const keys = keysOf(c)
  const lines = linesOf(c)
  const setup = c.data.variantSetup
  const allowed = editable(c)
  const unused = setup.catalogue.filter(
    (a) => a.createVariant !== 'no_variant' && !keys.includes(a.attributeId),
  )
  const preview = variantCombinationPreview(
    lines.filter((l) => l.createVariant !== 'no_variant'),
    50,
  )
  const before = new Set(
    setup.lines.filter((line) => line.createVariant !== 'no_variant').map((line) => line.attributeId),
  )
  const added = lines.filter((line) => !before.has(line.attributeId))
  const taken = new Set<string>()
  // A line always shows a figure: nothing saved yet reads as zero, not as a dash.
  const plain = (value: unknown) => num(c, Number(value ?? 0), 6)
  const currency = (value: unknown) => money(c, Number(value ?? 0))
  const valueLabels = {
    ...relationLabels(c.t, t(c, 'p27.chooseValue')),
    choose: t(c, 'p27.chooseValue'),
    createTitle: t(c, 'p27.createValue'),
    createNamed: t(c, 'p27.createNamed'),
  }
  const manage = allowed && c.data.permissions.manageAttributes === true
  // Adding an attribute is a command of the section: its button opens a menu of the attributes the
  // product does not use yet, and choosing one adds its line at once (owner 02-12-2026). The menu's
  // last entry makes a new attribute in the attribute's own modal, over this page.
  const addMenu = allowed ? (
    <Menu
      id="product-add-attribute"
      label={t(c, 'p27.addAttribute')}
      trigger={
        <Inline
          gap="tight"
          wrap={false}
          items={[<Icon icon={iconPlus} size="small" />, t(c, 'p27.addAttribute')]}
        />
      }
      align="end"
      mobileAlign="start"
      items={[
        unused.length
          ? {
              id: 'unused',
              kind: 'group' as const,
              label: t(c, 'p27.addAttributeChoose'),
              items: unused.map((attribute) =>
                recordStateMenuItem({
                  id: attribute.attributeId,
                  label: attribute.name,
                  description: attributeSummary(attribute.values) || undefined,
                  state: 'attributeKeys',
                  value: [...keys, attribute.attributeId].join(','),
                }),
              ),
            }
          : { id: 'all-used', kind: 'label' as const, label: t(c, 'p27.addAttributeAllUsed') },
        ...(manage
          ? [
              { id: 'manage-separator', kind: 'separator' as const },
              {
                id: 'new',
                label: t(c, 'p27.addAttributeNew'),
                leading: <Icon icon={iconPlus} size="small" />,
                href: attributeHref(c, RECORD_NEW_ID),
              },
            ]
          : []),
      ]}
    />
  ) : undefined
  const combinations = () => {
    if (preview.overflow) return <Notice tone="warning" title={t(c, 'p27.limit')} message="" />
    if (!preview.combinations.length) {
      return (
        defaultLine(c) ?? (
          <EmptyState visual="start" title={t(c, 'noVariants')} message={t(c, 'noVariantsHelp')} />
        )
      )
    }
    return (
      <Stack
        gap="compact"
        items={preview.combinations.map((values) => {
          const key = keyOf(values)
          const candidate =
            setup.variants.find((v) => keyOf(v.valueIds) === key) ??
            (before.size && added.every((line) => values[line.attributeId] === line.values[0]?.valueId)
              ? setup.variants.find(
                  (v) =>
                    keyOf(v.valueIds) ===
                    keyOf(Object.fromEntries(Object.entries(values).filter(([id]) => before.has(id)))),
                )
              : undefined)
          const variant = candidate && !taken.has(candidate.id) ? candidate : undefined
          if (variant) taken.add(variant.id)
          const row = c.data.variants?.find((v) => v.id === variant?.id)
          const label = lines
            .flatMap((l) => l.values.filter((v) => v.valueId === values[l.attributeId]).map((v) => v.name))
            .join(' / ')
          const image = row?.image ?? c.data.images[0]?.attachmentId
          const priceName = `variantPrice.${key}`
          const canPrice =
            c.data.record.active && row?.active !== false && c.data.permissions.saveVariantSetup && !c.busy
          const manufacturing = variantManufacturingSection(c, row)
          // A refused save opens the line on the field of it that was refused; the
          // runtime then moves focus to that field.
          const refused = row
            ? [...variantFieldNames(row.id), ...variantOwnFieldNames(c, row.id)].some((name) =>
                Boolean(c.fieldError(name)),
              )
            : false
          return (
            <Surface
              tone="subtle"
              body={
                <Disclosure
                  summary={label}
                  open={refused}
                  leading={
                    <Thumbnail src={image ? productImageUrl(image, 'thumb') : null} alt="" size="small" />
                  }
                  meta={
                    <Inline
                      items={[
                        row ? <Text variant="bodySm">{row.defaultCode ?? '—'}</Text> : null,
                        row ? (
                          <Badge
                            label={t(c, row.active ? 'status.active' : 'status.inactive')}
                            tone={row.active ? 'positive' : 'neutral'}
                            size="small"
                          />
                        ) : null,
                        !variant ? <Badge label={t(c, 'p27.newVariant')} /> : null,
                        row?.available == null ? null : (
                          <Text variant="bodySm" tone="muted">
                            {`${t(c, 'available')}: ${plain(row.available)}`}
                          </Text>
                        ),
                        variantManufacturingBadge(c, row),
                      ]}
                    />
                  }
                  body={(() => {
                    const price = canPrice ? (
                      <MoneyField
                        id={`product-price-${key}`}
                        name={priceName}
                        label={t(c, 'variantPrice')}
                        locale={c.data.lang}
                        width="sm"
                        value={c.draft(
                          priceName,
                          row?.listPriceOverride == null ? '' : String(row.listPriceOverride),
                        )}
                        help={c.t('product_backend.ws.variantPriceHelp', {
                          price: currency(row?.basePrice ?? row?.price ?? c.data.record.listPrice),
                        })}
                        error={c.fieldError('variantPrices')}
                      />
                    ) : (
                      <Field
                        id={`product-price-${key}`}
                        name={`${priceName}.read`}
                        label={t(c, 'price')}
                        control={<Text>{plain(row?.price ?? c.data.record.listPrice)}</Text>}
                      />
                    )
                    // A combination not saved yet has only its price until the save makes it.
                    if (!row) return price
                    const own = variantFieldGroups(c, row, price)
                    const count = variantCountFields(c, row)
                    return (
                      <Stack
                        divided
                        items={[
                          own.active,
                          ...own.groups,
                          count ? (
                            <Stack
                              gap="column"
                              items={[
                                <Text as="h3" variant="headingSm">
                                  {t(c, 'variantGroup.count')}
                                </Text>,
                                count,
                              ]}
                            />
                          ) : null,
                          variantPictureGrid(c, row),
                          manufacturing,
                        ].filter(Boolean)}
                      />
                    )
                  })()}
                />
              }
            />
          )
        })}
      />
    )
  }

  return (
    <Surface
      id="product-record-variants"
      title={t(c, 'p27.title')}
      body={
        <Stack
          divided
          items={[
            <Section
              title={t(c, 'p27.attributes')}
              actions={addMenu}
              body={
                <Stack
                  items={[
                    // One attribute a line, divided from the next: its values as tags across the card and, at
                    // the line's end, the attribute's own modal (gear) and the way to take it off.
                    lines.length ? (
                      <Stack
                        divided
                        items={lines.map((line) => (
                          <Field
                            id={`product-values-${line.attributeId}`}
                            name={valueName(line.attributeId)}
                            label={line.name}
                            error={c.fieldError('attributeLines')}
                            control={
                              allowed ? (
                                recordIsland('backend.relation-select', {
                                  id: `product-values-${line.attributeId}-picker`,
                                  config: {
                                    name: valueName(line.attributeId),
                                    triggerId: `product-values-${line.attributeId}`,
                                    ariaLabel: line.name,
                                    multiple: true,
                                    presentation: 'tags',
                                    values: line.values.map((v) => v.valueId),
                                    options: line.values.map((v) => ({ value: v.valueId, label: v.name })),
                                    labels: valueLabels,
                                    manager: {
                                      listFunction: 'product.listAttributeValues',
                                      listInput: { attributeId: line.attributeId },
                                      searchInDropdown: true,
                                      ...(c.data.permissions.createAttributeValue
                                        ? {
                                            saveFunction: 'product.saveAttributeValue',
                                            saveDefaults: { attributeId: line.attributeId },
                                            fields: [
                                              { name: 'name', label: t(c, 'field.name'), required: true },
                                            ],
                                          }
                                        : {}),
                                    },
                                  },
                                })
                              ) : (
                                <Text>{line.values.map((v) => v.name).join(', ') || '—'}</Text>
                              )
                            }
                            action={
                              allowed ? (
                                <Inline
                                  gap="tight"
                                  wrap={false}
                                  items={[
                                    manage ? (
                                      <LinkButton
                                        label={`${t(c, 'p27.editAttribute')}: ${line.name}`}
                                        icon={iconSettings}
                                        iconOnly
                                        variant="tertiary"
                                        href={attributeHref(c, line.attributeId)}
                                      />
                                    ) : null,
                                    <RecordStateTrigger
                                      name="attributeKeys"
                                      value={keys.filter((k) => k !== line.attributeId).join(',')}
                                      resetFields={[valueName(line.attributeId)]}
                                      children={
                                        <IconButton
                                          label={`${t(c, 'p27.removeAttribute')}: ${line.name}`}
                                          icon={icon('x')}
                                          variant="tertiary"
                                        />
                                      }
                                    />,
                                  ].filter(Boolean)}
                                />
                              ) : undefined
                            }
                          />
                        ))}
                      />
                    ) : null,
                    <Text tone="muted" variant="bodySm">
                      {t(c, 'p27.saveHelp')}
                    </Text>,
                  ].filter(Boolean)}
                />
              }
            />,
            <Section title={t(c, 'variants')} body={combinations()} />,
          ]}
        />
      }
    />
  )
}
