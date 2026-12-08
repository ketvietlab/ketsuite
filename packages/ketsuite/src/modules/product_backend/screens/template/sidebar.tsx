import type { JSXChild } from '@ketvietlab/ketjs-view'
import {
  ActivityTimeline,
  DescriptionList,
  LinkButton,
  Notice,
  Progress,
  Section,
  Stack,
  Surface,
  Text,
} from 'faifo-design'
import { recordModalHref } from '../../../../ui/record-islands.tsx'

import { fieldId, optionLabel } from './fields.tsx'
import { GENERAL_FIELDS, can, editable, instantOf, money, num, t } from './shared.ts'
import type { Context } from './types.ts'

// ── Rail ─────────────────────────────────────────────────────────────────────

const ISSUE_TONE = { critical: 'danger', warning: 'warning', info: 'info' } as const

/** A missing fact links to what fills it: the picture grid's picker, or its field on this page. */
const missingLink = (c: Context, key: string): JSXChild => {
  const label = t(c, `field.${key === 'image' ? 'image' : key}`)
  if (key === 'image')
    return can(c, 'uploadImage') && c.data.record.active ? (
      <LinkButton label={label} href={'#product-image-file'} variant="tertiary" size="compact" />
    ) : (
      <Text children={label} variant="bodySm" />
    )
  // A fact each variant holds is filled in the variants card, so it points there.
  const perVariant = c.data.hasVariants && ['defaultCode', 'barcode', 'costPrice', 'weight'].includes(key)
  const fillable =
    editable(c) &&
    (!perVariant || (can(c, 'saveVariantSetup') && Boolean(c.data.variantSetup))) &&
    !(key === 'costPrice' && !can(c, 'setCost')) &&
    !(key === 'barcode' && !can(c, 'setBarcode')) &&
    !(GENERAL_FIELDS.has(key) && !can(c, 'save'))
  return fillable ? (
    <LinkButton
      label={label}
      href={`#${fieldId(perVariant ? 'variants' : key)}`}
      variant="tertiary"
      size="compact"
    />
  ) : (
    <Text children={label} variant="bodySm" />
  )
}

export const aside = (c: Context): JSXChild | undefined => {
  if (c.creating) return undefined
  const issues = c.data.issues ?? []
  const completeness = c.data.completeness
  const items: JSXChild[] = []
  if (issues.length)
    items.push(
      <Surface
        title={t(c, 'attention')}
        body={
          <Stack
            items={issues.map((issue) => (
              <Notice
                title={t(c, `issue.${issue.code}`)}
                message={[
                  t(c, `issue.${issue.code}Help`, {
                    ...issue.params,
                    available: num(c, issue.params?.available, 3),
                    minimum: num(c, issue.params?.minimum, 3),
                  }),
                  // An issue that names one item counts the others in `others`, not hides them.
                  // `count` is the issue's own number (variants without a barcode) and needs no line.
                  ...(Number(issue.params?.others ?? 0) > 0
                    ? [t(c, `issue.${issue.code}More`, { count: Number(issue.params?.others) })]
                    : []),
                ].join(' ')}
                tone={ISSUE_TONE[issue.tone]}
              />
            ))}
          />
        }
      />,
    )
  if (completeness) {
    const missing = completeness.items.filter((item) => !item.done)
    let tone: 'positive' | 'primary' | 'warning' = 'warning'
    if (completeness.score === 100) tone = 'positive'
    else if (completeness.score >= 70) tone = 'primary'
    items.push(
      <Surface
        title={t(c, 'completeness')}
        body={
          <Stack
            items={[
              <Progress
                value={completeness.score}
                label={
                  missing.length
                    ? t(c, 'filled', {
                        done: completeness.items.length - missing.length,
                        total: completeness.items.length,
                      })
                    : t(c, 'complete')
                }
                tone={tone}
              />,
              missing.length ? (
                <Section
                  title={t(c, 'missing')}
                  body={
                    <Stack
                      gap="tight"
                      inlineAlign="start"
                      items={missing.map((item) => missingLink(c, item.key))}
                    />
                  }
                />
              ) : (
                ''
              ),
            ]}
          />
        }
      />,
    )
  }
  const record = c.data.record
  items.push(
    <Surface
      title={t(c, 'summary')}
      body={
        <DescriptionList
          columns={1}
          items={[
            { id: 'code', label: t(c, 'field.defaultCode'), value: record.defaultCode ?? '—' },
            {
              id: 'type',
              label: t(c, 'field.type'),
              value: t(c, record.type),
            },
            {
              id: 'category',
              label: t(c, 'field.categoryId'),
              value: optionLabel(c.data.categories, record.categoryId),
            },
            { id: 'uom', label: t(c, 'field.uomId'), value: c.data.uomName ?? '—' },
            {
              id: 'updated',
              label: t(c, 'updated'),
              value: record.updatedAt ? instantOf(c, record.updatedAt) : t(c, 'never'),
            },
          ]}
        />
      }
    />,
  )
  if (c.data.bulkEdits?.length)
    items.push(
      <Surface
        title={t(c, 'bulkHistory')}
        body={
          <Stack
            items={c.data.bulkEdits.map((row) => (
              <Text
                children={`${row.name} · ${row.actor} · ${row.field}: ${row.changeLabel ?? (row.fieldKey === 'listPrice' ? money(c, row.value) : (row.valueLabel ?? row.value))} · ${row.changedCount}/${row.productCount}`}
              />
            ))}
          />
        }
      />,
    )
  if (c.data.imports?.length && c.data.importHistoryHref)
    items.push(
      <Surface
        title={t(c, 'importHistory')}
        body={
          <Stack
            items={[
              ...c.data.imports.map((row) => (
                <LinkButton
                  label={row.name}
                  href={recordModalHref(new URL(c.data.importHistoryHref!, 'http://ket.local'), {
                    kind: 'product.import',
                    id: row.id,
                  })}
                  variant="tertiary"
                />
              )),
              <LinkButton label={t(c, 'allImports')} href={c.data.importHistoryHref} variant="tertiary" />,
            ]}
          />
        }
      />,
    )
  if (c.data.lifecycle?.length)
    items.push(
      <Surface
        title={t(c, 'lifecycle')}
        body={
          // Who did it, what, when and why, as the mock's history reads.
          <ActivityTimeline
            label={t(c, 'lifecycle')}
            items={c.data.lifecycle.map((event) => ({
              id: event.id,
              actor: event.actorName ?? t(c, 'lifecycleSystem'),
              action: t(c, event.active ? 'restore' : 'archive'),
              datetime: event.occurredAt,
              timeLabel: instantOf(c, event.occurredAt),
              ...(event.reason ? { detail: event.reason } : {}),
            }))}
          />
        }
      />,
    )
  return <Stack items={items} />
}
