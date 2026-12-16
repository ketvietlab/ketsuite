import { signal } from '@faifoapp/ketjs-view'
import type { IslandController } from '@faifoapp/ketjs-view'
import {
  Button,
  ContentCard,
  EmptyState,
  Grid,
  Icon,
  IconButton,
  Inline,
  LinkButton,
  ListChrome,
  Menu,
  Notice,
  Skeleton,
  Stack,
  Text,
  TextField,
} from 'faifo-design'
import { callRecordFunction } from './record-runtime.tsx'
import { IslandRegion } from './island-markup.tsx'
import { addDecimals, compareDecimals, subtractDecimals } from '../../modules/account/money.ts'
import { formatMoney } from '../money-format.ts'
import { formatNumber } from '../number-format.ts'
import { iconMinus, iconPlus } from 'faifo-design/icons'

type Row = Record<string, unknown>
export type SaleCatalogueData = {
  ok: boolean
  order: Row
  rows: Row[]
  total: number
  page: number
  pageSize: number
  categories: Row[]
  attributes: Row[]
}
/** The filters the catalogue address carries: a typed search, one category, attribute values and the page. */
export type SaleCatalogueQuery = {
  search?: string
  categoryId?: string
  valueIds: string[]
  page: number
}
/**
 * What the server hands the islands: the order, the address's filters, the viewer's words and
 * permission. No row: the islands read `sale.getCatalogue` themselves.
 */
export type SaleCatalogueProps = {
  key: string
  id: string
  query: SaleCatalogueQuery
  canEdit: boolean
  labels: Record<string, string>
  lang: string
  /** The catalogue path, and the language, company and branch its links carry. */
  action: string
  scope: Record<string, string>
}

export const catalogueQueryOf = (url: URL): SaleCatalogueQuery => ({
  ...(url.searchParams.get('search') ? { search: url.searchParams.get('search')! } : {}),
  ...(url.searchParams.get('categoryId') ? { categoryId: url.searchParams.get('categoryId')! } : {}),
  valueIds: url.searchParams.getAll('valueIds').filter(Boolean),
  page: Math.max(1, Number(url.searchParams.get('page')) || 1),
})

/** The catalogue address for a set of filters, carrying the viewer's language, company and branch. */
export const catalogueHref = (
  props: Pick<SaleCatalogueProps, 'action' | 'scope'>,
  query: SaleCatalogueQuery,
): string => {
  const params = new URLSearchParams(props.scope)
  if (query.search) params.set('search', query.search)
  if (query.categoryId) params.set('categoryId', query.categoryId)
  for (const id of query.valueIds) params.append('valueIds', id)
  if (query.page > 1) params.set('page', String(query.page))
  const text = params.toString()
  return text ? `${props.action}?${text}` : props.action
}

type Phase = 'loading' | 'ready' | 'failed' | 'denied' | 'missing'
type Read = (
  query: SaleCatalogueQuery,
  signal: AbortSignal,
) => Promise<{ phase: Phase; data?: SaleCatalogueData }>

const readCatalogue =
  (id: string): Read =>
  async (query, signal) => {
    const result = await callRecordFunction<SaleCatalogueData | null>(
      'sale.getCatalogue',
      { id, ...query },
      { signal },
    )
    if (!result.ok) return { phase: result.status === 403 ? 'denied' : 'failed' }
    if (!result.value) return { phase: 'missing' }
    if (!result.value.ok) return { phase: 'failed' }
    return { phase: 'ready', data: result.value }
  }

/** One read model under the controls, the grid and the pager: they share its query and answer. */
export function createSaleCatalogueModel(props: SaleCatalogueProps, read: Read = readCatalogue(props.id)) {
  const query = signal<SaleCatalogueQuery>(props.query)
  const data = signal<SaleCatalogueData | null>(null)
  const phase = signal<Phase>('loading')
  const dimmed = signal(false)
  let active: AbortController | undefined
  let sequence = 0
  const load = async (): Promise<void> => {
    active?.abort()
    const mine = ++sequence
    active = new AbortController()
    const signalNow = active.signal
    dimmed.set(data() !== null)
    try {
      const answer = await read(query(), signalNow)
      if (signalNow.aborted || mine !== sequence) return
      if (answer.data) data.set(answer.data)
      else data.set(null)
      phase.set(answer.phase)
    } catch {
      if (signalNow.aborted || mine !== sequence) return
      phase.set('failed')
    } finally {
      if (mine === sequence) dimmed.set(false)
    }
  }
  /** Moves to other filters: the address changes in place and the answer is read again. */
  const navigate = (next: SaleCatalogueQuery, mode: 'push' | 'none' = 'push'): void => {
    query.set(next)
    if (mode === 'push' && typeof history !== 'undefined')
      history.pushState(history.state, '', catalogueHref(props, next))
    void load()
  }
  /** Shows an answer read for `startedAt`; one that arrives after the filters moved on is dropped and the page read again. */
  const show = (startedAt: SaleCatalogueQuery, value: SaleCatalogueData): boolean => {
    if (query() !== startedAt) {
      void load()
      return false
    }
    data.set(value)
    return true
  }
  return {
    query,
    data,
    phase,
    dimmed,
    load,
    navigate,
    show,
    dispose: () => {
      sequence++
      active?.abort()
    },
  }
}
export type SaleCatalogueModel = ReturnType<typeof createSaleCatalogueModel>

const withValue = (query: SaleCatalogueQuery, attribute: Row, valueId: string | null): SaleCatalogueQuery => {
  const own = new Set((attribute.values as Row[]).map((row) => String(row.id)))
  return {
    ...query,
    valueIds: [...query.valueIds.filter((id) => !own.has(id)), ...(valueId ? [valueId] : [])],
    page: 1,
  }
}

const countOf = (lang: string, value: unknown): string => formatNumber(lang, Number(value ?? 0))

/** The product grid. Server writes stay serialized and failed drafts remain editable. */
export function createSaleCatalogueGrid(
  props: SaleCatalogueProps,
  model: SaleCatalogueModel,
): IslandController {
  const busy = signal(false),
    problem = signal(''),
    needsReload = signal(false)
  /** The answer on screen; the controls below run only once the model has one. */
  const data = Object.assign(() => model.data()!, {
    set: (value: SaleCatalogueData) => model.data.set(value),
  })
  const drafts = new Map<string, string>()
  const t = (key: string) => props.labels[key] ?? key
  let host: HTMLElement | undefined
  const showQuantity = (id: string, value: string) => {
    const input = host?.querySelector<HTMLInputElement>(`[id="${CSS.escape('quantity-' + id)}"]`)
    if (input) input.value = value
  }
  let stepForm: HTMLFormElement | null = null
  let lifetime: AbortSignal | undefined
  let active: AbortController | undefined
  const quantity = (row: Row) => drafts.get(String(row.id)) ?? String(row.quantity ?? '0')
  const editable = () =>
    props.canEdit &&
    !!model.data() &&
    !data().order.locked &&
    ['draft', 'sent', 'sale'].includes(String(data().order.state)) &&
    (!data().order.orderAuthority || data().order.orderAuthority === 'local')
  const save = async (id: string, value: string) => {
    if (!editable() || busy() || needsReload()) return
    const row = data().rows.find((row) => row.id === id)
    if (!row) return
    drafts.set(id, value)
    try {
      if (compareDecimals(value, '0') < 0) throw new Error('negative')
      if (compareDecimals(value, row.quantity ?? '0') === 0) return
    } catch {
      problem.set(t('invalidQuantity'))
      return
    }
    showQuantity(id, value)
    busy.set(true)
    problem.set('')
    active = new AbortController()
    // The filters this save started from: a read that comes back after the viewer moved on is not shown.
    const startedAt = model.query()
    const show = (value: SaleCatalogueData) => model.show(startedAt, value)
    try {
      const written = await callRecordFunction<{ revision: number }>(
        'sale.setCatalogueQuantity',
        {
          id: props.id,
          productId: id,
          quantity: value,
          expectedRevision: data().order.revision,
        },
        { signal: active.signal, idempotencyKey: crypto.randomUUID() },
      )
      if (lifetime?.aborted) return
      if (!written.ok) {
        problem.set(t('refused'))
        const fresh = await callRecordFunction<SaleCatalogueData>(
          'sale.getCatalogue',
          { id: props.id, ...startedAt },
          { signal: active.signal },
        )
        if (fresh.ok && fresh.value?.ok) show(fresh.value)
        return
      }
      const fresh = await callRecordFunction<SaleCatalogueData>(
        'sale.getCatalogue',
        { id: props.id, ...startedAt },
        { signal: active.signal },
      )
      if (!fresh.ok || !fresh.value?.ok) {
        problem.set(t('savedReload'))
        needsReload.set(true)
        return
      }
      drafts.delete(id)
      if (show(fresh.value))
        showQuantity(id, String(fresh.value.rows.find((row) => row.id === id)?.quantity ?? '0'))
    } catch {
      if (!lifetime?.aborted) {
        problem.set(t('connection'))
        needsReload.set(true)
      }
    } finally {
      if (!lifetime?.aborted) busy.set(false)
    }
  }
  const onInput = (event: Event) => {
    const input = event.target
    if (input instanceof HTMLInputElement && input.name === 'quantity') {
      const id = input.form?.dataset.sku
      if (id) drafts.set(id, input.value)
    }
  }
  const onSubmit = async (event: Event) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement) || !form.dataset.sku) return
    event.preventDefault()
    if (busy() || needsReload()) return
    const button = (event as SubmitEvent).submitter
    const operation = button instanceof HTMLButtonElement ? button.value : ''
    let value = String(new FormData(form).get('quantity') ?? '0')
    try {
      if (operation === 'add') value = '1'
      if (operation === 'plus') value = addDecimals(value, '1')
      if (operation === 'minus') value = compareDecimals(value, '1') < 0 ? '0' : subtractDecimals(value, '1')
    } catch {
      problem.set(t('invalidQuantity'))
      return
    }
    // Moving directly to another card must save the previous draft before its command.
    for (const [id, pending] of [...drafts]) {
      if (id === form.dataset.sku) continue
      await save(id, pending)
      if (problem() || needsReload() || lifetime?.aborted) return
    }
    await save(form.dataset.sku, value)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const input = event.target
    if (
      !['Enter', 'Tab'].includes(event.key) ||
      !(input instanceof HTMLInputElement) ||
      input.name !== 'quantity' ||
      !input.form?.dataset.sku
    )
      return
    if (event.key === 'Enter') event.preventDefault()
    void save(input.form.dataset.sku, input.value)
  }
  const onPointerDown = (event: Event) => {
    const target = event.target
    stepForm =
      target instanceof Element
        ? (target.closest<HTMLButtonElement>('button[name="step"]')?.form ?? null)
        : null
  }
  const onBlur = (event: FocusEvent) => {
    const input = event.target
    if (!(input instanceof HTMLInputElement) || input.name !== 'quantity' || !input.form?.dataset.sku) return
    const next = event.relatedTarget
    const stepping =
      stepForm !== null ||
      (next instanceof HTMLButtonElement && next.name === 'step' && !!next.form?.dataset.sku)
    stepForm = null
    if (stepping) return
    void save(input.form.dataset.sku, input.value)
  }
  const stateNotice = () => {
    const phase = model.phase()
    if (phase === 'ready') return null
    if (phase === 'loading')
      return (
        <Grid
          columns={3}
          minimum="wide"
          items={[0, 1, 2].map(() => <Skeleton label={t('loading')} lines={3} />)}
        />
      )
    return (
      <Notice
        tone={phase === 'failed' ? 'danger' : 'warning'}
        title={t(phase === 'denied' ? 'denied' : phase === 'missing' ? 'missing' : 'loadError')}
        message=""
        actions={
          phase === 'failed' ? (
            <Button id="sale-catalogue-retry" label={t('retry')} variant="secondary" />
          ) : undefined
        }
      />
    )
  }
  return {
    view: () => (
      <div aria-busy={busy() || model.phase() === 'loading' || model.dimmed() ? 'true' : null}>
        <Stack
          items={[
            stateNotice(),
            model.phase() === 'ready' && !editable() ? <Notice title={t('readonly')} message="" /> : null,
            problem() ? <Notice title={problem()} message="" tone="danger" /> : null,
            needsReload() ? (
              <LinkButton href={catalogueHref(props, model.query())} label={t('reload')} />
            ) : null,
            model.phase() !== 'ready' ? null : data().rows.length ? (
              <Grid
                columns={3}
                minimum="wide"
                items={data().rows.map((row) => (
                  <ContentCard
                    title={String(row.name)}
                    eyebrow={String(row.code || '')}
                    selected={compareDecimals(row.quantity ?? '0', '0') > 0}
                    meta={
                      <Text variant="bodyMd">
                        {row.price == null
                          ? t('unavailable')
                          : formatMoney({ locale: props.lang }, Number(row.price), row.currency)}{' '}
                        / {String(row.unit)}
                      </Text>
                    }
                    actions={
                      editable() && compareDecimals(row.quantity ?? '0', '0') === 0 ? (
                        <Button
                          type="submit"
                          form={'catalogue-quantity-' + String(row.id)}
                          name="step"
                          value="add"
                          label={t('add')}
                          disabled={busy() || needsReload()}
                        />
                      ) : null
                    }
                    body={
                      editable() ? (
                        <form id={'catalogue-quantity-' + String(row.id)} data-sku={String(row.id)}>
                          <Inline
                            align="between"
                            wrap={false}
                            items={[
                              <IconButton
                                type="submit"
                                name="step"
                                value="minus"
                                label={t('minus') + ' · ' + String(row.name)}
                                icon={<Icon icon={iconMinus} />}
                                disabled={busy() || needsReload()}
                              />,
                              <TextField
                                id={'quantity-' + String(row.id)}
                                name="quantity"
                                label={t('quantity') + ' · ' + String(row.name)}
                                labelHidden
                                value={quantity(row)}
                                inputMode="decimal"
                                disabled={busy() || needsReload()}
                              />,
                              <IconButton
                                type="submit"
                                name="step"
                                value="plus"
                                label={t('plus') + ' · ' + String(row.name)}
                                icon={<Icon icon={iconPlus} />}
                                disabled={busy() || needsReload()}
                              />,
                            ]}
                          />
                        </form>
                      ) : (
                        <Text variant="bodyMd">
                          {t('quantity')}: {formatNumber(props.lang, String(row.quantity ?? '0'), 6)}{' '}
                          {String(row.unit)}
                        </Text>
                      )
                    }
                  />
                ))}
              />
            ) : (
              <EmptyState title={t('empty')} message={t('emptyHelp')} />
            ),
          ]}
        />
      </div>
    ),
    mount: ({ root, lifetime: signal }) => {
      host = root as unknown as HTMLElement
      host.addEventListener('input', onInput, { signal })
      host.addEventListener('submit', onSubmit, { signal })
      host.addEventListener('focusout', onBlur, { signal })
      host.addEventListener('keydown', onKeyDown, { signal })
      host.addEventListener('pointerdown', onPointerDown, { signal, capture: true })
      host.addEventListener(
        'click',
        (event) => {
          if (event.target instanceof Element && event.target.closest('#sale-catalogue-retry')) {
            event.preventDefault()
            void model.load()
          }
        },
        { signal },
      )
      lifetime = signal
      signal.addEventListener('abort', () => {
        active?.abort()
        host = undefined
      })
    },
  }
}
/** The search, the category and attribute menus; each menu is a link to the address it would show. */
function createSaleCatalogueControls(props: SaleCatalogueProps, model: SaleCatalogueModel): IslandController {
  const t = (key: string) => props.labels[key] ?? key
  const menus = () => {
    const answer = model.data()
    if (!answer || model.phase() !== 'ready') return []
    const query = model.query()
    const pick = (next: SaleCatalogueQuery) => catalogueHref(props, next)
    const chosen = answer.categories.find((row) => String(row.id) === query.categoryId)
    return [
      Menu({
        id: 'sale-catalogue-category',
        label: `${t('category')}: ${chosen ? String(chosen.name) : t('all')}`,
        size: 'compact',
        selectionMode: 'single',
        count: query.categoryId ? 1 : 0,
        items: [
          {
            id: 'all',
            label: t('all'),
            href: pick({ ...query, categoryId: undefined, page: 1 }),
            checked: !chosen,
          },
          ...answer.categories.map((row) => ({
            id: String(row.id),
            label: `${String(row.name)} (${countOf(props.lang, row.count)})`,
            href: pick({ ...query, categoryId: String(row.id), page: 1 }),
            checked: String(row.id) === query.categoryId,
          })),
        ],
      }),
      ...answer.attributes.map((attribute) => {
        const values = attribute.values as Row[]
        const current = values.find((row) => query.valueIds.includes(String(row.id)))
        return Menu({
          id: `sale-catalogue-attribute-${String(attribute.id)}`,
          label: `${String(attribute.name)}: ${current ? String(current.name) : t('all')}`,
          size: 'compact',
          selectionMode: 'single',
          count: current ? 1 : 0,
          items: [
            { id: 'all', label: t('all'), href: pick(withValue(query, attribute, null)), checked: !current },
            ...values.map((row) => ({
              id: String(row.id),
              label: `${String(row.name)} (${countOf(props.lang, row.count)})`,
              href: pick(withValue(query, attribute, String(row.id))),
              checked: current?.id === row.id,
            })),
          ],
        })
      }),
    ]
  }
  return {
    view: () => (
      <IslandRegion marker="sale-catalogue-controls">
        {ListChrome({
          search: {
            id: 'catalogue-search',
            action: props.action,
            name: 'search',
            value: model.query().search ?? '',
            label: t('search'),
            placeholder: t('search'),
            submitLabel: t('filter'),
            hidden: props.scope,
          },
          filtersLabel: t('filter'),
          filterMenus: menus(),
        })}
      </IslandRegion>
    ),
    mount: ({ root, lifetime }) => {
      const host = root as unknown as HTMLElement
      host.addEventListener(
        'submit',
        (event) => {
          const form = event.target
          if (!(form instanceof HTMLFormElement) || !form.querySelector('#catalogue-search')) return
          event.preventDefault()
          const search = String(new FormData(form).get('search') ?? '').trim()
          model.navigate({ ...model.query(), ...(search ? { search } : { search: undefined }), page: 1 })
        },
        { signal: lifetime },
      )
    },
  }
}

/** The page links either side of this one, and how many products the filters leave. */
function createSaleCatalogueFooter(props: SaleCatalogueProps, model: SaleCatalogueModel): IslandController {
  const t = (key: string) => props.labels[key] ?? key
  return {
    view: () => {
      const answer = model.data()
      const query = model.query()
      return (
        <IslandRegion marker="sale-catalogue-footer">
          {answer && model.phase() === 'ready'
            ? ListChrome({
                pager: {
                  label: t('title'),
                  summary: `${formatNumber(props.lang, answer.total)} ${t('results')}`,
                  previousHref:
                    answer.page > 1 ? catalogueHref(props, { ...query, page: answer.page - 1 }) : null,
                  nextHref:
                    answer.page * answer.pageSize < answer.total
                      ? catalogueHref(props, { ...query, page: answer.page + 1 })
                      : null,
                  previousLabel: t('previous'),
                  nextLabel: t('next'),
                },
              })
            : null}
        </IslandRegion>
      )
    },
  }
}

/**
 * The catalogue screen's one island: the controls, the grid and the pager under one read model. It
 * reads once on mount and stops with the island, so nothing is kept outside it.
 */
export function createSaleCatalogueBundle(props: SaleCatalogueProps, read?: Read) {
  const model = createSaleCatalogueModel(props, read)
  const click = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
    if (!link || link.target || link.hasAttribute('download')) return
    const next = new URL(link.href),
      current = new URL(location.href)
    if (next.origin !== current.origin || next.pathname !== props.action) return
    event.preventDefault()
    model.navigate(catalogueQueryOf(next))
  }
  const controls = createSaleCatalogueControls(props, model)
  const footer = createSaleCatalogueFooter(props, model)
  const grid = createSaleCatalogueGrid(props, model)
  const link = (controller: IslandController): IslandController => ({
    ...controller,
    mount: (context) => {
      ;(context.root as unknown as HTMLElement).addEventListener('click', click, { signal: context.lifetime })
      controller.mount?.(context)
    },
  })
  const results: IslandController = {
    ...grid,
    mount: (context) => {
      window.addEventListener(
        'popstate',
        () => model.navigate(catalogueQueryOf(new URL(location.href)), 'none'),
        {
          signal: context.lifetime,
        },
      )
      window.addEventListener('online', () => model.phase() === 'failed' && void model.load(), {
        signal: context.lifetime,
      })
      grid.mount?.(context)
    },
  }
  const parts = [link(controls), results, link(footer)]
  const page: IslandController = {
    view: () => <>{parts.map((part) => part.view?.())}</>,
    mount: (context) => {
      for (const part of parts) part.mount?.(context)
      context.lifetime.addEventListener('abort', () => model.dispose(), { once: true })
      void model.load()
    },
  }
  return { model, controls: parts[0]!, results: parts[1]!, footer: parts[2]!, page }
}

export const saleCatalogue = (props: SaleCatalogueProps): IslandController =>
  createSaleCatalogueBundle(props).page
