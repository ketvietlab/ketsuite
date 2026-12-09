// biome-ignore-all lint/plugin/no-markup-in-html: pending kit work — the public catalogue and sales demo; its chrome is not a product screen
// biome-ignore-all lint/plugin/no-raw-jsx-tag: pending kit work — the public catalogue and sales demo; its chrome is not a product screen
// The smallest useful KetJS app: one route, no model, no persistent state, no domain.
// It consumes the public package exactly as another application would and renders
// every component specimen from the package-owned catalogue.

import { compose, createKetServer, cspNonce, document, json, page, sqliteAdapter } from '@ketvietlab/ketjs'
import { html } from '@ketvietlab/ketjs-view'
import {
  ActionGroup,
  BulkActions,
  Button,
  DataTable,
  LinkButton,
  ListChrome,
  ListPage,
  Page,
  Stack,
  Surface,
  WorkspacePage,
} from 'faifo-design'
import {
  CatalogueHead,
  CataloguePage,
  DatePickerExamples,
  InventoryPage,
  LayeringPreview,
  PageSurfacePreview,
  inventoryDecisions,
  inventoryKinds,
  inventoryScopes,
  layeringPresentations,
  surfaceKinds,
  surfaceStates,
} from 'faifo-design/catalogue'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { demoBackendModule } from './demo-backend.ts'
import { createDemo2Routes, createDemoRoutes } from './demo.tsx'
import { HelpThemePreview } from './help-theme-preview.tsx'

const HERE = dirname(fileURLToPath(import.meta.url))
// The published faifo-design package: its bundled stylesheet and its runtime modules.
const designSystemSrc = (dir: string): string => {
  const candidate = join(dir, 'node_modules/faifo-design/dist')
  if (existsSync(join(candidate, 'styles.css'))) return candidate
  const parent = join(dir, '..')
  if (parent === dir) throw new Error('design-system styles were not found')
  return designSystemSrc(parent)
}
const ASSETS = designSystemSrc(HERE)
// The one module this app composes: it backs /demo2's relation-select field with
// real listCustomers/createCustomer calls instead of a client-only illusion of a
// backend — see demo-backend.ts.
const manifest = compose([demoBackendModule], { headless: true, companies: true })
const adapter = sqliteAdapter()
await adapter.open()

const oneOf = <Value extends string>(
  value: string | null,
  allowed: readonly Value[],
  fallback: Value,
): Value => (value && allowed.includes(value as Value) ? (value as Value) : fallback)

const app = await createKetServer({
  manifest,
  adapter,
  // The catalogue bundle owns this island factory; allow it in navigation fragments.
  islandNames: ['design-system.relation-select', 'design-system.picture-grid-demo'],
  // Every script of the catalogue and the demos is a file this server ships, linked from a page head
  // without a nonce. The default policy trusts nonces alone, which blocked them all; trust the origin too.
  securityHeaders: { contentSecurityPolicy: { 'script-src': "'self'" } },
  assets: [
    { prefix: '/design-system/vendor/', dir: join(HERE, 'vendor') },
    { prefix: '/design-system/', dir: ASSETS },
    { prefix: '/demo2/brand/', dir: join(ASSETS, '../../ketsuite/src/modules/backend/design/brand') },
  ],
  routes: {
    '/help-theme': (url, request) =>
      page({
        body: document({
          lang: 'en',
          title: 'Két Mermaid theme',
          head: html`<link rel="stylesheet" href="/design-system/styles.css"><script type="module" nonce=${cspNonce(request) ?? ''}>import {configureMermaidLoader,attachDesignSystemInteractions} from '/design-system/runtime/index.js';configureMermaidLoader(async () => (await import('/design-system/vendor/mermaid.mjs')).default);attachDesignSystemInteractions(document);</script>`,
          body: (
            <div
              data-faifo-design
              data-theme={oneOf(url.searchParams.get('theme'), ['light', 'dark'] as const, 'light')}
              style="background: var(--faifo-page-bg); color: var(--faifo-text-main); min-height: 100dvh"
            >
              <WorkspacePage title="Mermaid theme" body={<HelpThemePreview />} />
            </div>
          ),
        }),
      }),
    ...createDemoRoutes(),
    ...createDemo2Routes(),
    '/_ket/health': () => json({ ok: true, app: 'design-system' }),
    '/specimens/bulk': (url) => {
      if (url.searchParams.has('intent'))
        return json({ ids: url.searchParams.getAll('ids'), intent: url.searchParams.get('intent') })
      return page({
        body: document({
          lang: 'en',
          title: 'Bulk selection',
          head: CatalogueHead(),
          body: (
            <div data-faifo-design data-theme="light">
              <ListPage
                title="Bulk selection"
                controls={
                  <BulkActions
                    form="bulk-form"
                    selectedCount={1}
                    actions={[{ id: 'approve', label: 'Approve', name: 'intent', value: 'approve' }]}
                  />
                }
                body={
                  <>
                    <form id="bulk-form" action="/specimens/bulk" method="get" />
                    <DataTable
                      rows={[{ id: 'A' }, { id: 'B' }]}
                      id={(row) => row.id}
                      selection={{ form: 'bulk-form', selectedIds: ['A'] }}
                      columns={[{ key: 'id', label: 'ID', cell: (row) => row.id }]}
                    />
                    <ListChrome />
                  </>
                }
              />
            </div>
          ),
        }),
      })
    },
    '/specimens/dates': (url) => json(Object.fromEntries(url.searchParams)),
    '/dates': (url) =>
      page({
        body: document({
          lang: 'vi',
          title: 'Date pickers · Faifo Design',
          head: CatalogueHead(),
          body: (
            <div
              data-faifo-design
              data-theme={oneOf(url.searchParams.get('theme'), ['light', 'dark', 'system'] as const, 'light')}
              data-density={oneOf(
                url.searchParams.get('density'),
                ['compact', 'default', 'comfortable'] as const,
                'default',
              )}
            >
              <Page
                title="Ngày & khoảng thời gian"
                actions={
                  <ActionGroup
                    actions={[
                      <LinkButton label="Sáng" href="/dates?theme=light" />,
                      <LinkButton label="Tối" href="/dates?theme=dark" />,
                      <LinkButton label="Catalogue" href="/components/form-controls#date-time" />,
                    ]}
                  />
                }
                body={
                  <Surface
                    title="DatePicker & DateRangePicker"
                    description="Mẫu minh họa lấy ngày 30/09/2026 làm hôm nay."
                    body={
                      <form id="date-picker-examples" action="/specimens/dates" method="get">
                        <Stack
                          gap="loose"
                          items={[
                            <DatePickerExamples showStates={url.searchParams.get('states') === '1'} />,
                            <ActionGroup
                              actions={[
                                <Button label="Kiểm tra giá trị" type="submit" variant="primary" />,
                                <Button label="Đặt lại" type="reset" />,
                              ]}
                            />,
                          ]}
                        />
                      </form>
                    }
                  />
                }
              />
            </div>
          ),
        }),
      }),
    '/surfaces': (url) => {
      const lang = oneOf(url.searchParams.get('lang'), ['en', 'vi'] as const, 'en')
      return page({
        body: document({
          lang,
          title: 'Page surface hierarchy',
          head: CatalogueHead(),
          body: (
            <PageSurfacePreview
              kind={oneOf(url.searchParams.get('kind'), surfaceKinds, 'record')}
              state={oneOf(url.searchParams.get('state'), surfaceStates, 'baseline')}
              theme={oneOf(url.searchParams.get('theme'), ['light', 'dark'] as const, 'light')}
              tab={oneOf(url.searchParams.get('tab'), ['details', 'activity'] as const, 'details')}
              aside={url.searchParams.get('aside') !== 'false'}
              controls={url.searchParams.get('controls') !== 'false'}
              lang={lang}
            />
          ),
        }),
      })
    },
    '/layering': (url) =>
      page({
        body: document({
          lang: 'en',
          title: 'Layering · Két Việt',
          head: CatalogueHead(),
          body: (
            <LayeringPreview
              presentation={oneOf(url.searchParams.get('presentation'), layeringPresentations, 'default')}
            />
          ),
        }),
      }),
    '/inventory': (url) =>
      page({
        body: document({
          lang: 'en',
          title: 'Design-system inventory · Két Việt',
          head: CatalogueHead(),
          body: (
            <InventoryPage
              scope={oneOf(url.searchParams.get('scope'), inventoryScopes, 'all')}
              kind={oneOf(url.searchParams.get('kind'), inventoryKinds, 'all')}
              decision={oneOf(url.searchParams.get('decision'), inventoryDecisions, 'all')}
              query={url.searchParams.get('q') ?? ''}
            />
          ),
        }),
      }),
    '/components': (url) => {
      const theme = oneOf(url.searchParams.get('theme'), ['light', 'dark', 'system'] as const, 'light')
      const density = oneOf(
        url.searchParams.get('density'),
        ['compact', 'default', 'comfortable'] as const,
        'default',
      )
      return page({
        body: document({
          lang: 'en',
          title: 'Components · Faifo Design',
          head: CatalogueHead(),
          body: <CataloguePage theme={theme} density={density} mode="components" path="/components" />,
        }),
      })
    },
    '/primitives': (url) =>
      page({
        body: document({
          lang: 'en',
          title: 'Primitive harness · Faifo Design',
          head: CatalogueHead(),
          body: (
            <CataloguePage
              mode="primitives"
              theme={oneOf(url.searchParams.get('theme'), ['light', 'dark', 'system'] as const, 'light')}
              density={oneOf(
                url.searchParams.get('density'),
                ['compact', 'default', 'comfortable'] as const,
                'default',
              )}
              primitiveTab={oneOf(url.searchParams.get('tab'), ['overview', 'activity'] as const, 'overview')}
            />
          ),
        }),
      }),
    '/components/{groupId}': (url, _request, params) => {
      const theme = oneOf(url.searchParams.get('theme'), ['light', 'dark', 'system'] as const, 'light')
      const density = oneOf(
        url.searchParams.get('density'),
        ['compact', 'default', 'comfortable'] as const,
        'default',
      )
      return page({
        body: document({
          lang: 'en',
          title: 'Component group · Faifo Design',
          head: CatalogueHead(),
          body: (
            <CataloguePage
              theme={theme}
              density={density}
              groupId={params.groupId}
              path={`/components/${params.groupId}`}
            />
          ),
        }),
      })
    },
    '/': (url) => {
      const theme = oneOf(url.searchParams.get('theme'), ['light', 'dark', 'system'] as const, 'light')
      const density = oneOf(
        url.searchParams.get('density'),
        ['compact', 'default', 'comfortable'] as const,
        'default',
      )
      return page({
        body: document({
          lang: 'en',
          title: 'Faifo Design',
          head: CatalogueHead(),
          body: <CataloguePage theme={theme} density={density} mode="overview" path="/" />,
        }),
      })
    },
  },
})

const port = await app.listen(Number(process.env.PORT ?? 4100))
console.log(`
  Faifo Design

    catalogue  http://127.0.0.1:${port}
    light      http://127.0.0.1:${port}/?theme=light
    dark       http://127.0.0.1:${port}/?theme=dark
    compact    http://127.0.0.1:${port}/?density=compact
    inventory  http://127.0.0.1:${port}/inventory
    primitives http://127.0.0.1:${port}/primitives
    dates      http://127.0.0.1:${port}/dates
    app demo   http://127.0.0.1:${port}/demo
    submenu    http://127.0.0.1:${port}/demo2

  Package source:
    ${ASSETS}
`)
