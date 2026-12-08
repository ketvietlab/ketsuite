import type { Translator } from '@ketvietlab/ketjs'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { DescriptionList, Inline, Link, LinkButton, Section as AnchoredSection } from 'faifo-design'
import type { FaifoGridIslandConfig } from 'faifo-design'
import { formatMoney } from '../../../ui/money-format.ts'
import { formatDateTime } from '../../../ui/format.ts'
import { islands as backendIslands } from '../../backend/islands.ts'
import { ProductionOrderHelp } from './order-help.tsx'
import { ketGridLocale } from '../../../ui/ket-grid-locale.ts'
import {
  badge,
  button,
  dataTable,
  FormCluster,
  FormPage,
  Notice,
  RecordActions,
  RecordForm,
  Section,
  shell,
  stack,
} from '../../../ui/index.ts'
import type { Frame } from '../../../ui/index.ts'

export type ManufacturingOrderExecutionRow = Record<string, unknown>

/** One component of an order as the use grid shows it: totals in the product's unit. */
export type ManufacturingConsumptionRow = {
  productId: string
  product: string
  unit: string
  need: string
  consumed: string
  /** Given back to stock, already out of `consumed`. */
  returned?: string
  /** In a deployment that counts some components in pieces: whether this one is, and its use in pieces. */
  pieces?: { enabled: boolean; value: string | null }
  /** Added on the order rather than asked by its BOM (M11): it needs nothing, so it is never overused. */
  extra?: boolean
  /** Something of it was recorded (used, returned or scrapped): it stays, with its product. */
  used?: boolean
  /** Of its use, what the source lacked and was taken below zero (M11). */
  short?: string
}

/** One material of a draft order as its grid shows it (M11): what is needed, loss included. */
export type ManufacturingPlanRow = {
  id: string
  productId: string
  product: string
  quantity: string
  unit: string
}

/** A draft order's materials (M11), for a reader who may confirm or save the draft. */
export type ManufacturingDraftPlan = {
  rows: ManufacturingPlanRow[]
  /** Typed for this draft; otherwise what its BOM asks for its quantity. */
  saved: boolean
  /** The order has a BOM in use; without one, confirming keeps the rows as the product's BOM. */
  bom: boolean
  /** The reader may rewrite the BOM in use from the rows on confirmation. */
  updateBom: boolean
  /** Whether the component picker may search the catalogue as the reader types. */
  searchProducts: boolean
  /** Whether the reader may save the rows without confirming. */
  save: boolean
  /** What the grid posted when its save or confirmation was refused, shown again to be corrected. */
  carry?: unknown
}

/** What the order makes (Q23): read-only on its page, with what was made so far. */
export type ManufacturingOrderWhat = {
  product: string
  unit: string
  scheduled: string | null
}

/** What the floor can do besides recording use and output. */
export type ManufacturingFloorOptions = {
  /** What the order makes, shown as facts (Q23). */
  what?: ManufacturingOrderWhat
  /** A draft's materials (M11). */
  plan?: ManufacturingDraftPlan
  /** A `warning` BOM: the use form carries the overuse confirmation. */
  warning: boolean
  /** Kilograms per unit and tolerance (%), when output is weighed. */
  weigh: { unitWeight: string; tolerance: string } | null
  /** The order's own product, which may be scrapped as well as its components. */
  product: { id: string; name: string }
  /** Whether the reader may give components back and report scrap. */
  manage: boolean
  /**
   * Whether the reader records use on this open order, whatever lines it has: an order made without
   * a BOM starts with none (M11). Lines may then be added, dropped and swapped while unused.
   */
  recordUse?: boolean
  /** Whether the component picker may search the catalogue as the reader types. */
  searchProducts?: boolean
  /** The deployment counts some components in pieces, so an added line may take its use in pieces. */
  countPieces?: boolean
  /**
   * The order's BOM warns or blocks (Q18): a line it gave keeps its product. Lines may still be added
   * and unused ones deleted under any policy (Q22); without a BOM, or under a flexible one, a line's
   * product may be swapped as well.
   */
  fixedLines?: boolean
  /**
   * Nothing was recorded yet on an order whose lines are free (M12): each line shows what the BOM
   * asks as its use, so the floor corrects what differs and records the rest as shown.
   */
  prefill?: boolean
  /** Sales records for the floor on this order and must name who reported the figures (M11). */
  forSale?: boolean
  /** The people on the floor who may have reported the figures, the reader aside. */
  reporters?: Array<{ id: string; name: string }>
  /** Whether the reader may open an operation's page; otherwise operations are listed unlinked. */
  workLinks?: boolean
  /** The records of use on the order, latest first (M11). */
  reports?: ManufacturingConsumptionReport[]
  /** The page the reader came from, such as the sale that opened the order (M11): its Back returns there. */
  back?: string | null
  /**
   * What the reader may do to the order and its operations; an action they may not take is not
   * offered. Left out, every action the order's state allows is offered.
   */
  may?: { confirm: boolean; start: boolean; complete: boolean; cancel: boolean; work: boolean }
}

/**
 * One record of use: when, who recorded it, who reported it, its transfer and each line it raised,
 * with the lines the same save dropped or added. A save that only changed lines has no transfer.
 */
export type ManufacturingConsumptionReport = {
  id: string
  pickingId: string | null
  recordedAt: string
  recordedBy: string
  reportedBy: string
  forSale: boolean
  lines: Array<{ product: string; quantity: string; unit: string; pieces: string | null }>
  removed?: string[]
  added?: string[]
}

/** Where a drafted order came from (P12): its source, the sale or rule as a link when readable, and its deadline. */
export type ManufacturingOrderSource = {
  kind: 'sale' | 'rule' | 'manual'
  document: { label: string; href: string | null } | null
  deadline: string | null
  /** The sale was cancelled or changed after this order was confirmed (#1949). */
  notice: 'cancelled' | 'changed' | null
}

const sourceSection = (_: Translator, source: ManufacturingOrderSource) => (
  <Section
    title={_('manufacturing_backend.source.title')}
    body={stack([
      source.notice ? (
        <Notice
          tone="warning"
          title={_(`manufacturing_backend.source.notice.${source.notice}`)}
          message={_(`manufacturing_backend.source.noticeHelp.${source.notice}`)}
        />
      ) : null,
      <DescriptionList
        label={_('manufacturing_backend.source.title')}
        items={[
          {
            id: 'source',
            label: _('manufacturing_backend.field.orderSource'),
            value: _(`manufacturing_backend.orderSource.${source.kind}`),
          },
          ...(source.document
            ? [
                {
                  id: 'document',
                  label: _(`manufacturing_backend.source.${source.kind === 'sale' ? 'sale' : 'rule'}`),
                  value: source.document.href ? (
                    <Link href={source.document.href} label={source.document.label} />
                  ) : (
                    source.document.label
                  ),
                },
              ]
            : []),
          ...(source.deadline
            ? [
                {
                  id: 'deadline',
                  label: _('manufacturing_backend.source.deadline'),
                  value: new Intl.DateTimeFormat(_.locale === 'en' ? 'en-GB' : 'vi-VN', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                  }).format(new Date(source.deadline)),
                },
              ]
            : []),
        ]}
      />,
    ])}
  />
)

/** The quality checks of an order's lots, and whether the reader may check them. */
export type ManufacturingQuality = {
  checks: Array<{
    id: string
    lotName: string
    state: string
    ph: string | null
    sensory: string | null
    note: string | null
    /** The BOM's pH range, worded. */
    range: string
    /** Checked against a template (#1947): what it asks for while pending, what it found once checked. */
    template?: {
      criteria: Array<{ id: string; name: string; requirement: string; range: boolean; required: boolean }>
      results: Array<{ name: string; value: string; passed: boolean | null }>
    }
  }>
  check: boolean
}

/** A pending template check's criteria, one row each: a reading for a range, a verdict for a pass/fail. */
const criteriaGrid = (
  _: Translator,
  check: ManufacturingQuality['checks'][number],
  form: string,
): FaifoGridIslandConfig => ({
  label: _('manufacturing_backend.quality.criteriaOf', { lot: check.lotName }),
  ...ketGridLocale(_.locale === 'en' ? 'en' : 'vi'),
  columns: [
    { key: 'name', label: _('manufacturing_backend.quality.criterion'), type: 'text' },
    { key: 'requirement', label: _('manufacturing_backend.quality.requirement'), type: 'text' },
    {
      key: 'value',
      label: _('manufacturing_backend.quality.value'),
      type: 'number',
      editable: true,
      lockedBy: 'verdictOnly',
      width: 120,
    },
    {
      key: 'verdict',
      label: _('manufacturing_backend.quality.verdict'),
      type: 'select',
      editable: true,
      lockedBy: 'readingOnly',
      options: ['pass', 'fail'].map((value) => ({
        value,
        label: _(`manufacturing_backend.quality.sensory.${value}`),
      })),
      width: 140,
    },
    { key: 'required', label: _('manufacturing_backend.quality.required'), type: 'text', width: 112 },
  ],
  rows: (check.template?.criteria ?? []).map((criterion) => ({
    id: criterion.id,
    name: criterion.name,
    requirement: criterion.requirement,
    value: null,
    verdict: null,
    required: criterion.required
      ? _('manufacturing_backend.quality.requiredYes')
      : _('manufacturing_backend.quality.requiredNo'),
    verdictOnly: !criterion.range,
    readingOnly: criterion.range,
  })),
  name: 'results',
  form,
  visibleRows: 8,
})

const qualityTone = (state: string) =>
  state === 'passed' ? 'positive' : state === 'failed' ? 'danger' : 'warning'

/** Lots waiting for their check head the section; each pending lot has its own form for the foreman. */
const qualitySection = (_: Translator, quality: ManufacturingQuality, action: string) => {
  const pending = quality.checks.filter((check) => check.state === 'pending')
  return (
    <Section
      title={_('manufacturing_backend.quality.title')}
      body={stack([
        pending.length ? (
          <Notice
            tone="warning"
            title={_('manufacturing_backend.quality.pending')}
            message={_('manufacturing_backend.quality.pendingLots', {
              lots: pending.map((check) => check.lotName).join(', '),
            })}
          />
        ) : null,
        dataTable(_, {
          rows: quality.checks,
          id: (check) => check.id,
          columns: [
            {
              key: 'lot',
              label: _('manufacturing_backend.quality.lot'),
              cell: (check) => check.lotName,
              priority: 'primary',
            },
            {
              key: 'state',
              label: _('manufacturing_backend.field.state'),
              cell: (check) =>
                badge(
                  _(`manufacturing_backend.quality.state.${check.state}`),
                  qualityTone(check.state),
                  check.state,
                ),
            },
            ...(quality.checks.some((check) => !check.template)
              ? [
                  {
                    key: 'ph',
                    label: _('manufacturing_backend.quality.ph'),
                    cell: (check: ManufacturingQuality['checks'][number]) =>
                      check.template ? '—' : `${check.ph ?? '—'} (${check.range})`,
                  },
                  {
                    key: 'sensory',
                    label: _('manufacturing_backend.quality.sensory'),
                    cell: (check: ManufacturingQuality['checks'][number]) =>
                      check.sensory ? _(`manufacturing_backend.quality.sensory.${check.sensory}`) : '—',
                  },
                ]
              : []),
            ...(quality.checks.some((check) => check.template)
              ? [
                  {
                    key: 'results',
                    label: _('manufacturing_backend.quality.results'),
                    cell: (check: ManufacturingQuality['checks'][number]) =>
                      check.template?.results.length
                        ? check.template.results
                            .map(
                              (result) =>
                                `${result.name}: ${result.value}${result.passed === false ? ` (${_('manufacturing_backend.quality.sensory.fail').toLowerCase()})` : ''}`,
                            )
                            .join(' · ')
                        : '—',
                  },
                ]
              : []),
            {
              key: 'note',
              label: _('manufacturing_backend.quality.note'),
              cell: (check) => check.note ?? '—',
            },
          ],
        }),
        ...(quality.check
          ? pending.map((check) => {
              const form = `manufacturing-order-quality-${check.id.replace(/[^A-Za-z0-9_-]/g, '-')}`
              return check.template ? (
                <Section
                  title={_('manufacturing_backend.quality.criteriaOf', { lot: check.lotName })}
                  body={stack([
                    html`${trustedMarkup(
                      renderIsland(
                        'backend.ket-grid',
                        (props) => backendIslands['backend.ket-grid'].view!(props as never),
                        { id: `${form}-criteria`, config: criteriaGrid(_, check, form) },
                      ),
                    )}`,
                    <RecordForm
                      id={form}
                      action={action}
                      hidden={{ action: 'quality', checkId: check.id }}
                      fields={[
                        { name: 'note', label: _('manufacturing_backend.quality.note'), type: 'textarea' },
                      ]}
                      submit={_('manufacturing_backend.quality.check')}
                      submitVariant="primary"
                    />,
                  ])}
                />
              ) : (
                <RecordForm
                  id={form}
                  action={action}
                  hidden={{ action: 'quality', checkId: check.id }}
                  fields={[
                    {
                      name: 'ph',
                      label: _('manufacturing_backend.quality.phOf', { lot: check.lotName }),
                      type: 'decimal',
                      required: true,
                      help: _('manufacturing_backend.quality.range', { range: check.range }),
                      span: 'half',
                    },
                    {
                      name: 'sensory',
                      label: _('manufacturing_backend.quality.sensory'),
                      type: 'select',
                      required: true,
                      options: ['pass', 'fail'].map((value) => ({
                        value,
                        label: _(`manufacturing_backend.quality.sensory.${value}`),
                      })),
                      span: 'half',
                    },
                    { name: 'note', label: _('manufacturing_backend.quality.note'), type: 'textarea' },
                  ]}
                  submit={_('manufacturing_backend.quality.check')}
                  submitVariant="primary"
                />
              )
            })
          : []),
      ])}
    />
  )
}

const CONSUME_FORM = 'manufacturing-order-consume'

/** What the use grid shows of a line: before anything is recorded on a free order, what the BOM asks. */
const shownUse = (row: ManufacturingConsumptionRow, prefill: boolean) =>
  prefill ? Math.max(Number(row.need), Number(row.consumed)) : Number(row.consumed)

const consumptionGrid = (
  _: Translator,
  rows: ManufacturingConsumptionRow[],
  searchProducts = false,
  counted = false,
  lines: { fixed?: boolean; prefill?: boolean } = {},
): FaifoGridIslandConfig => ({
  label: _('manufacturing_backend.consume.title'),
  ...ketGridLocale(_.locale === 'en' ? 'en' : 'vi'),
  columns: [
    // Without a BOM or under a flexible one the BOM only starts the lines (M11, M12): a line nothing
    // was recorded against may take another product. A BOM that warns or blocks keeps them (Q18).
    {
      key: 'productId',
      label: _('manufacturing_backend.field.component'),
      type: 'combobox',
      editable: true,
      required: true,
      lockedBy: 'productLocked',
      options: rows.map((row) => ({ value: row.productId, label: row.product })),
      resets: ['unit'],
      ...(searchProducts
        ? { search: { listFunction: 'product.listVariants', labelField: 'displayName' } }
        : {}),
      width: 240,
      grow: 1,
    },
    { key: 'need', label: _('manufacturing_backend.consume.need'), type: 'number' },
    // Typed pieces become the total on the server; a component not counted in pieces keeps it locked.
    ...(counted || rows.some((row) => row.pieces)
      ? [
          {
            key: 'pieces',
            label: _('manufacturing_backend.consume.pieces'),
            type: 'number' as const,
            editable: true,
            min: 0,
            width: 96,
            lockedBy: 'piecesLocked',
          },
        ]
      : []),
    // A total, and never below what is already recorded: returning the excess is its own action.
    {
      key: 'consumed',
      label: _('manufacturing_backend.consume.consumed'),
      type: 'number',
      editable: true,
      minField: 'recorded',
    },
    { key: 'returned', label: _('manufacturing_backend.consume.returned'), type: 'number' },
    { key: 'unit', label: _('manufacturing_backend.field.uom'), type: 'text' },
    // A line used below zero says so (M11).
    { key: 'note', label: _('manufacturing_backend.consume.note'), type: 'text', width: 120 },
  ],
  rows: rows.map((row) => ({
    id: row.productId,
    productId: row.productId,
    need: Number(row.need),
    consumed: shownUse(row, lines.prefill === true),
    recorded: Number(row.consumed),
    returned: Number(row.returned ?? 0),
    unit: row.unit,
    used: row.used === true,
    // Under a BOM that warns or blocks, a line it gave keeps its product (Q18).
    productLocked: row.used === true || (lines.fixed === true && row.extra !== true),
    note: Number(row.short ?? 0) > 1e-9 ? _('manufacturing_backend.consume.shortNote') : '',
    ...(row.pieces
      ? {
          pieces: row.pieces.value == null ? null : Number(row.pieces.value),
          piecesLocked: !row.pieces.enabled,
        }
      : {}),
  })),
  name: 'components',
  form: CONSUME_FORM,
  visibleRows: 8,
  // A line added here needs nothing, under any policy (Q22); one already recorded against is kept,
  // though its use still grows.
  newRow: {
    productId: '',
    need: 0,
    consumed: 0,
    recorded: 0,
    returned: 0,
    unit: '',
    used: false,
    productLocked: false,
    note: '',
    ...(counted || rows.some((row) => row.pieces) ? { pieces: null, piecesLocked: false } : {}),
  },
  removable: true,
  keptField: 'used',
})

const PLAN_FORM = 'manufacturing-order-plan'

/** A draft's materials (M11): what each is needed, loss included, in its unit. */
const planGrid = (_: Translator, plan: ManufacturingDraftPlan): FaifoGridIslandConfig => ({
  label: _('manufacturing_backend.plan.title'),
  ...ketGridLocale(_.locale === 'en' ? 'en' : 'vi'),
  columns: [
    {
      key: 'productId',
      label: _('manufacturing_backend.field.component'),
      type: 'combobox',
      editable: true,
      required: true,
      options: plan.rows.map((row) => ({ value: row.productId, label: row.product })),
      resets: ['unit'],
      ...(plan.searchProducts
        ? { search: { listFunction: 'product.listVariants', labelField: 'displayName' } }
        : {}),
      width: 240,
      grow: 1,
    },
    {
      key: 'quantity',
      label: _('manufacturing_backend.consume.need'),
      type: 'number',
      editable: true,
      required: true,
      min: 0,
    },
    { key: 'unit', label: _('manufacturing_backend.field.uom'), type: 'text' },
  ],
  rows: plan.rows.map((row) => ({
    id: row.id,
    productId: row.productId,
    quantity: Number(row.quantity),
    unit: row.unit,
  })),
  name: 'plan',
  form: PLAN_FORM,
  visibleRows: 8,
  newRow: { productId: '', quantity: null, unit: '' },
  removable: true,
  ...(plan.carry ? { carry: plan.carry as FaifoGridIslandConfig['carry'] } : {}),
})

const stateBadge = (_: Translator, value: unknown, work = false) => {
  const state = String(value ?? '')
  const key = work && _.resolves(`manufacturing_backend.workState.${state}`) ? 'workState' : 'state'
  return badge(
    _.resolves(`manufacturing_backend.${key}.${state}`) ? _(`manufacturing_backend.${key}.${state}`) : state,
    state === 'done'
      ? 'positive'
      : state === 'cancelled'
        ? 'danger'
        : state === 'in_progress'
          ? 'warning'
          : 'neutral',
    state,
  )
}

/**
 * Header actions. Once some output is recorded the order closes from its output section instead,
 * which asks what happens to the rest; booking everything at once is only for an untouched order.
 */
const orderActions = (_: Translator, state: unknown, produced: number) =>
  produced > 0 && state !== 'draft'
    ? []
    : state === 'draft'
      ? [{ value: 'confirm', label: _('manufacturing_backend.action.confirm'), variant: 'primary' as const }]
      : state === 'confirmed'
        ? [
            { value: 'start', label: _('manufacturing_backend.action.start'), variant: 'primary' as const },
            {
              value: 'complete',
              label: _('manufacturing_backend.action.complete'),
              variant: 'secondary' as const,
            },
          ]
        : state === 'in_progress'
          ? [
              {
                value: 'complete',
                label: _('manufacturing_backend.action.complete'),
                variant: 'primary' as const,
              },
            ]
          : []

const workActions = (_: Translator, state: unknown) =>
  state === 'ready' || state === 'paused'
    ? [
        {
          value: 'start-work',
          label: _('manufacturing_backend.action.start'),
          variant: 'primary' as const,
        },
      ]
    : state === 'in_progress'
      ? [
          {
            value: 'pause-work',
            label: _('manufacturing_backend.action.pause'),
            variant: 'secondary' as const,
          },
          {
            value: 'finish-work',
            label: _('manufacturing_backend.action.finish'),
            variant: 'primary' as const,
          },
        ]
      : []

/** FormPage shell with specialized execution tables for work orders and stock moves. */
export const orderScreen = (
  _: Translator,
  frame: Frame,
  row: ManufacturingOrderExecutionRow,
  errors: string[] = [],
  action = `/admin/manufacturing/orders/${encodeURIComponent(String(row.id))}`,
  /** What the queue says this open order is short of, each line already worded. */
  shortages: string[] = [],
  /** The order's components and their recorded use, when the reader may record it. */
  consumption: ManufacturingConsumptionRow[] = [],
  /** Whether the reader may book finished goods and close the order, and the order's unit. */
  output: { record: boolean; close: boolean; unit: string } = { record: false, close: false, unit: '' },
  /** The order's cost per unit, only for a reader holding the cost grant. */
  cost: {
    provisional: string
    issued: string
    actual: string | null
    currency: string
    /** What closing settled, once it has. */
    labour?: string | null
    varianceHeld?: string | null
    varianceSold?: string | null
  } | null = null,
  floor: ManufacturingFloorOptions | null = null,
  quality: ManufacturingQuality | null = null,
  source: ManufacturingOrderSource | null = null,
): TemplateResult => {
  // A line the order added needs nothing: using it is not using more than the BOM.
  const overused = consumption.filter(
    (entry) => !entry.extra && Number(entry.consumed) > Number(entry.need) + 1e-9,
  )
  // Used below zero: the source lacked it and its stock went negative (M11).
  const short = consumption.filter((entry) => Number(entry.short ?? 0) > 1e-9)
  const recording =
    ['confirmed', 'in_progress'].includes(String(row.state)) &&
    (consumption.length > 0 || floor?.recordUse === true)
  // Cancelling asks why, and stops once output is booked: then the order closes instead.
  const cancellable =
    ['draft', 'confirmed', 'in_progress'].includes(String(row.state)) &&
    !(Number(row.quantityProduced ?? 0) > 0) &&
    floor?.may?.cancel !== false
  const workOrders = (row.workOrders as ManufacturingOrderExecutionRow[] | undefined) ?? []
  const moves = (row.moves as ManufacturingOrderExecutionRow[] | undefined) ?? []
  const produced = Number(row.quantityProduced ?? 0)
  const planned = Number(row.productQty)
  const open = ['confirmed', 'in_progress'].includes(String(row.state))
  const actions = orderActions(_, row.state, produced).filter(
    (entry) => floor?.may?.[entry.value as 'confirm' | 'start' | 'complete'] !== false,
  )
  // A draft is saved and confirmed with its materials (M11): both buttons post the plan's form.
  const plan = row.state === 'draft' ? (floor?.plan ?? null) : null
  const planButtons = plan
    ? [
        ...(plan.save
          ? [
              button({
                label: _('manufacturing_backend.action.saveChanges'),
                type: 'submit',
                form: PLAN_FORM,
                name: 'action',
                value: 'plan',
                variant: 'secondary',
              }),
            ]
          : []),
        ...actions.map((entry) =>
          button({
            label: entry.label,
            type: 'submit',
            form: PLAN_FORM,
            name: 'action',
            value: entry.value,
            variant: entry.variant,
          }),
        ),
      ]
    : []
  const workAction = (work: ManufacturingOrderExecutionRow) => {
    const target = new URL(action, 'http://ket.local')
    target.searchParams.set('workOrderId', String(work.id))
    target.searchParams.set('workOrderVersion', String(work.version))
    return `${target.pathname}${target.search}`
  }
  const page = (
    <FormPage
      variant="operational"
      frame={frame}
      scope="manufacturing-order-execution-form-page"
      title={String(row.name)}
      status={stateBadge(_, row.state)}
      meta={badge(`${_('manufacturing_backend.field.quantity')}: ${String(row.productQty)}`, 'neutral')}
      actions={
        floor?.back || actions.length || planButtons.length ? (
          <Inline
            gap="compact"
            wrap
            items={[
              floor?.back ? (
                <LinkButton
                  label={_('manufacturing_backend.action.back')}
                  href={floor.back}
                  variant="secondary"
                />
              ) : null,
              planButtons.length ? (
                <Inline gap="compact" wrap items={planButtons} />
              ) : actions.length ? (
                <FormCluster
                  label={_('manufacturing_backend.orders.detail')}
                  forms={[<RecordActions action={action} actions={actions} />]}
                />
              ) : null,
            ].filter((item) => item !== null)}
          />
        ) : undefined
      }
      body={stack([
        <ProductionOrderHelp lang={_.locale === 'en' ? 'en' : 'vi'} />,
        errors.length ? (
          <Notice
            tone="danger"
            title={_('manufacturing_backend.error.invalid')}
            message={errors.join(' · ')}
          />
        ) : null,
        shortages.length ? (
          <Notice
            tone="warning"
            title={_('manufacturing_backend.orders.shortTitle')}
            message={shortages.join(' · ')}
          />
        ) : null,
        short.length ? (
          <Notice
            tone="warning"
            title={_('manufacturing_backend.consume.shortUsed')}
            message={short
              .map((entry) =>
                _('manufacturing_backend.consume.shortItem', {
                  product: entry.product,
                  short: String(entry.short),
                  unit: entry.unit,
                }),
              )
              .join(' · ')}
          />
        ) : null,
        floor?.what ? (
          <Section
            title={_('manufacturing_backend.orders.what')}
            body={
              <DescriptionList
                label={_('manufacturing_backend.orders.what')}
                columns={3}
                items={[
                  {
                    id: 'product',
                    label: _('manufacturing_backend.field.product'),
                    value: floor.what.product,
                  },
                  {
                    id: 'quantity',
                    label: _('manufacturing_backend.field.quantity'),
                    value: `${String(row.productQty)} ${floor.what.unit}`,
                  },
                  {
                    id: 'produced',
                    label: _('manufacturing_backend.orders.produced'),
                    value: `${String(produced)} ${floor.what.unit}`,
                  },
                  {
                    id: 'scheduled',
                    label: _('manufacturing_backend.field.scheduledStart'),
                    value: floor.what.scheduled
                      ? formatDateTime(_.locale, Date.parse(floor.what.scheduled), { dateStyle: 'short' })
                      : '—',
                  },
                ]}
              />
            }
          />
        ) : null,
        plan ? (
          <Section
            title={_('manufacturing_backend.plan.title')}
            description={_(
              plan.saved
                ? 'manufacturing_backend.plan.savedHelp'
                : plan.bom
                  ? 'manufacturing_backend.plan.bomHelp'
                  : 'manufacturing_backend.plan.freeHelp',
            )}
            body={stack([
              html`${trustedMarkup(
                renderIsland(
                  'backend.ket-grid',
                  (props) => backendIslands['backend.ket-grid'].view!(props as never),
                  { id: 'manufacturing-order-plan-grid', config: planGrid(_, plan) },
                ),
              )}`,
              <RecordForm
                id={PLAN_FORM}
                action={action}
                // Submitted without a button, the form saves: confirming is always a button's choice.
                hidden={{ planForm: '1' }}
                fields={
                  plan.updateBom
                    ? [
                        {
                          name: 'updateBom',
                          label: _('manufacturing_backend.plan.updateBom'),
                          help: _('manufacturing_backend.plan.updateBomHelp'),
                          type: 'checkbox',
                        },
                      ]
                    : []
                }
                submit={_('manufacturing_backend.action.saveChanges')}
                submitVariant="secondary"
                submitPlacement="external"
              />,
            ])}
          />
        ) : null,
        overused.length ? (
          <Notice
            tone="warning"
            title={_('manufacturing_backend.consume.overused')}
            message={overused
              .map((entry) => `${entry.product}: ${entry.consumed} / ${entry.need} ${entry.unit}`)
              .join(' · ')}
          />
        ) : null,
        recording ? (
          <Section
            title={_('manufacturing_backend.consume.title')}
            description={_(
              floor?.fixedLines
                ? 'manufacturing_backend.consume.fixedHelp'
                : floor?.prefill
                  ? 'manufacturing_backend.consume.prefillHelp'
                  : 'manufacturing_backend.consume.freeHelp',
            )}
            body={stack([
              html`${trustedMarkup(
                renderIsland(
                  'backend.ket-grid',
                  (props) => backendIslands['backend.ket-grid'].view!(props as never),
                  {
                    id: 'manufacturing-order-components',
                    config: consumptionGrid(
                      _,
                      consumption,
                      floor?.searchProducts === true,
                      floor?.countPieces === true,
                      { fixed: floor?.fixedLines === true, prefill: floor?.prefill === true },
                    ),
                  },
                ),
              )}`,
              <RecordForm
                id={CONSUME_FORM}
                action={action}
                hidden={{ action: 'consume' }}
                fields={[
                  // Sales names who on the floor reported the figures; the floor counted them itself
                  // unless it says otherwise (M11).
                  {
                    name: 'reportedBy',
                    label: _('manufacturing_backend.consume.reportedBy'),
                    type: 'select',
                    required: floor?.forSale === true,
                    value: '',
                    options: [
                      {
                        value: '',
                        label: floor?.forSale
                          ? _('manufacturing_backend.consume.chooseReporter')
                          : _('manufacturing_backend.consume.selfCounted'),
                      },
                      ...(floor?.reporters ?? []).map((person) => ({ value: person.id, label: person.name })),
                    ],
                  },
                  ...(floor?.warning
                    ? [
                        {
                          name: 'confirmOveruse',
                          label: _('manufacturing_backend.consume.confirmOveruse'),
                          type: 'checkbox' as const,
                        },
                      ]
                    : []),
                ]}
                submit={_('manufacturing_backend.consume.record')}
                submitVariant="primary"
              />,
            ])}
          />
        ) : null,
        floor?.reports?.length ? (
          // The design system's section, which takes the anchor a sale's "View report log" opens at.
          <AnchoredSection
            id="manufacturing-order-reports"
            title={_('manufacturing_backend.reports.title')}
            body={dataTable(_, {
              rows: floor.reports,
              id: (report) => report.id,
              columns: [
                {
                  key: 'recordedAt',
                  label: _('manufacturing_backend.reports.recordedAt'),
                  cell: (report) =>
                    formatDateTime(_.locale, Date.parse(report.recordedAt), {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    }),
                  priority: 'primary',
                },
                {
                  key: 'recordedBy',
                  label: _('manufacturing_backend.reports.recordedBy'),
                  cell: (report) => report.recordedBy,
                },
                {
                  key: 'reportedBy',
                  label: _('manufacturing_backend.reports.reportedBy'),
                  cell: (report) =>
                    !report.forSale && report.reportedBy === report.recordedBy
                      ? _('manufacturing_backend.consume.selfCounted')
                      : report.reportedBy,
                },
                {
                  key: 'pickingId',
                  label: _('manufacturing_backend.reports.picking'),
                  // A save that only changed lines issued nothing: the cell stays empty.
                  cell: (report) => report.pickingId ?? '',
                },
                {
                  key: 'lines',
                  label: _('manufacturing_backend.reports.lines'),
                  cell: (report) =>
                    [
                      ...(report.removed ?? []).map((product) =>
                        _('manufacturing_backend.reports.removed', { product }),
                      ),
                      ...(report.added ?? []).map((product) =>
                        _('manufacturing_backend.reports.added', { product }),
                      ),
                      ...report.lines.map((line) =>
                        line.pieces == null
                          ? `${line.product}: ${line.quantity} ${line.unit}`
                          : _('manufacturing_backend.reports.linePieces', {
                              product: line.product,
                              quantity: line.quantity,
                              unit: line.unit,
                              pieces: line.pieces,
                            }),
                      ),
                    ].join(' · '),
                },
              ],
            })}
          />
        ) : null,
        open && (output.record || (output.close && produced > 0)) ? (
          <Section
            title={_('manufacturing_backend.output.title')}
            body={stack([
              <Notice
                tone={produced > 0 ? 'positive' : 'info'}
                title={_('manufacturing_backend.output.made', {
                  produced: String(produced),
                  planned: String(planned),
                  unit: output.unit,
                })}
                message={_('manufacturing_backend.output.hint')}
              />,
              output.record ? (
                <RecordForm
                  id="manufacturing-order-output"
                  action={action}
                  hidden={{ action: 'output' }}
                  fields={[
                    {
                      name: 'quantity',
                      label: _('manufacturing_backend.output.quantity', { unit: output.unit }),
                      type: 'decimal',
                      required: true,
                      span: 'half',
                    },
                    {
                      name: 'lotName',
                      label: _('manufacturing_backend.output.lot'),
                      help: _('manufacturing_backend.output.lotHelp'),
                      span: 'half',
                    },
                    ...(floor?.weigh
                      ? [
                          {
                            name: 'weight',
                            label: _('manufacturing_backend.output.weight'),
                            type: 'decimal' as const,
                            required: true,
                            help: _('manufacturing_backend.output.weightHelp', floor.weigh),
                            span: 'half' as const,
                          },
                        ]
                      : []),
                  ]}
                  submit={_('manufacturing_backend.output.record')}
                  submitVariant="primary"
                />
              ) : null,
              output.close && produced > 0 ? (
                <RecordForm
                  id="manufacturing-order-close"
                  action={action}
                  hidden={{ action: 'close', ...(produced >= planned ? { rest: 'close' } : {}) }}
                  fields={
                    produced >= planned
                      ? []
                      : [
                          {
                            name: 'rest',
                            label: _('manufacturing_backend.output.rest', {
                              rest: String(Math.round((planned - produced) * 1e6) / 1e6),
                              unit: output.unit,
                            }),
                            type: 'radio',
                            required: true,
                            value: 'backorder',
                            options: [
                              { value: 'backorder', label: _('manufacturing_backend.output.backorder') },
                              { value: 'close', label: _('manufacturing_backend.output.closeShort') },
                            ],
                          },
                        ]
                  }
                  submit={_('manufacturing_backend.output.close')}
                  submitVariant="secondary"
                />
              ) : null,
            ])}
          />
        ) : null,
        source && source.kind !== 'manual' ? sourceSection(_, source) : null,
        quality?.checks.length ? qualitySection(_, quality, action) : null,
        cost ? (
          <Section
            title={_('manufacturing_backend.cost.title')}
            body={
              <DescriptionList
                label={_('manufacturing_backend.cost.title')}
                columns="auto"
                items={[
                  {
                    id: 'provisional',
                    label: _('manufacturing_backend.cost.provisional', { unit: output.unit }),
                    value: formatMoney(_, cost.provisional, cost.currency),
                  },
                  {
                    id: 'issued',
                    label: _('manufacturing_backend.cost.issued'),
                    value: formatMoney(_, cost.issued, cost.currency),
                  },
                  ...(
                    [
                      ['labour', cost.labour],
                      ['varianceHeld', cost.varianceHeld],
                      ['varianceSold', cost.varianceSold],
                    ] as const
                  )
                    .filter(([, value]) => value != null)
                    .map(([key, value]) => ({
                      id: key,
                      label: _(`manufacturing_backend.cost.${key}`),
                      value: formatMoney(_, value, cost.currency),
                    })),
                  ...(cost.actual == null
                    ? []
                    : [
                        {
                          id: 'actual',
                          label: _('manufacturing_backend.cost.actual', { unit: output.unit }),
                          value: formatMoney(_, cost.actual, cost.currency),
                        },
                      ]),
                ]}
              />
            }
          />
        ) : null,
        open && floor?.manage ? (
          <Section
            title={_('manufacturing_backend.floor.title')}
            body={stack([
              consumption.some((entry) => Number(entry.consumed) > 0) ? (
                <RecordForm
                  id="manufacturing-order-return"
                  action={action}
                  hidden={{ action: 'return' }}
                  fields={[
                    {
                      name: 'productId',
                      label: _('manufacturing_backend.field.component'),
                      type: 'select',
                      required: true,
                      options: consumption
                        .filter((entry) => Number(entry.consumed) > 0)
                        .map((entry) => ({
                          value: entry.productId,
                          label: `${entry.product} · ${_('manufacturing_backend.floor.inUse', {
                            consumed: entry.consumed,
                            unit: entry.unit,
                          })}`,
                        })),
                      span: 'half',
                    },
                    {
                      name: 'quantity',
                      label: _('manufacturing_backend.floor.returnQuantity'),
                      type: 'decimal',
                      required: true,
                      span: 'half',
                    },
                  ]}
                  submit={_('manufacturing_backend.floor.return')}
                  submitVariant="secondary"
                />
              ) : null,
              <RecordForm
                id="manufacturing-order-scrap"
                action={action}
                hidden={{ action: 'scrap' }}
                fields={[
                  {
                    name: 'productId',
                    label: _('manufacturing_backend.floor.scrapProduct'),
                    type: 'select',
                    required: true,
                    options: [
                      { value: floor.product.id, label: floor.product.name },
                      ...consumption.map((entry) => ({ value: entry.productId, label: entry.product })),
                    ],
                    span: 'half',
                  },
                  {
                    name: 'quantity',
                    label: _('manufacturing_backend.floor.scrapQuantity'),
                    type: 'decimal',
                    required: true,
                    span: 'half',
                  },
                  {
                    name: 'reason',
                    label: _('manufacturing_backend.floor.reason'),
                    type: 'textarea',
                    required: true,
                  },
                ]}
                submit={_('manufacturing_backend.floor.scrap')}
                submitVariant="secondary"
              />,
            ])}
          />
        ) : null,
        row.state === 'done' && row.closedShort ? (
          <Notice
            tone="warning"
            title={_('manufacturing_backend.output.closedShort')}
            message={_('manufacturing_backend.output.made', {
              produced: String(produced),
              planned: String(planned),
              unit: output.unit,
            })}
          />
        ) : null,
        row.state === 'cancelled' && row.cancelReason ? (
          <Notice
            tone="info"
            title={_('manufacturing_backend.field.cancelReason')}
            message={String(row.cancelReason)}
          />
        ) : null,
        workOrders.length ? (
          <Section
            title={_('manufacturing_backend.field.operation')}
            body={dataTable(_, {
              rows: workOrders,
              id: (work) => String(work.id),
              // A reader who may not open an operation, as sales recording for the floor, sees no link.
              rowHref:
                floor?.workLinks === false
                  ? undefined
                  : (work) => {
                      const target = new URL(action, 'http://ket.local')
                      target.pathname = `/admin/manufacturing/work/${encodeURIComponent(String(work.id))}`
                      target.search = target.searchParams.get('lang')
                        ? `?lang=${target.searchParams.get('lang')}`
                        : ''
                      return `${target.pathname}${target.search}`
                    },
              columns: [
                {
                  key: 'name',
                  label: _('manufacturing_backend.field.name'),
                  cell: (work) => String(work.name),
                  priority: 'primary',
                },
                {
                  key: 'state',
                  label: _('manufacturing_backend.field.state'),
                  cell: (work) => stateBadge(_, work.state, true),
                },
                {
                  key: 'actions',
                  label: _('manufacturing_backend.field.actions'),
                  cell: (work) => {
                    const actions = floor?.may?.work === false ? [] : workActions(_, work.state)
                    return actions.length ? <RecordActions action={workAction(work)} actions={actions} /> : ''
                  },
                },
              ],
            })}
          />
        ) : null,
        moves.length ? (
          <Section
            title={_('manufacturing_backend.orders.moves')}
            body={dataTable(_, {
              rows: moves,
              id: (move) => String(move.id),
              columns: [
                {
                  key: 'kind',
                  label: _('manufacturing_backend.field.moveKind'),
                  cell: (move) =>
                    _.resolves(`manufacturing_backend.moveKind.${String(move.kind)}`)
                      ? _(`manufacturing_backend.moveKind.${String(move.kind)}`)
                      : String(move.kind),
                },
                {
                  key: 'quantity',
                  label: _('manufacturing_backend.field.quantity'),
                  cell: (move) =>
                    String((move.move as ManufacturingOrderExecutionRow | undefined)?.productUomQty ?? ''),
                },
              ],
            })}
          />
        ) : null,
        cancellable ? (
          <Section
            title={_('manufacturing_backend.orders.cancelTitle')}
            body={
              <RecordForm
                id="manufacturing-order-cancel"
                action={action}
                hidden={{ action: 'cancel' }}
                fields={[
                  {
                    name: 'reason',
                    label: _('manufacturing_backend.field.cancelReason'),
                    type: 'textarea',
                    required: true,
                  },
                ]}
                submit={_('manufacturing_backend.action.cancelOrder')}
                submitVariant="destructive"
              />
            }
          />
        ) : null,
      ])}
    />
  )

  return shell(_, String(row.name), page, { ...frame, topbar: false, titled: false })
}
