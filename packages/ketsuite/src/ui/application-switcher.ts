import type { AppSwitcherProps } from 'faifo-design'
import type { MenuNode } from '@faifoapp/ketjs'
import {
  iconCalculator,
  iconGitBranch,
  iconGlobe,
  iconHotel,
  iconMegaphone,
  iconMessageCircle,
  iconPhone,
  iconShoppingBag,
} from 'faifo-design/icons'

const destination = (node?: MenuNode): string | undefined =>
  node?.path ?? node?.children.map(destination).find(Boolean)

// Only the native workspace is an app destination. Legacy admin pages remain
// in their existing menu until that deployment replaces its Flow composition.
const flowDestination = (node?: MenuNode): string | undefined => {
  const path = destination(node)
  return path?.startsWith('/flow/') ? path : undefined
}

const hasLink = (nodes: readonly MenuNode[]): boolean =>
  nodes.some((node) => !!node.path || hasLink(node.children))

/**
 * The suite apps a multi-tenant host has switched off for the tenant a request is for, comma
 * separated. Only the host sets it, and it replaces whatever the client sent on every request; a
 * deployment without such a host never reads anything but what it was sent, which can only take
 * links away from that viewer's own rail.
 */
export const DISABLED_APPS_HEADER = 'x-ket-disabled-apps'

/** The app ids the host named in `DISABLED_APPS_HEADER`. */
export const disabledAppsOf = (req: { headers: Record<string, unknown> }): string[] =>
  String(req.headers[DISABLED_APPS_HEADER] ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)

/** The page the rail's gear opens: every module's configuration the viewer may open. */
export const SETTINGS_PATH = '/admin/settings'

/** Keep existing route permissions; apps live in the rail and configuration on the settings page. */
export const suiteMainMenu = (menu: readonly MenuNode[]): MenuNode[] =>
  menu.filter(
    (node) =>
      !['accounting', 'admin', 'website', 'phone', 'ads', 'chat'].includes(node.id) &&
      !(node.id === 'flow' && flowDestination(node)),
  )

/**
 * The deployment's permitted menu supplies destinations; no domain or URL is guessed. An app in
 * `disabled` stays on the rail without a link, whatever the menu permits.
 */
export const suiteApplications = (
  menu: readonly MenuNode[],
  _: (key: string) => string,
  activeId = 'sales',
  disabled: readonly string[] = [],
): AppSwitcherProps => {
  // Configuration hangs under the `admin` root; the gear appears once any of it is permitted,
  // and lights while a configuration screen (an active admin entry) is open.
  const admin = menu.find((node) => node.id === 'admin')
  const sale = destination(menu.find((node) => node.id === 'sale'))
  const website = destination(menu.find((node) => node.id === 'website'))
  const phone = destination(menu.find((node) => node.id === 'phone'))
  const ads = destination(menu.find((node) => node.id === 'ads'))
  const chat = destination(menu.find((node) => node.id === 'chat'))
  const accounting = destination(menu.find((node) => node.id === 'accounting'))
  const flow = flowDestination(menu.find((node) => node.id === 'flow'))
  const applications: AppSwitcherProps = {
    label: _('backend.apps.label'),
    helpLabel: _('backend.apps.help'),
    activeId,
    brand: {
      label: _('backend.brand'),
      href: activeId === 'website' ? (website ?? '/website') : '/admin',
      // The app rail stays graphite in both themes.
      image: '/_ket/asset/backend/brand/logo-dark.png',
    },
    navigation: {
      controls: activeId === 'website' ? 'website-navigation-drawer' : 'backend-navigation-drawer',
      label: _('backend.apps.expandMenu'),
      tools: {
        searchLabel: _('backend.apps.searchMenu'),
        searchPlaceholder: _('backend.nav.search'),
        emptyLabel: _('backend.nav.noMatch'),
        collapseLabel: _('backend.apps.collapseMenu'),
      },
    },
    settings:
      admin && hasLink(admin.children)
        ? {
            id: 'app-switcher-settings',
            label: _('backend.apps.settings'),
            href: SETTINGS_PATH,
            current: admin.active,
          }
        : undefined,
    items: [
      {
        id: 'sales',
        label: _('backend.apps.sales'),
        icon: iconShoppingBag,
        href: sale,
        // Returning from another app must replace its rail and sidebar with Sales chrome.
        sameTab: true,
        unavailableLabel: _('backend.apps.unavailable'),
      },
      {
        id: 'accounting',
        label: _('backend.apps.accounting'),
        icon: iconCalculator,
        // Accounting is served inside this shell too, so it opens here like Phone.
        href: accounting,
        sameTab: true,
        unavailableLabel: _('backend.apps.comingSoon'),
      },
      {
        id: 'website',
        label: _('backend.apps.website'),
        icon: iconGlobe,
        href: website,
        // Website Studio owns a separate document shell.
        sameTab: true,
        unavailableLabel: _('backend.apps.unavailable'),
      },
      {
        id: 'flow',
        label: _('backend.apps.flow'),
        icon: iconGitBranch,
        href: flow,
        // Native Flow owns its own shell and fragment slots.
        sameTab: true,
        unavailableLabel: _('backend.apps.comingSoon'),
      },
      {
        id: 'phone',
        label: _('backend.apps.phone'),
        icon: iconPhone,
        // Phone needs its own rail and sidebar state.
        href: phone,
        sameTab: true,
        unavailableLabel: _('backend.apps.comingSoon'),
      },
      // Ads is on the rail only where a deployment composes it and the viewer may open one of its
      // screens: it is never announced as coming soon.
      ...(ads
        ? [
            {
              id: 'ads',
              label: _('backend.apps.ads'),
              icon: iconMegaphone,
              // Served inside this shell, like Phone.
              href: ads,
              sameTab: true,
            },
          ]
        : []),
      {
        id: 'chat',
        label: _('backend.apps.chat'),
        icon: iconMessageCircle,
        // A deployment composing the web inbox (menu root `chat`) serves it inside this shell, like
        // Phone; elsewhere, or for a viewer without its grant, Chat stays coming soon.
        href: chat,
        sameTab: true,
        unavailableLabel: _('backend.apps.comingSoon'),
      },
    ],
  }
  return {
    ...applications,
    items: applications.items.map((item) =>
      // An app with no destination yet keeps saying so; switching it off only takes a link away.
      item.href && disabled.includes(item.id)
        ? { ...item, href: undefined, unavailableLabel: _('backend.apps.disabled') }
        : item,
    ),
  }
}

/** Placeholder destinations only. Deployment composition supplies the real app registry. */
export const placeholderApplications = (activeId = 'sales', locale = 'vi'): AppSwitcherProps => ({
  label: locale === 'en' ? 'Applications' : 'Ứng dụng',
  helpLabel: locale === 'en' ? 'Screen help' : 'Hướng dẫn màn hình',
  settings: {
    id: 'app-switcher-settings',
    label: locale === 'en' ? 'Settings' : 'Cài đặt',
    items: [
      {
        id: 'application',
        label: locale === 'en' ? 'Application settings' : 'Cài đặt ứng dụng',
        href: '#settings-application',
      },
      {
        id: 'workspace',
        label: locale === 'en' ? 'Workspace' : 'Không gian làm việc',
        href: '#settings-workspace',
      },
      {
        id: 'account',
        label: locale === 'en' ? 'Account & access' : 'Tài khoản & quyền',
        href: '#settings-account',
      },
    ],
  },
  activeId,
  items: [
    { id: 'sales', label: 'Sales', href: '#app-sales', icon: iconShoppingBag },
    { id: 'stay', label: 'Stay', href: '#app-stay', icon: iconHotel },
    { id: 'website', label: 'Website', href: '#app-website', icon: iconGlobe },
    { id: 'flow', label: 'Flow', href: '#app-flow', icon: iconGitBranch },
    {
      id: 'accounting',
      label: locale === 'en' ? 'Accounting' : 'Kế toán',
      href: '#app-accounting',
      icon: iconCalculator,
    },
  ],
})
