// The frame a screen sits in, and the shared arrangements inside it.

import { suiteApplications, suiteMainMenu } from './application-switcher.ts'
import { applicationIcon } from './brand.ts'
import type { AppSwitcherProps } from 'faifo-design'
import { each, html } from '@faifoapp/ketjs-view'
import type { JSXChild, TemplateResult } from '@faifoapp/ketjs-view'
import {
  NAVIGATION_HEADER,
  NAVIGATION_TYPE,
  NAVIGATION_VERSION,
  cspNonce,
  fragment,
  isNavigationRequest,
  page,
  withHeaders,
} from '@faifoapp/ketjs'
import type { MenuNode, Route, ServeContext, Translator } from '@faifoapp/ketjs'
import {
  AppShell,
  AppSwitcherHelp,
  AppTopbar,
  NavigationToggle,
  RecordPage as DesignSystemRecordPage,
  WorkspacePage as DesignSystemWorkspacePage,
} from 'faifo-design'
import {
  sidebarMain,
  sidebarNavigation,
  sidebarNavigationContent,
  sidebarNavigationSlot,
  sidebarFoot,
} from './nav.tsx'
import type { Indicator, SidebarNavigation, Viewer } from './nav.tsx'
import { listChrome } from './chrome.tsx'
import type { ListChrome } from './chrome.tsx'
import { viewerContext } from './navigation.tsx'
import { ListPage } from './list-page.tsx'
import { rememberShell } from './route-modal.ts'
import { collectionActions, collectionControls } from './collection.tsx'

export const HOOKS = [
  'topbar',
  'content',
  'group-title',
  'tokens',
  'token-list',
  'token',
  'token-name',
  'token-value',
] as const

export type Extras = {
  'screen.form-notice'?: JSXChild
  /** One screen-owned guide inside the replaced content slot and design-system scope. */
  'screen.help'?: JSXChild
  runtime?: JSXChild
  'topbar.end'?: JSXChild
  'sidebar.foot'?: JSXChild
  'nav.items'?: JSXChild
}

export type Frame = {
  counts?: Readonly<Record<string, number>>
  locale?: string
  /**
   * The rail app this screen belongs to (`sales` by default). Another app, such as `phone`, is
   * lit on the rail, names the sidebar, and fills it with its own menu root alone.
   */
  app?: string
  applications?: AppSwitcherProps
  /** Replaces this app's ordinary menu, or omits the sidebar and keeps a mobile app switcher. */
  sidebarNavigation?: SidebarNavigation | false
  globalSearchQuery?: string
  globalSearch?: { action: string; label: string }
  /** Server request URL for native collection controls; never browser state. */
  collectionUrl?: string
  viewer?: Viewer | null
  indicators?: Indicator[]
  /** How the shell offers the root sections; the deployment decides. */
  rootList?: 'auto' | 'always' | 'never'
  extras?: Extras
  menu?: MenuNode[]
  chrome?: ListChrome | null
  navigation?: boolean
  /** False when the body opens with its own heading, so the topbar does not repeat it. */
  titled?: boolean
  /** False when a self-titled workspace replaces the shared topbar. */
  topbar?: boolean
}

/**
 * Restore an explicit reader preference before the theme stylesheets can paint.
 *
 * Doing this in the hydrated island is too late for a full navigation: the new
 * document paints in the system theme, then changes colour when the client
 * module arrives. The script is fixed framework-owned text with no interpolated
 * input, and storage access is guarded for browsers that disable it. It carries the
 * response's CSP nonce: the default policy trusts nonces alone, so without it the
 * browser refused the script and the reader's theme was never restored early.
 */
const prepaintTheme = (req: Parameters<Route>[1]) =>
  html`<script nonce=${cspNonce(req) ?? ''}>(()=>{try{const theme=localStorage.getItem('ket.backend.theme');if(theme==='light'||theme==='dark')document.documentElement.dataset.theme=theme}catch{}})()</script>`

/**
 * The topbar shows the page's name only when nothing below it does.
 *
 * A framed screen already opens with `record-heading`, so putting the title in the
 * bar too printed it twice, one line apart, in a different size — the second one
 * adding nothing. A list's chrome owns the row instead.
 */
const topbarContent = (_: Translator, title: string, frame: Frame): TemplateResult => {
  const { extras = {} } = frame
  return (
    <>
      {frame.chrome ? (
        listChrome(_, title, frame.chrome, frame.titled !== false)
      ) : frame.titled === false ? (
        ''
      ) : (
        <h1 data-ui="title">{title}</h1>
      )}
      {extras['topbar.end'] ?? ''}
    </>
  )
}

const topbarRegion = (_: Translator, title: string, frame: Frame): JSXChild =>
  frame.topbar === false ? '' : <header data-ui="topbar">{topbarContent(_, title, frame)}</header>

const locationBar = (_: Translator, frame: Frame): TemplateResult => (
  <AppTopbar
    location={frame.viewer ? viewerContext(frame.viewer, 'topbar') : null}
    navigation={
      frame.sidebarNavigation === false ? undefined : (
        <NavigationToggle controls="backend-navigation-drawer" label={_('backend.nav.open')} />
      )
    }
    search={{
      action: frame.globalSearch?.action ?? '/admin/search',
      mode: frame.globalSearch ? 'link' : 'dialog',
      label: frame.globalSearch?.label ?? _('backend.globalSearch.label'),
      triggerLabel: frame.globalSearch?.label ?? _('backend.globalSearch.trigger'),
      closeLabel: _('backend.globalSearch.close'),
      placeholder: _('backend.globalSearch.placeholder'),
      submitLabel: _('backend.globalSearch.submit'),
      query: frame.globalSearchQuery,
      locale: _.locale,
    }}
    tools={sidebarFoot(
      _,
      {
        menu: frame.menu ?? [],
        viewer: frame.viewer,
        indicators: frame.indicators,
        footItems: frame.extras?.['sidebar.foot'],
      },
      'header',
    )}
  />
)

export const shell = (
  _: Translator,
  title: string,
  body: TemplateResult,
  frame: Frame = {},
): TemplateResult =>
  rememberShell(renderShell(_, title, body, frame), (modal) =>
    renderShell(
      _,
      title,
      <>
        {body}
        {modal}
      </>,
      frame,
    ),
  )

const renderShell = (_: Translator, title: string, body: TemplateResult, frame: Frame): TemplateResult => {
  const { viewer = null, extras = {}, menu = [], indicators = [], app = 'sales' } = frame
  const screenBody = (
    <>
      {extras['screen.form-notice'] ?? ''}
      {body}
      {extras['screen.help'] ?? ''}
    </>
  )
  const sidebarOptions = {
    menu: app === 'sales' ? suiteMainMenu(menu) : menu.filter((node) => node.id === app),
    app,
    viewer,
    indicators,
    counts: frame.counts,
    rootList: frame.rootList,
    navItems: extras['nav.items'],
    footItems: extras['sidebar.foot'],
  }
  // Each screen names its own guide, and the rail stays across fragment navigation: Help travels with
  // the content in its own slot, so the rail's ? names the guide of the screen now shown (#1817).
  const applications = {
    ...(frame.applications ?? suiteApplications(menu, _, app)),
    helpSlot: 'backend.app-help',
  }
  const hasSidebar = frame.sidebarNavigation !== false
  if (!hasSidebar) delete applications.navigation
  if (frame.navigation)
    return (
      <ket-fragments data-title={title}>
        <template data-ket-slot="backend.app-help">
          {applications.helpLabel ? AppSwitcherHelp({ label: applications.helpLabel }) : ''}
        </template>
        {hasSidebar && (
          <template data-ket-slot="backend.sidebar-main">
            {frame.sidebarNavigation
              ? sidebarNavigationSlot(frame.sidebarNavigation)
              : sidebarNavigationContent(_, sidebarOptions)}
          </template>
        )}
        <template data-ket-slot="backend.topbar">{topbarRegion(_, title, frame)}</template>
        <template data-ket-slot="backend.global-topbar">{locationBar(_, frame)}</template>
        <template data-ket-slot="backend.content">{screenBody}</template>
      </ket-fragments>
    )
  // The design-system application shell. The theme scope sits above it, as the
  // shell's own styles expect, in the grouped presentation the product mocks use:
  // one page gutter token (`--faifo-page-padding-x`) for context, header, toolbar and
  // body. The four slots keep the names fragment navigation reconciles; the island
  // runtime belongs to the document, so `backendPage` places it.
  return (
    <div
      data-faifo-design
      data-presentation="grouped"
      data-density="compact"
      data-ket-navigation-header={NAVIGATION_HEADER}
      data-ket-navigation-version={NAVIGATION_VERSION}
    >
      {AppShell({
        applications,
        mode: 'viewport',
        location: <div data-ket-slot="backend.global-topbar">{locationBar(_, frame)}</div>,
        sidebar: hasSidebar
          ? frame.sidebarNavigation
            ? sidebarNavigation(_, frame.sidebarNavigation)
            : sidebarMain(_, sidebarOptions)
          : false,
        mobileApplications: hasSidebar
          ? undefined
          : { openLabel: _('backend.nav.open'), closeLabel: _('backend.nav.close') },
        main: (
          <>
            <div data-ket-slot="backend.topbar">{topbarRegion(_, title, frame)}</div>
            <div data-ui="content" data-ket-slot="backend.content">
              {screenBody}
            </div>
          </>
        ),
      })}
    </div>
  )
}

/**
 * A page of its own outside the application shell, such as an operation's printed copy: the theme scope the
 * design system's styles expect, around the page's one main landmark. It has no navigation, so it prints as
 * itself.
 */
export const standalonePage = (body: JSXChild): TemplateResult => (
  <div data-faifo-design data-presentation="grouped" data-density="compact">
    <main>{body}</main>
  </div>
)

/**
 * The document's island runtime: every `backend:runtime` fill, such as the record
 * modals that open from a `?record=` link on any screen.
 *
 * Fragment navigation never replaces it, so whichever screen loads the document
 * decides whether it exists. It used to come from each screen's frame, and a module
 * that assembled its own frame left it out: after opening that screen first, every
 * record link elsewhere changed the URL and opened nothing until a reload. Placing it
 * with the document gives every full load exactly one runtime. It sits in its own
 * design-system scope beside the shell, because its dialogs open in the top layer.
 */
const documentRuntime = async (ctx: ServeContext, req: Parameters<Route>[1], url?: URL) => (
  <div data-faifo-design data-presentation="grouped" data-density="compact" data-ui="document-runtime">
    {
      await ctx.joint(
        url ?? new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`),
        req,
        'backend:runtime',
      )
    }
  </div>
)

export const backendPage = async (
  ctx: ServeContext,
  req: Parameters<Route>[1],
  options: { lang: string; title: string; body: TemplateResult; status?: number; url?: URL },
) => {
  if (isNavigationRequest(req))
    return withHeaders(fragment(options.body, { status: options.status, type: NAVIGATION_TYPE }), {
      vary: 'X-Ket-Navigation',
    })
  return withHeaders(
    page({
      body: ctx.document({
        lang: options.lang,
        title: options.title,
        head: html`${applicationIcon}${prepaintTheme(req)}${await ctx.styles(req)}`,
        body: html`${options.body}${await documentRuntime(ctx, req, options.url)}`,
      }),
      status: options.status,
    }),
    { vary: 'X-Ket-Navigation' },
  )
}

/**
 * Compatibility frame for operational screens that have not yet selected a more
 * specific page pattern. It keeps the operational workspace semantics used by
 * boards and reports, while the compact RecordWorkspace header avoids repeating
 * the module identity as a breadcrumb, kicker and large glyph. A richer
 * RecordWorkspace nested in the body keeps its own record header; the
 * compatibility heading is flattened for that case in record.css.
 */
export type OperationalScreenOptions = {
  translator: Translator
  title: string
  frame: Frame
  body: TemplateResult
  /** The section above the title. Defaults to the active root's name. */
  kicker?: string | null
  /** A semantic glyph. Defaults to the active root's. */
  icon?: string | null
  /**
   * A column beside the body, for what accompanies a screen rather than
   * continues it — an activity feed, a summary. `recordWorkspace` has had the
   * slot all along; this only passes it through, so a full-page screen can use
   * the same rail a record detail does instead of stacking the aside under the
   * content and calling it a sidebar.
   */
  aside?: JSXChild
  asideLabel?: string | null
  /** Primary list action beside its title. Defaults to frame.chrome.create. */
  headerActions?: JSXChild
  /** List tools join primary header actions; record/workspace actions sit beside their title. */
  actions?: JSXChild
  /** Design-system location strip. CRM and customer-care pass breadcrumbs only. */
  context?: JSXChild
  /** A record or workspace's identifying facts, in the page's facts strip. Lists have none. */
  meta?: JSXChild
  /** RecordScreen only: `wide` holds a page without a rail at the DS wide measure (68.75rem). */
  width?: 'default' | 'wide'
}

const operationalActions = (options: OperationalScreenOptions): JSXChild | undefined =>
  options.frame.extras?.['topbar.end'] !== undefined || options.actions !== undefined ? (
    <>
      {options.actions ?? ''}
      {options.frame.extras?.['topbar.end'] ?? ''}
    </>
  ) : undefined

const operationalShell = (options: OperationalScreenOptions, body: TemplateResult): TemplateResult =>
  shell(options.translator, options.title, body, { ...options.frame, titled: false, topbar: false })

export const listScreen = (options: OperationalScreenOptions): TemplateResult =>
  operationalShell(
    options,
    <ListPage
      variant="operational"
      frame={options.frame}
      context={options.context ?? null}
      eyebrow={options.kicker}
      title={options.title}
      headerActions={options.headerActions}
      actions={collectionActions(options.translator, options.frame, options.actions)}
      controls={collectionControls(options.translator, options.title, options.frame)}
      body={options.body}
    />,
  )

export const recordScreen = (options: OperationalScreenOptions): TemplateResult =>
  operationalShell(
    options,
    <DesignSystemRecordPage
      variant="operational"
      width={options.width}
      context={options.context ?? null}
      title={options.title}
      actions={operationalActions(options)}
      meta={options.meta}
      controller={
        options.frame.chrome
          ? listChrome(options.translator, options.title, options.frame.chrome, false)
          : undefined
      }
      body={options.body}
      aside={options.aside}
      asideLabel={options.asideLabel}
    />,
  )

export const workspaceScreen = (
  options: OperationalScreenOptions & {
    layout?: 'flow' | 'canvas'
    /**
     * A workspace may lead with domain navigation before the shared list
     * controls. Supplying the composed control region keeps both inside the
     * WorkspacePage toolbar instead of pushing tabs into the page body.
     */
    controls?: JSXChild
  },
): TemplateResult =>
  operationalShell(
    options,
    <DesignSystemWorkspacePage
      variant="operational"
      layout={options.layout ?? 'flow'}
      context={options.context ?? null}
      eyebrow={options.kicker}
      title={options.title}
      actions={operationalActions(options)}
      meta={options.meta}
      controls={
        options.controls ??
        (options.frame.chrome
          ? listChrome(options.translator, options.title, options.frame.chrome, false)
          : undefined)
      }
      body={options.body}
    />,
  )

/** @deprecated Select ListScreen, RecordScreen or WorkspaceScreen. */
export const framedPage = (options: OperationalScreenOptions): TemplateResult => {
  return workspaceScreen(options)
}

export const definitionList = (options: {
  title: string
  items: Array<{ key: string; term: string; value: string }>
}): TemplateResult => (
  <section data-ui="tokens">
    <h2 data-ui="group-title">{options.title}</h2>
    <dl data-ui="token-list">
      {each(
        options.items,
        (item) => item.key,
        (item) => (
          <div data-ui="token">
            <dt data-ui="token-name">{item.term}</dt>
            <dd data-ui="token-value">{item.value}</dd>
          </div>
        ),
      )}
    </dl>
  </section>
)
