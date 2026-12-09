import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { countingHost, effect, mount, renderToString, signal } from '@ketvietlab/ketjs-view'
import type { HostNode } from '@ketvietlab/ketjs-view'
import { ModalSheet } from 'faifo-design'
import {
  RECORD_NEW_ID,
  RECORD_PARAM,
  defineRecordModalIsland,
  defineRecordPageIsland,
  isRecordModalCreate,
  readRecordModalTarget,
  recordModalClosedHref,
  recordModalCreateHref,
  recordModalHost,
  recordModalHref,
  recordPageLoading,
  recordPanelLoading,
  recordPanelFrame,
  recordPageFrame,
  recordPageShell,
} from '@ketvietlab/ketsuite/ui'

import {
  RECORD_LABELS,
  callRecordFunction,
  callRecordRoute,
  createRecordModal,
  createRecordPage,
  createRecordPanel,
  createRecordCommandIntents,
  delayedFlag,
  openerHref,
  recordIssueWording,
  resolveRecordIssue,
  resolveRecordLabel,
  recordLayerOwnsKey,
  recordOwnsLayer,
  recordFormOwnedByHost,
  recordFocusReturn,
  RECORD_ASK_CONFIRM,
  RECORD_ISLAND_HOST,
  RECORD_STATE_CONTROL,
  recordDiscardAccepted,
  recordLinkJumps,
  recordLinkLeaves,
  recordLinkOpensOther,
  recordRefreshesOn,
  recordReadDenied,
  recordReadMissing,
  recordStateChange,
  recordSubmitterLabel,
} from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import type { RecordFocusNode } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import { RecordStateTrigger, recordStateMenuItem } from '../packages/ketsuite/src/ui/client/record-form.tsx'
import { Menu } from 'faifo-design'

import { USER_RECORD_LABELS } from '../packages/ketsuite/src/modules/user/modal-labels.ts'
import { renamedTrail } from '../packages/ketsuite/src/ui/record-islands.tsx'
import { httpServerSource } from './helpers/ketjs-internals.ts'
const runtime = readFileSync('packages/ketsuite/src/ui/client/record-runtime.tsx', 'utf8')
const bootstrap = httpServerSource()

test("a menu's item sets view state as a trigger does, and the runtime closes its menu", () => {
  const attributes = (values: Record<string, string>) => ({
    getAttribute: (name: string) => values[name] ?? null,
  })
  // A trigger and a marked button keep naming the state in their own attributes.
  assert.deepEqual(
    recordStateChange(attributes({ 'data-record-state-trigger': 'editor', 'data-record-value': 'note-2' })),
    ['editor', 'note-2'],
  )
  assert.deepEqual(recordStateChange(attributes({ 'data-record-state': 'tab', 'data-record-value': '' })), [
    'tab',
    '',
  ])
  // A Menu item has no attribute of its own: its name carries the key, its value the state.
  const item = recordStateMenuItem({ id: 'size', label: 'Size', state: 'attributes', value: 'colour,size' })
  assert.deepEqual(item, { id: 'size', label: 'Size', name: '__state.attributes', value: 'colour,size' })
  assert.deepEqual(recordStateChange(attributes({ name: item.name!, value: item.value! })), [
    'attributes',
    'colour,size',
  ])
  // An ordinary submit button of a form is not a state control, whatever its value.
  assert.deepEqual(recordStateChange(attributes({ name: '__command', value: 'save' })), ['', ''])
  const menu = renderToString(
    Menu({
      id: 'add-attribute',
      label: 'Add attribute',
      items: [item, { id: 'new', label: 'New', href: '?x=1' }],
    }),
  )
  assert.match(
    menu,
    /<button[^>]*data-ui="menu-item"[^>]*name="__state\.attributes"[^>]*value="colour,size"/u,
  )
  assert.match(
    renderToString(RecordStateTrigger({ name: 'editor', value: 'x', children: 'Edit' })),
    /data-record-state-trigger="editor"/u,
  )
  assert.equal(
    RECORD_STATE_CONTROL,
    'button[data-record-state], a[data-record-state], [data-record-state-trigger], button[name^="__state."]',
  )
  // The click handler reads every state control through the one selector and the one reader, and
  // closes the menu an item sat in before the view it changes renders again.
  assert.match(runtime, /element\?\.closest<HTMLElement>\(RECORD_STATE_CONTROL\)/u)
  assert.match(runtime, /const \[stateKey, stateValue\] = recordStateChange\(stateControl\)/u)
  assert.match(
    runtime,
    /stateControl\.matches\('\[data-ui="menu-item"\]'\)[\s\S]{0,160}closest<HTMLDetailsElement>\('details\[open\]'\)[\s\S]{0,120}menu\.open = false[\s\S]{0,120}summary'\)\?\.focus\(\)/u,
  )
})

test("a record page lets another kind's modal open over it and reads again when that kind changes", () => {
  const page = new URL('http://ket.local/admin/product/templates/t1?company=c1')
  const over = (search: string) => new URL(`http://ket.local/admin/product/templates/t1?company=c1${search}`)
  // The attribute's modal over the product's page: the same page, naming another kind's record.
  assert.equal(recordLinkOpensOther(over('&record=product.attribute:a1'), page, 'product.template'), true)
  assert.equal(recordLinkOpensOther(over('&record=product.attribute:new'), page, 'product.template'), true)
  // The page's own links, its own kind and other pages are not such a link.
  assert.equal(recordLinkOpensOther(over('&tab=stock'), page, 'product.template'), false)
  assert.equal(recordLinkOpensOther(over('&dialog=archive'), page, 'product.template'), false)
  assert.equal(recordLinkOpensOther(over('&record=product.template:t2'), page, 'product.template'), false)
  assert.equal(
    recordLinkOpensOther(
      new URL('http://ket.local/admin/product/attributes?record=product.attribute:a1'),
      page,
      'product.template',
    ),
    false,
  )
  assert.equal(
    recordLinkOpensOther(
      new URL('http://other.local/admin/product/templates/t1?record=product.attribute:a1'),
      page,
      'product.template',
    ),
    false,
  )
  // The page does not answer the link as its own (the modal's island opens it) and does not ask
  // about what was typed: nothing is left.
  assert.match(
    runtime,
    /if \(recordLinkOpensOther\(url, new URL\(location\.href\), definition\.kind\)\) return null/u,
  )
  assert.match(
    runtime,
    /const own =[\s\S]{0,200}Boolean\(targetOf\(destination\)\) \|\|[\s\S]{0,200}recordLinkOpensOther\(destination, new URL\(location\.href\), definition\.kind\)/u,
  )
  // A record names the kinds its context reads; only those make it read again.
  assert.equal(recordRefreshesOn({ refreshOn: ['product.attribute'] }, 'product.attribute'), true)
  assert.equal(recordRefreshesOn({ refreshOn: ['product.attribute'] }, 'product.uom'), false)
  assert.equal(recordRefreshesOn({}, 'product.attribute'), false)
  assert.equal(recordRefreshesOn({ refreshOn: ['product.attribute'] }, undefined), false)
  // It reads quietly, keeping drafts, and answers the event so the shell leaves the page alone.
  // An open record answers whether or not a command is running: unanswered, the shell would fetch
  // the page again underneath what is being typed. The read then waits for the command to end.
  assert.match(
    runtime,
    /if \(recordRefreshesOn\(definition, detail\?\.kind\)\) \{\s+cache\.clear\(\)\s+const reading = open\(\)\s+if \(reading\) \{\s+event\.preventDefault\(\)\n(?:\s*\/\/.*\n)*\s*if \(running\(\)\) refreshAfterRun = true\s+else void load\(reading\.id, true\)/u,
  )
  assert.match(
    runtime,
    /setRunning\(false\)\s+const reading = open\(\)\s+if \(refreshAfterRun && reading\) void load\(reading\.id, true\)\s+refreshAfterRun = false/u,
  )
})

test('record focus return: a link in a menu that has closed gives focus to the menu button', () => {
  interface Fake extends RecordFocusNode {
    tag: string
    open: boolean
    parentElement: Fake | null
    children: Fake[]
  }
  const node = (tag: string, parent: Fake | null, open = false): Fake => {
    const made: Fake = {
      tag,
      open,
      parentElement: parent,
      children: [],
      closest(selector) {
        assert.equal(selector, 'details:not([open])')
        for (let at: Fake | null = made; at; at = at.parentElement)
          if (at.tag === 'details' && !at.open) return at
        return null
      },
      querySelector(selector) {
        assert.equal(selector, ':scope > summary')
        return made.children.find((child) => child.tag === 'summary') ?? null
      },
    }
    parent?.children.push(made)
    return made
  }
  const menuIn = (parent: Fake | null, open = false) => {
    const details = node('details', parent, open)
    const summary = node('summary', details)
    const panel = node('div', details)
    return { details, summary, panel, link: node('a', panel) }
  }
  const page = node('main', null)
  // "New attribute…" in the Add attribute menu: the menu closed when it was chosen, so its panel is
  // hidden and the link cannot take focus. The menu's button does.
  const menu = menuIn(page)
  assert.equal(recordFocusReturn(menu.link), menu.summary)
  // The button itself, and a link outside any disclosure, keep focus.
  assert.equal(recordFocusReturn(menu.summary), menu.summary)
  const plain = node('a', page)
  assert.equal(recordFocusReturn(plain), plain)
  assert.equal(recordFocusReturn(null), null)
  // A link in a disclosure that is still open is on screen: it keeps focus.
  const section = menuIn(page, true)
  assert.equal(recordFocusReturn(section.link), section.link)
  // A menu inside an open disclosure gives its own button; inside a closed one, the disclosure's.
  const inOpen = menuIn(section.panel)
  assert.equal(recordFocusReturn(inOpen.link), inOpen.summary)
  const closed = menuIn(page)
  const inClosed = menuIn(closed.panel)
  assert.equal(recordFocusReturn(inClosed.link), closed.summary)
  assert.equal(recordFocusReturn(inClosed.summary), closed.summary)
  // Closing a record gives focus back through it, whether the opener stayed or was rendered again.
  assert.match(runtime, /recordFocusReturn<HTMLElement>\(current \?\? row\)\?\.focus\(\)/u)
  assert.doesNotMatch(runtime, /;\(current \?\? row\)\?\.focus\(\)/u)
})

test('record form ownership defers nested island submissions and keeps its own forms', () => {
  const host = {},
    child = {}
  assert.equal(recordFormOwnedByHost({ closest: () => host }, host), true)
  assert.equal(recordFormOwnedByHost({ closest: () => child }, host), false)
  assert.equal(recordFormOwnedByHost({ closest: () => null }, host), false)
  // A page may host its island on a `div` that names it as well as on `ket-island`.
  const asked: string[] = []
  recordFormOwnedByHost(
    {
      closest: (selector: string) => {
        asked.push(selector)
        return host
      },
    },
    host,
  )
  assert.deepEqual(asked, [RECORD_ISLAND_HOST])
  assert.equal(RECORD_ISLAND_HOST, 'ket-island, div[data-ket-island]')
  assert.match(runtime, /const selector = RECORD_ISLAND_HOST/u)
  // Clicks follow the same rule as submissions: a dialog opener inside a nested island
  // record panel opens that panel's dialog, never one of the record around it.
  assert.match(
    runtime,
    /if \(inModal && root\?\.contains\(inModal\)\) \{\n(?:\s*\/\/.*\n)*\s*if \(element && !recordFormOwnedByHost\(element, root\)\) return/u,
  )
})

test('record modal: a refused read is titled as refused, with nothing to retry', () => {
  assert.equal(recordReadDenied(403), true)
  for (const status of [undefined, 401, 404, 409, 500, 503]) assert.equal(recordReadDenied(status), false)
  assert.match(runtime, /failureStatus\.set\(result\.ok \? undefined : result\.status\)/u)
  // Without the server's own words, a refusal says to ask for access rather than that reading failed.
  assert.match(
    runtime,
    /result\.message \?\? \(denied \? 'recordModal\.denied' : 'recordModal\.loadFailed'\)/u,
  )
  const bodyAt = runtime.indexOf("if (status() === 'error' && recordReadDenied(failureStatus()))")
  const denied = runtime.slice(bodyAt, runtime.indexOf("if (status() === 'error')\n", bodyAt))
  assert.ok(bodyAt > 0 && denied.length > 0, 'the denied branch precedes the retryable one')
  assert.match(denied, /title: t\('recordModal\.deniedTitle'\)/u)
  assert.match(denied, /tone: 'warning'/u)
  assert.doesNotMatch(denied, /Button|retry/iu, 'a refusal offers no retry')
  // Every title a failed read shows (modal, client page, route page) follows the same rule.
  assert.equal(runtime.match(/failureTitle\(\)/gu)?.length, 3)
  assert.doesNotMatch(runtime, /\? t\('recordModal\.loadFailed'\)/u)
  assert.ok(RECORD_LABELS['recordModal.deniedTitle'] && RECORD_LABELS['recordModal.denied'])
})

test('record modal: a missing record is titled as missing, offers the way back and nothing to retry', () => {
  assert.equal(recordReadMissing(404), true)
  for (const status of [undefined, 401, 403, 409, 500, 503]) assert.equal(recordReadMissing(status), false)
  // A 404, or a read that answered without a record.
  assert.match(
    runtime,
    /const readMissing = \(\): boolean =>\s*recordReadMissing\(failureStatus\(\)\) \|\| failure\(\) === 'recordModal\.notFound'/u,
  )
  const missingAt = runtime.indexOf("if (status() === 'error' && readMissing())")
  const deniedAt = runtime.indexOf("if (status() === 'error' && recordReadDenied(failureStatus()))")
  assert.ok(
    missingAt > 0 && missingAt < deniedAt,
    'the missing branch precedes the refused and retryable ones',
  )
  const missing = runtime.slice(missingAt, runtime.indexOf('// A refused read says why', missingAt))
  assert.match(missing, /title: t\('recordModal\.missingTitle'\)/u)
  assert.match(
    missing,
    /message: t\('recordModal\.notFound'\)/u,
    "the runtime's words, not a second copy of the title",
  )
  assert.match(missing, /tone: 'warning'/u)
  assert.doesNotMatch(missing, /retry/iu, 'nothing comes back by asking again')
  // In a group, so the button keeps its own width under the full-width notice of a page.
  assert.match(
    missing,
    /page\?\.props\.back\s*\?\s*ActionGroup\(\{\s*actions: \[\s*Button\(\{\s*label: t\('recordModal\.back'\),\s*variant: 'secondary',\s*name: 'intent',\s*value: 'leave',?\s*\}\),\s*\],\s*\}\)/u,
  )
  const failed = runtime.slice(runtime.indexOf("title: t('recordModal.loadFailed')"))
  assert.match(failed, /ActionGroup\(\{\s*actions: \[\s*Button\(\{\s*label: t\('recordModal\.retry'\)/u)
  // The way back leaves as closing a page does.
  assert.match(
    runtime,
    /if \(page && element\?\.closest\('button\[name="intent"\]\[value="leave"\]'\)\) \{\s*event\.preventDefault\(\)\s*leave\(\)\s*return/u,
  )
  // Every title of a failed read names the missing case first.
  const title = runtime.slice(
    runtime.indexOf('const failureTitle = ('),
    runtime.indexOf('const askLayer = ('),
  )
  assert.ok(title.indexOf("'recordModal.missingTitle'") < title.indexOf("'recordModal.deniedTitle'"))
  assert.ok(RECORD_LABELS['recordModal.missingTitle'] && RECORD_LABELS['recordModal.notFound'])
})

test('record page: a link out of the record asks before what was typed is lost', () => {
  const here = new URL('https://suite.test/account/invoices/inv-1?tab=lines')
  const leaves = (href: string, options = { own: false, download: false }) =>
    recordLinkLeaves(new URL(href, here), here, options)
  assert.equal(leaves('/account/invoices?status=open#row=inv-1'), true, 'back to the collection')
  assert.equal(leaves('/account/ledger?account=131'), true, 'another screen')
  assert.equal(leaves('/account/invoices/inv-1?tab=lines&view=all'), true, 'this page with another query')
  assert.equal(leaves('/account/invoices/inv-1?tab=lines#pay-qr'), false, 'a jump within the page')
  assert.equal(leaves('https://bank.example/pay'), false, 'another site opens elsewhere')
  assert.equal(leaves('/account/export.csv', { own: false, download: true }), false, 'a download stays')
  assert.equal(
    leaves('/account/invoices/inv-1?tab=payments', { own: true, download: false }),
    false,
    'its own tab',
  )
  const clickAt = runtime.indexOf('// A link out of the record would drop')
  const click = runtime.slice(clickAt, runtime.indexOf('if (serverPage) return\n', clickAt))
  assert.match(
    click,
    /const leaving = element && root\?\.contains\(element\) \? openerHref\(element\) : null/u,
  )
  assert.match(click, /download: Boolean\(anchor\?\.hasAttribute\('download'\)\)/u)
  // Only something typed (or a chosen file) stops the link; a clean record leaves at once.
  assert.match(click, /keepAllDrafts\(\)/u)
  assert.match(
    click,
    /if \(\s*recordDraftHasChanges\(recordDrafts\(\)\) \|\|\s*recordDraftHasChanges\(dialogDrafts\(\)\) \|\|\s*hasFile\s*\) \{\s*event\.preventDefault\(\)/u,
  )
  // The shared question decides; accepting forgets the drafts and follows the link as it was.
  assert.match(click, /await mayDiscard\(topLayer\(\)\)/u)
  assert.match(
    click,
    /recordDrafts\.set\(emptyDraftState\(\)\)\s*dialogDrafts\.set\(emptyDraftState\(\)\)\s*dialogViewState\.set\(EMPTY_VIEW_STATE\)/u,
  )
  assert.match(click, /link\.setAttribute\('data-record-leave', 'approved'\)/u)
  assert.match(
    click,
    /if \(anchor\?\.hasAttribute\('data-ket-reload'\)\) link\.setAttribute\('data-ket-reload', ''\)/u,
  )
  assert.match(click, /link\.click\(\)/u)
  // Route-context pages ask as well: the guard runs before they hand links back to the shell.
  assert.ok(
    runtime.indexOf('// A link out of the record would drop') <
      runtime.indexOf('if (serverPage) return\n            // A page answers only its own links;'),
  )
})

test('record page: a jump within the page scrolls there; the record does not take it for its own link', () => {
  const here = new URL('https://suite.test/account/invoices/inv-1?tab=lines')
  const jumps = (href: string) => recordLinkJumps(new URL(href, here), here)
  assert.equal(jumps('#pay-qr'), true, 'only the fragment differs')
  assert.equal(jumps('/account/invoices/inv-1?tab=lines#pay-qr'), true)
  assert.equal(
    jumps('/account/invoices/inv-1?tab=payments#pay-qr'),
    false,
    "another tab is the record's own link",
  )
  assert.equal(jumps('/account/invoices/inv-2?tab=lines#pay-qr'), false, 'another record')
  assert.equal(jumps('/account/invoices/inv-1?tab=lines'), false, 'no fragment')
  assert.equal(jumps('https://bank.example/account/invoices/inv-1?tab=lines#pay-qr'), false, 'another site')
  // The record lets the browser scroll before it reads a link as one of its own targets; a bare
  // `#id` naming a field of the record is moved to just before.
  const at = runtime.indexOf('// A page answers only its own links;')
  const own = runtime.slice(at, runtime.indexOf('if (!target) return', at))
  assert.ok(own.indexOf('closest<HTMLAnchorElement>(\'a[href^="#"]\')') < own.indexOf('recordLinkJumps('))
  assert.match(
    own,
    /if \(recordLinkJumps\(url, new URL\(location\.href\)\)\) return\s*const target = targetOf\(url\)/u,
  )
})

test('record drafts compare a localized number by its plain decimal, not by its grouping', () => {
  const keep = runtime.slice(
    runtime.indexOf('const keepDrafts = ('),
    runtime.indexOf('const keepAllDrafts = ('),
  )
  assert.match(keep, /: numberControlValue\(control, control\.defaultValue\)/u)
  assert.match(keep, /kept\.values\[control\.name\] = numberControlValue\(control\)/u)
  assert.match(runtime, /\n {2}numberControlValue,\n\} from 'faifo-design'/u)
})

test("record layers leave out a control's own native dialog, so a closed picture preview is no dialog of the record", () => {
  const preview = {}
  const outside = {}
  const root = { contains: (node: never) => node === preview }
  // The record's own sheets stand in no native dialog.
  assert.equal(recordOwnsLayer({ closest: () => null }, root), true)
  // The picture grid's preview sheet stands in a native dialog inside the record.
  assert.equal(recordOwnsLayer({ closest: () => preview }, root), false)
  // A record hosted inside somebody else's native dialog still owns its sheets.
  assert.equal(recordOwnsLayer({ closest: () => outside }, root), true)
  const asked: string[] = []
  recordOwnsLayer(
    {
      closest: (selector: string) => {
        asked.push(selector)
        return null
      },
    },
    root,
  )
  assert.deepEqual(asked, ['dialog'])
  // Both the layer count (which turns the record inert) and the key trap read it.
  assert.match(runtime, /!layer\.closest\(ASK_LAYER\) && recordOwnsLayer\(layer, root\)/u)
  assert.match(
    runtime,
    /querySelectorAll<HTMLElement>\(MODAL_LAYER\)\]\.filter\(\(layer\) =>\s*recordOwnsLayer\(layer, root\)/u,
  )
})

test('record keyboard ownership defers Escape and Tab to an open native dialog or an already handled event', () => {
  assert.equal(recordLayerOwnsKey('Escape', false, false), true)
  assert.equal(recordLayerOwnsKey('Tab', false, false), true)
  assert.equal(recordLayerOwnsKey('Enter', false, false), false)
  for (const key of ['Escape', 'Tab']) {
    assert.equal(recordLayerOwnsKey(key, true, false), false)
    assert.equal(recordLayerOwnsKey(key, false, true), false)
  }
})

test('record modal: a link keeps the collection query and names kind, id and tab', () => {
  const href = recordModalHref(new URL('http://x/admin/crm/followups?bucket=overdue&q=an&cursor=50'), {
    kind: 'customer_care.followup',
    id: 'native:abc',
    tab: 'result',
  })
  assert.equal(
    href,
    '/admin/crm/followups?bucket=overdue&q=an&cursor=50&record=customer_care.followup%3Anative%3Aabc&tab=result',
  )
  const back = readRecordModalTarget(`http://x${href}`)
  assert.deepEqual(back, { kind: 'customer_care.followup', id: 'native:abc', tab: 'result' })
  assert.equal(recordModalClosedHref(`http://x${href}`), '/admin/crm/followups?bucket=overdue&q=an&cursor=50')
})

test('record modal: a create action opens the same modal with the reserved new id', () => {
  // A collection's own tabs use `section`: `record` and `tab` belong to the record modal.
  const href = recordModalCreateHref(new URL('http://x/admin/crm/configuration?section=stages&status=all'), {
    kind: 'crm.stage',
  })
  assert.equal(href, '/admin/crm/configuration?section=stages&status=all&record=crm.stage%3Anew')
  const target = readRecordModalTarget(`http://x${href}`)
  assert.deepEqual(target, { kind: 'crm.stage', id: RECORD_NEW_ID, tab: null })
  assert.equal(isRecordModalCreate(target), true)
  assert.equal(isRecordModalCreate({ id: 'stage-1' }), false)
  // The runtime reads a create without an id, tells views it is creating, and a
  // create command switches the modal to the record it made instead of closing.
  assert.match(runtime, /creating: current\.id === RECORD_NEW_ID/u)
  assert.match(runtime, /creating\s*\?\s*\{\}\s*:\s*\{ id \}/u)
  const opened = /if \(createdId\) \{([\s\S]*?)\} else hide\('history'\)/u.exec(runtime)
  assert.ok(opened, 'a successful create opens its returned record')
  assert.match(
    opened[1]!,
    /show\(createdId, command\.openTab \?\? null, 'replace', undefined, undefined, undefined, returnFocus\)/u,
  )
  assert.match(
    opened[1]!,
    /if \(createdId === current\.id\) await load\(createdId\)/u,
    'opening the current record still refreshes its saved context',
  )
})

test('record modal: a reopened record renders from the island cache and revalidates', () => {
  // Cached contexts show at once and are read again quietly behind them.
  assert.match(runtime, /const cached = definition\.cache === false \? undefined : cache\.get\(id\)/u)
  assert.match(runtime, /adopt\(cached\)[\s\S]*?quiet = true/u)
  // Bounded, and dropped by a successful command or a change announced for the kind.
  assert.match(runtime, /while \(cache\.size > RECORD_CACHE_SIZE\)/u)
  assert.match(runtime, /cache\.delete\(current\.id\)/u)
  assert.match(runtime, /'faifo:records-changed',\s*\(event\) =>[\s\S]*?cache\.delete\(String\(id\)\)/u)
})

test('record modal: a modal that follows its record reads it again, unless the reader typed into it', () => {
  // A background job's status changes without the reader; a form keeps the context it opened with.
  assert.match(runtime, /follow\?: boolean/u)
  assert.match(
    runtime,
    /'faifo:records-changed',[\s\S]*?\(page \|\| \(definition\.follow === true && !!root && !recordLayerHasDraft\(root\)\)\) &&[\s\S]*?!running\(\)[\s\S]*?void load\(current\.id, true\)/u,
  )
})

test('record modal: a notice above an untabbed record keeps the layout gap without rebuilding the form', () => {
  // Fixed positions: the body stays the third item whether or not a notice shows above it.
  assert.match(
    runtime,
    /return Stack\(\{ items: \[header \|\| null, issueNotice \|\| null, body \|\| null\] \}\)/u,
  )
  // A record dialog's refusal sits above its view the same way.
  assert.equal(
    runtime.match(
      /Stack\(\{ items: \[formIssues\(context\) \|\| null, spec\.view\(context\) \|\| null\] \}\)/gu,
    )?.length,
    2,
  )
})

test('record modal: a malformed record parameter opens nothing', () => {
  for (const raw of ['', 'followup', ':id', 'customer_care.followup:', 'Not A Kind:1', 'a:b'])
    assert.equal(readRecordModalTarget(`http://x/list?${RECORD_PARAM}=${encodeURIComponent(raw)}`), null, raw)
  assert.throws(() => recordModalHref('/x', { kind: 'bad kind', id: '1' }))
})

test('record modal: the server renders only a closed host with no record data', () => {
  const island = defineRecordModalIsland({
    kind: 'customer_care.followup',
    client: 'followup.mjs',
    export: 'followup',
  })
  assert.deepEqual(island.props, {})
  const html = renderToString(recordModalHost('customer_care.followup'))
  assert.match(html, /data-ui="record-modal-host"/u)
  assert.match(html, /data-record-kind="customer_care\.followup"/u)
  assert.match(html, /hidden/u)
  assert.doesNotMatch(html, /role="dialog"/u)
})

test('record modal: client sheets carry no route-modal marker and close with buttons', () => {
  const html = renderToString(
    ModalSheet({ id: 'client-sheet', mode: 'client', title: 'Hồ sơ', closeLabel: 'Đóng', body: 'nội dung' }),
  )
  assert.match(html, /data-client-modal="true"/u)
  assert.doesNotMatch(html, /data-route-modal/u)
  assert.match(html, /<button data-ui="modal-close" type="button"/u)
  assert.match(html, /<button data-ui="modal-backdrop" type="button"/u)
  assert.doesNotMatch(html, /href=/u)

  const route = renderToString(
    ModalSheet({
      id: 'route-sheet',
      title: 'Hồ sơ',
      closeHref: '/list',
      closeLabel: 'Đóng',
      body: 'nội dung',
    }),
  )
  assert.match(route, /data-route-modal="true"/u)
  assert.match(route, /<a data-ui="modal-close" href="\/list"/u)
})

test('record modal: a record with several tabs keeps one height while tabs switch, and a definition may cap it', () => {
  // The record layer asks for a fixed dialog only when there is more than one tab to switch between.
  const recordLayer = runtime.slice(runtime.indexOf('id: `record-modal-${definition.kind'))
  const call = recordLayer.slice(0, recordLayer.indexOf('body: recordBody()'))
  assert.match(
    call,
    /height:\s*\(definition\.tabs\?\.length \?\? 0\) \+ \(definition\.extensionTabs \? 1 : 0\) > 1 \? 'fixed' : 'content'/u,
  )
  assert.match(call, /fixedHeight: definition\.fixedHeight \?\? 'auto'/u)
  assert.match(
    runtime,
    /tallestRecordHeight = Math\.max\(tallestRecordHeight, Math\.ceil\(sheet\.getBoundingClientRect\(\)\.height\)\)/u,
  )
  assert.match(runtime, /if \(!sameRecord\) \{\s*tallestRecordHeight = 0/u)
  assert.match(runtime, /window\.matchMedia\('\(max-width: 47\.9375rem\)'\)/u)
  assert.match(runtime, /root\.addEventListener\('load', fitRecordHeight/u)
  assert.match(runtime, /root\.addEventListener\('toggle', fitRecordHeight/u)
  assert.match(runtime, /document\.fonts\?\.ready\.then/u)
  // A dialog layer opened from the record keeps sizing to its content.
  const dialogLayer = runtime.slice(
    runtime.indexOf('const dialogLayer = '),
    runtime.indexOf('return {', runtime.indexOf('const dialogLayer = ')),
  )
  assert.doesNotMatch(dialogLayer, /height:/u)
})

test('record modal: a definition may put a footer of actions outside the scrolling body', () => {
  const recordLayer = runtime.slice(runtime.indexOf('id: `record-modal-${definition.kind'))
  const call = recordLayer.slice(0, recordLayer.indexOf('body: recordBody()'))
  assert.match(call, /actions: context \? definition\.actions\?\.\(context\) : undefined/u)
  // A nested dialog owns its own fixed actions, independent of the record footer.
  const dialogLayer = runtime.slice(
    runtime.indexOf('const dialogLayer = '),
    runtime.indexOf('return {', runtime.indexOf('const dialogLayer = ')),
  )
  assert.match(dialogLayer, /actions: spec.actions\?\.\(context\)/u)
  assert.match(dialogLayer, /description: spec.description\?\.\(context\)/u)
})

test('record modal: going back over a client-owned entry does not refetch the page', () => {
  const popstate = bootstrap.slice(bootstrap.indexOf("window.addEventListener('popstate'"))
  const dispatchAt = popstate.indexOf("new CustomEvent('ket:popstate', { cancelable: true")
  const navigateAt = popstate.indexOf("void navigate(location.href, 'pop'")
  assert.ok(dispatchAt > 0 && navigateAt > dispatchAt, 'the owner is asked before the page is re-fetched')
  assert.match(popstate.slice(dispatchAt, navigateAt), /if \(!document\.dispatchEvent\(owned\)\) return/u)
  assert.match(runtime, /'ket:popstate'[\s\S]*?event\.preventDefault\(\)/u)
})

test('record modal: cross-collection navigation opens its target without resetting an open draft', () => {
  const listener =
    /'ket:navigation-complete',\s*\(\) => \{([\s\S]*?)\n {10}\},\s*\{ signal: lifetime \}/u.exec(runtime)
  assert.ok(listener, 'the persistent island follows completed fragment navigation')
  const run = new Function(
    'readRecordModalTarget',
    'location',
    'definition',
    'open',
    'show',
    'hide',
    'page',
    listener[1]!,
  )
  const calls: unknown[][] = []
  const show = (...args: unknown[]) => calls.push(args)
  const target = { kind: 'product.template', id: 'one', tab: 'variants' }
  const invoke = (kind: string, current: unknown, record: typeof target | null = target) =>
    run(
      () => record,
      { href: '/destination' },
      { kind },
      () => current,
      show,
      () => calls.push(['closed']),
      null,
    )
  invoke('product.template', null)
  assert.deepEqual(calls, [['one', 'variants', 'none', undefined, undefined]])
  invoke('product.template', { id: 'one', tab: 'general' })
  invoke('partner.record', null)
  invoke('product.template', null, null)
  assert.equal(calls.length, 1, 'refreshes and unrelated navigation leave the current draft alone')
  invoke('product.template', { id: 'old', tab: 'general' })
  assert.deepEqual(calls.at(-1), ['one', 'variants', 'none', undefined, undefined])
  invoke('product.template', { id: 'one' }, null)
  assert.deepEqual(calls.at(-1), ['closed'])
})

test("record modal: opening a record saves the list page's scroll position before pushing, so closing restores it", () => {
  // Mirrors `saveScroll` in packages/ketjs/src/server/http.ts: without this, going back
  // out of the modal restores no scroll (the entry never carried one) and the page jumps
  // to the top, since the shell's own `popstate` handler falls back to `__ketScroll ?? [0, 0]`.
  const show = runtime.slice(runtime.indexOf('const show = ('), runtime.indexOf('const hide = ('))
  const pushBranch = show.slice(show.indexOf("if (how === 'push') {"))
  const scrollSaveAt = pushBranch.indexOf('__ketScroll: [window.scrollX, window.scrollY]')
  const pushStateAt = pushBranch.indexOf('history.pushState(')
  assert.ok(
    scrollSaveAt > 0 && pushStateAt > scrollSaveAt,
    'scroll is snapshotted before the new entry is pushed',
  )
})

test('record modal: the runtime owns focus, escape, inertness, drafts and collection refresh', () => {
  assert.match(runtime, /event\.key === 'Escape'/u)
  assert.match(runtime, /const inertOutside = /u)
  assert.match(runtime, /restore|returnFocus/u)
  // The layer is snapshotted before the guard goes up, so what was typed survives
  // the render that disables the form.
  assert.match(runtime, /keepDrafts\(currentLayer, scope\)[\s\S]*?setRunning\(true\)/u)
  assert.match(runtime, /kept\.checks\[key\] = control\.checked/u)
  // An enhanced DatePicker hides its named field (#1676): the day still enters the draft, starting
  // from the day the picker rendered, before hidden fields are skipped.
  assert.match(
    runtime,
    /closest<HTMLElement>\('\[data-ui="date-picker"\]'\)[\s\S]*?initialValues\[control\.name\] \?\?= day\.dataset\.dateValue[\s\S]*?if \(control\.type === 'file' \|\| control\.type === 'hidden'\) continue/u,
  )
  assert.match(runtime, /if \(!\(await mayDiscard\(topLayer\(\)\)\) \|\| dialog\(\) !== opened\) return/u)
  assert.match(runtime, /record\.inert = currentLayers\.length > 1/u)
  assert.match(runtime, /dialogReturnFocus/u)
  assert.match(runtime, /keepAllDrafts\(\)[\s\S]*?viewState\.set/u)
  assert.match(runtime, /'idempotency-key'/u)
  assert.match(runtime, /new CustomEvent\('faifo:records-changed'/u)
  // A collection island cancels it to refresh itself; the shell then leaves the slot alone.
  assert.match(runtime, /new CustomEvent\('faifo:records-changed', \{[^}]*?cancelable: true/u)
  // A view never fetches: only the runtime calls the function endpoint and `/files`.
  assert.equal((runtime.match(/fetch\(/gu) ?? []).length, 3)
  assert.match(runtime, /fetch\('\/files'/u, 'uploads go through storage, never a module route')
  assert.match(runtime, /'ket:islands-attach'/u)
  assert.match(bootstrap, /addEventListener\('ket:islands-attach'[\s\S]*?islands\.mount\(root\)/u)
})

test('record modal: a preview command changes nothing and leaves its answer on screen', () => {
  const branch = /if \(command\.preview\) \{([\s\S]*?)\n {8}\}/u.exec(runtime)
  assert.ok(branch, 'the submit path has a preview branch')
  const body = branch[1]!

  // It hands the answer to the view and stops. The selection needs no saving here:
  // every submit snapshots its layer before it runs, and a preview clears nothing.
  assert.match(body, /outcome\.set\(\{ command: name, value: result\.value \}\)/u)
  assert.match(body, /return/u)
  assert.doesNotMatch(body, /Drafts\.set|drafts\.set/u, 'a preview does not touch the drafts')
  // Nothing is dropped, re-read or announced: the record did not change.
  assert.doesNotMatch(body, /cache\.delete|announce\(\)|load\(/u)
  assert.ok(
    runtime.indexOf('if (command.preview)') < runtime.indexOf('cache.delete(current.id)'),
    'the preview returns before the runtime treats the submit as a change',
  )

  // A preview calls a read that is not declared idempotent, and the server refuses a
  // key on such a function: only a command that writes carries one.
  assert.match(runtime, /command\.preview \? undefined : commandIntents\.get\(operation, input\)/u)
  assert.match(runtime, /callRecordFunction\(fn, input, \{ idempotencyKey: intent\(fn, input\) \}\)/u)
  assert.match(runtime, /idempotencyKey: intent\(command\.route, primaryInput\)/u)
  assert.doesNotMatch(body, /commandIntents\.clear\(/u, 'a preview preserves pending write intents')
  assert.doesNotMatch(runtime, /callRecordFunction\(fn, input, \{ idempotencyKey: uuid\(\) \}\)/u)

  // An answer is only ever read beside the selection it was computed from, so
  // everything that moves the layer clears it: another record, a closed modal, a
  // closed or newly opened dialog, another tab, a refusal, and a real write.
  for (const [what, near] of [
    ['another record', /outcome\.set\(null\)\s*dialog\.set/u],
    ['a closed modal', /outcome\.set\(null\)\s*status\.set\('idle'\)/u],
    ['a closed dialog', /outcome\.set\(null\)\s*afterRender\(/u],
    [
      'an opened dialog',
      /outcome\.set\(null\)\s*saved\.set\(false\)\s*const name = opener\.getAttribute\(RECORD_DIALOG_ATTRIBUTE\) \?\? ''\s*dialog\.set\(\{ name, params \}\)/u,
    ],
    ['another tab', /outcome\.set\(null\)\s*show\(/u],
    ['a refusal', /outcome\.set\(null\)\s*issues\.set\(/u],
  ] as const)
    assert.match(runtime, near, `${what} clears the answer`)
  // A write keeps its answer only when it stays in the layer, which is how a
  // credential the server says once reaches the reader.
  assert.match(
    runtime,
    /outcome\.set\(after_\(command\) === 'stay' \? \{ command: name, value: result\.value \} : null\)/u,
  )
  assert.match(runtime, /held\?\.command === command \? \(held\.value as T\) : null/u)
})

test('record modal: write retries retain their intent until a successful write clears it', () => {
  let generated = 0
  const intents = createRecordCommandIntents(() => `intent-${++generated}`)
  const input = { id: 'record-1', version: 3 }
  const first = intents.get('record.save', input)
  assert.equal(intents.get('record.save', { ...input }), first, 'an uncertain response can be retried')
  assert.notEqual(intents.get('record.save', { ...input, version: 4 }), first)
  assert.notEqual(intents.get('record.close', input), first)
  intents.clear()
  assert.notEqual(intents.get('record.save', input), first, 'a completed write starts a new intent')
})

test('record modal: tabs another module adds follow the declared ones through the same filter', () => {
  const visible = runtime.slice(
    runtime.indexOf('const visibleTabs = '),
    runtime.indexOf('const contextFor = '),
  )
  assert.match(
    visible,
    /\[\.\.\.\(definition\.tabs \?\? \[\]\), \.\.\.\(definition\.extensionTabs\?\.\(context\) \?\? \[\]\)\]/u,
  )
  assert.match(visible, /tab\.visible\?\.\(context\) \?\? true/u)
})

test('record modal: a closing command tells the shell which address to read the collection at', () => {
  // The modal leaves the address bar, then announces; the announcement still names the
  // address without the record, so a refresh never brings the record back.
  assert.match(
    runtime,
    /if \(after === 'close'\) \{\s*hide\('history', \(\) => announce\(true\)\);?\s*return;?\s*\}/u,
  )
  assert.match(
    runtime,
    /closing\s*\?\s*\{ href: new URL\(recordModalClosedHref\(location\.href\), location\.href\)\.href \}/u,
  )
})

test('record modal: tab layout is owned by the runtime instead of module views', () => {
  assert.match(runtime, /return TabbedView\(\{/u)
  assert.match(runtime, /body = active \? active\.view\(context\)/u)
  assert.match(runtime, /keepDrafts\(recordLayer\(\), 'record'\)/u)
  assert.match(runtime, /\[data-ui="tab"\]\[data-active="true"\]/u)
})

test('record modal: the loading state never shows a label key', () => {
  const docs = readFileSync('docs/src/content/docs/ketsuite/record-modal.md', 'utf8')
  const documented = [
    ...new Set([...docs.matchAll(/`(recordModal\.[a-zA-Z]+)`/gu)].map((m) => m[1] as string)),
  ]
  assert.ok(documented.length >= 9, 'the runtime label table is documented')
  for (const key of documented) assert.ok(RECORD_LABELS[key], `a default exists for ${key}`)
  // Before any context loads there are no messages: the module's labels, then the defaults.
  assert.equal(resolveRecordLabel('recordModal.loading', {}), 'Loading…')
  assert.equal(
    resolveRecordLabel('recordModal.loading', { labels: { 'recordModal.loading': 'Đang tải…' } }),
    'Đang tải…',
  )
  // A module that words its modal but not the missing title keeps its own failed-read title,
  // in its reader's language, instead of the English default.
  const older = { labels: { 'recordModal.loadFailed': 'Không đọc được thẻ.' } }
  assert.equal(resolveRecordLabel('recordModal.missingTitle', older), 'Không đọc được thẻ.')
  assert.equal(
    resolveRecordLabel('recordModal.missingTitle', {
      labels: { ...older.labels, 'recordModal.missingTitle': 'Không tìm thấy thẻ' },
    }),
    'Không tìm thấy thẻ',
  )
  assert.equal(resolveRecordLabel('recordModal.missingTitle', {}), 'This record is not here')
  assert.equal(resolveRecordLabel('recordModal.notFound', older), 'The record is gone or you cannot see it.')
  // Opening the next record keeps the previous record's words while it loads.
  assert.equal(
    resolveRecordLabel('recordModal.close', {
      messages: null,
      previous: { 'recordModal.close': 'Đóng' },
      labels: { 'recordModal.close': 'Close (module)' },
    }),
    'Đóng',
  )
  for (const key of documented)
    assert.doesNotMatch(resolveRecordLabel(key, {}), /^recordModal\./u, `${key} resolves to words`)
})

test('record modal: every runtime label a module asks for has a default and both languages', () => {
  const root = 'packages/ketsuite/src/modules'
  const asked = new Set<string>()
  for (const file of readdirSync(root, { recursive: true }) as string[]) {
    if (!/\.tsx?$/u.test(file)) continue
    const source = readFileSync(`${root}/${file}`, 'utf8')
    for (const match of source.matchAll(/\bc\.t\('(recordModal\.[a-zA-Z]+)'\)/gu))
      asked.add(match[1] as string)
  }
  assert.ok(asked.has('recordModal.save'), 'modules label their save buttons through the runtime')
  for (const key of asked) {
    assert.ok(RECORD_LABELS[key], `a default exists for ${key}`)
    assert.ok(USER_RECORD_LABELS.vi[key], `a Vietnamese label exists for ${key}`)
    assert.ok(USER_RECORD_LABELS.en[key], `an English label exists for ${key}`)
  }
})

test('record modal: read failures replace the loading title and keep retry available', () => {
  assert.match(
    runtime,
    /title:\s*context\s*\? definition\.title\(context\)\s*: status\(\) === 'error'\s*\? failureTitle\(\)\s*: t\('recordModal\.loading'\)/u,
  )
  const errorBody = runtime.slice(
    runtime.indexOf("if (status() === 'error')"),
    runtime.indexOf("if (status() !== 'ready'"),
  )
  assert.match(errorBody, /title: t\('recordModal.loadFailed'\)/u)
  assert.match(errorBody, /value: 'retry'/u)
})

test('record modal: a created record is in the address bar before the collection refreshes', () => {
  // The shell answers `faifo:records-changed` by re-fetching `location.href`; announcing
  // before the `:new` entry is replaced would reload the create form.
  const openBranch = runtime.slice(runtime.indexOf("if (after === 'open') {"))
  const showAt = openBranch.indexOf(
    "show(createdId, command.openTab ?? null, 'replace', undefined, undefined, undefined, returnFocus)",
  )
  const announceAt = openBranch.indexOf('announce()')
  assert.ok(
    showAt > 0 && announceAt > showAt,
    'the URL names the created record before the change is announced',
  )
})

/**
 * A stand-in for the element a click landed on. `closest` answers from a chain
 * of ancestors, each described by the selectors it matches, which is all the
 * opener resolver asks of the DOM.
 */
const clickedOn = (
  chain: ReadonlyArray<{ matches: readonly string[]; href?: string; target?: string; attribute?: string }>,
): Element => {
  const node = (index: number): Record<string, unknown> => ({
    closest: (selector: string) => {
      for (let at = index; at < chain.length; at += 1)
        if (chain[at]?.matches.some((one) => selector.split(', ').includes(one)))
          return { ...node(at), ...chain[at] }
      return null
    },
    getAttribute: (name: string) =>
      name === 'data-row-href'
        ? (chain[index]?.href ?? null)
        : name === 'href'
          ? (chain[index]?.attribute ?? chain[index]?.href ?? null)
          : null,
  })
  return node(0) as unknown as Element
}

const ROW = { matches: ['[data-row-href]'], href: '/list?record=crm.stage%3Aqualified' }

test('record modal: a click opens from the link it landed on, or the row it landed in', () => {
  // A row carries its destination on the row (`rowLink: false`), so the modal
  // has to read the row: the shell would navigate it and leave the modal shut.
  assert.equal(openerHref(clickedOn([{ matches: ['td'] }, ROW])), ROW.href)
  assert.equal(openerHref(clickedOn([ROW])), ROW.href)

  // A link inside a row wins over the row: it names its own destination.
  const link = { matches: ['a', 'a[href]'], href: '/list?record=crm.stage%3Awon' }
  assert.equal(openerHref(clickedOn([link, ROW])), link.href)
  // …unless it opens elsewhere, which is not this modal's business.
  assert.equal(openerHref(clickedOn([{ ...link, target: '_blank' }, ROW])), null)
  // An in-page anchor (a rail item leading to its field) scrolls; the page must not swallow it (M2).
  const anchor = {
    matches: ['a', 'a[href]'],
    href: 'http://test/admin/product/templates/cream?tab=general#product-record-description',
    attribute: '#product-record-description',
  }
  assert.equal(openerHref(clickedOn([anchor])), null)

  // A control inside the row does its own thing; the row is not a second target.
  for (const control of ['button', 'input', 'select', 'textarea', 'label', 'summary', 'details'])
    assert.equal(
      openerHref(clickedOn([{ matches: [control] }, ROW])),
      null,
      `${control} inside a row keeps the row shut`,
    )
  assert.equal(openerHref(clickedOn([{ matches: ['[data-ui="select-cell"]'] }, ROW])), null)

  // Nothing to open.
  assert.equal(openerHref(clickedOn([{ matches: ['td'] }])), null)
  assert.equal(openerHref(null), null)
})

test('record modal: a save the server answers at once never flashes its spinner', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const seen: boolean[] = []
  const busy = delayedFlag((value) => seen.push(value), 400)

  // A command that answers inside the window says nothing at all.
  busy.set(true)
  t.mock.timers.tick(399)
  busy.set(false)
  t.mock.timers.tick(5000)
  assert.deepEqual(seen, [false], 'the button never went through its loading state')

  // One that outlasts the window reports, and stops reporting when it ends.
  seen.length = 0
  busy.set(true)
  t.mock.timers.tick(400)
  assert.deepEqual(seen, [true])
  busy.set(false)
  assert.deepEqual(seen, [true, false])

  // An island torn down mid-command leaves no timer to fire into a dead view.
  seen.length = 0
  busy.set(true)
  busy.stop()
  t.mock.timers.tick(5000)
  assert.deepEqual(seen, [])
})

test('record modal: a command that leaves the modal open says it worked', () => {
  // A save is answered before the button could say anything and often changes
  // nothing the reader can see, so the form says so in the slot a refusal uses.
  const notice = runtime.slice(runtime.indexOf('const formIssues = '))
  assert.match(
    notice.slice(0, notice.indexOf('return Notice({', notice.indexOf('if (!all.length)'))),
    /saved\(\)[\s\S]*?tone: 'positive'/u,
    'the positive notice stands where the danger notice would',
  )
  // One that closes says it by closing; a dialog's ancillary mutation that keeps its draft
  // (a fresh quote) changed nothing the reader saved, so it says nothing.
  // A command whose view shows what it returned (a password shown once) has already answered.
  assert.match(
    runtime,
    /if \(\s*after !== 'close' &&\s*after === declared &&\s*!\(scope === 'dialog' && command\.retainDialogDraft\) &&\s*command\.showsOutcome !== true\s*\)\s*saved\.set\(true\)/u,
  )
  // It is never stale: a new submit, another record and closing all clear it.
  assert.match(runtime, /showBusy\.set\(value\)\s*\n\s*if \(value\) saved\.set\(false\)/u)
  const show = runtime.slice(runtime.indexOf('const show = '))
  assert.match(show.slice(0, show.indexOf('open.set({ id, tab: nextTab })')), /saved\.set\(false\)/u)
  const hide = runtime.slice(runtime.indexOf('const hide = '))
  assert.match(hide.slice(0, hide.indexOf('releaseInert?.()')), /saved\.set\(false\)/u)
})

test('record modal: a multi-step command stops at the first failing call and skips a step whose `when` says no', () => {
  // A "save" spanning functions in different modules — none may call another —
  // still reads as one action: one busy state, one notice, stopping on the first
  // call that fails rather than papering over it with a later step's success.
  assert.match(runtime, /command\.also \?\? \[\]/u)
  // `when` also reads the submitted form, so a step can skip a value that did not change.
  assert.match(runtime, /if \(step\.when && !step\.when\(context, formData\)\) continue/u)
  assert.match(runtime, /if \(!result\.ok\) break/u)
})

test('record modal: a command may ask before it runs, in the shared dialog, and a decline leaves the record untouched', () => {
  const runAt = runtime.indexOf('const run = async')
  const run = runtime.slice(runAt, runtime.indexOf('setRunning(true)', runAt))
  assert.match(run, /const question = command\.confirm\?\.\(context\)/u)
  assert.match(run, /const label = recordSubmitterLabel\(submitter\) \?\? t\('recordModal\.confirm'\)/u)
  assert.match(run, /cancelLabel: t\('recordModal\.back'\)/u)
  // The answer arrives later: the record must still be the one asked about, with nothing running.
  assert.match(run, /if \(!accepted \|\| open\(\) !== current \|\| running\(\)\) return/u)
  assert.doesNotMatch(runtime, /globalThis\.confirm/u, 'the runtime never opens the browser confirm')
  // The question names the act by the button that asked.
  assert.equal(recordSubmitterLabel({ getAttribute: () => 'Huỷ đơn' } as unknown as Element), 'Huỷ đơn')
  assert.equal(
    recordSubmitterLabel({
      getAttribute: () => null,
      querySelector: () => ({ textContent: ' Nhận hàng ' }),
    } as unknown as Element),
    'Nhận hàng',
  )
  assert.equal(recordSubmitterLabel(null), null)
})

test('record modal: the runtime asks in a ConfirmDialog, focused on keeping, and answers once', async () => {
  const { transform } = await import('esbuild')
  const source = runtime.slice(runtime.indexOf('const ask = ('), runtime.indexOf('const afterRender = ('))
  const { code } = await transform(source, { loader: 'ts', target: 'es2022' })
  class Element {
    inert = false
    focused = 0
    isConnected = true
    focus() {
      this.focused++
    }
  }
  const store = <T,>(initial: T) => {
    let value = initial
    return Object.assign(() => value, { set: (next: T) => (value = next) })
  }
  const asking = store<null | { title: string; confirmLabel: string; settle: (yes: boolean) => void }>(null)
  const layer = Object.assign(new Element(), { querySelectorAll: () => [] })
  const keep = new Element()
  const trigger = new Element()
  const queried: string[] = []
  const root = {
    querySelector: (selector: string) => {
      queried.push(selector)
      return keep
    },
  }
  const dirty = {
    values: { name: 'Edited' },
    initialValues: { name: 'Original' },
    checks: {},
    initialChecks: {},
  }
  const drafts = store(dirty)
  // An answer that is already known, or `pending` when the runtime would wait for one.
  const settled = (answer: Promise<boolean>) => Promise.race([answer, Promise.resolve('pending')])
  const { ask, mayDiscard } = new Function(
    'HTMLElement',
    'HTMLInputElement',
    'document',
    'requestAnimationFrame',
    'asking',
    'layers',
    'page',
    'releaseInert',
    'root',
    'inertOutside',
    'ASK_LAYER',
    'keepDrafts',
    'dialog',
    'topLayer',
    'dialogDrafts',
    'recordDrafts',
    'recordDiscardAccepted',
    'definition',
    't',
    `${code}; return { ask, mayDiscard }`,
  )(
    Element,
    Element,
    { activeElement: trigger },
    (callback: () => void) => callback(),
    asking,
    () => [layer],
    null,
    null,
    root,
    () => () => undefined,
    '[data-record-ask]',
    () => undefined,
    () => null,
    () => layer,
    drafts,
    drafts,
    recordDiscardAccepted,
    { dialogs: {} },
    (key: string) => key,
  )
  // A dirty draft asks; the question is the shared one and the safe answer has focus.
  const declined = mayDiscard(layer)
  const question = asking()!
  assert.equal(question.title, 'recordModal.unsaved')
  assert.equal(question.confirmLabel, 'recordModal.discard')
  assert.equal(layer.inert, true, 'the record under the question is out of reach')
  assert.deepEqual(queried, ['[data-record-ask] [data-client-modal-close] button'])
  assert.equal(keep.focused, 1)
  // A second question while one is open is declined rather than stacked.
  assert.equal(await settled(ask({ title: 'Other' })), false)
  question.settle(false)
  question.settle(true)
  assert.equal(await declined, false, 'only the first answer counts')
  assert.equal(asking(), null)
  assert.equal(layer.inert, false, 'the record is back in reach')
  assert.equal(trigger.focused, 1, 'declining returns focus to where the question was asked')
  const accepted = mayDiscard(layer)
  // A stale answer to an earlier question never dismisses the one on screen.
  question.settle(true)
  assert.notEqual(asking(), null, 'the open question stays until it is answered')
  asking()!.settle(true)
  assert.equal(await accepted, true)
  assert.equal(trigger.focused, 1, 'accepting leaves focus to what happens next')
  // Nothing typed: nothing to ask.
  drafts.set({ ...dirty, values: { name: 'Original' } })
  assert.equal(await settled(mayDiscard(layer)), true)
  assert.equal(asking(), null)
  // The question's layer is a modal layer for keys, never a record layer.
  assert.match(runtime, /\(layer\) => !layer\.closest\(ASK_LAYER\) && recordOwnsLayer\(layer, root\)/u)
  assert.match(runtime, /if \(question\) question\.settle\(false\)\s*else void close\(\)/u)
  assert.match(runtime, /button\[value="\$\{RECORD_ASK_CONFIRM\}"\]/u)
  assert.match(runtime, /question\.settle\(Boolean\(confirmed\)\)/u)
  assert.equal(runtime.match(/\{askLayer\(\)\}/gu)?.length, runtime.match(/\{dialogLayer\(\)\}/gu)?.length)
  assert.equal(RECORD_ASK_CONFIRM, 'record-ask-confirm')
})

test('record modal: a record wears its state beside the title, inside the head', () => {
  const html = renderToString(
    ModalSheet({
      id: 'sheet',
      mode: 'client',
      title: 'Qualified',
      status: 'Đang dùng',
      closeLabel: 'Đóng',
      body: 'nội dung',
    }),
  )
  const head = html.slice(html.indexOf('data-ui="modal-head"'), html.indexOf('data-ui="modal-body"'))
  // In the head, so it stays put while the body scrolls, and on the title's own
  // row rather than above the form where it reads as part of the record.
  assert.match(head, /data-ui="modal-title-row"[\s\S]*?Qualified[\s\S]*?Đang dùng/u)
  assert.doesNotMatch(html.slice(html.indexOf('data-ui="modal-body"')), /Đang dùng/u)
  // A record with no state to report leaves the row to the title.
  const plain = renderToString(
    ModalSheet({ id: 'sheet', mode: 'client', title: 'Qualified', closeLabel: 'Đóng', body: '' }),
  )
  assert.match(plain, /data-ui="modal-title-row"/u)
})

test('record modal: unsaved fields on another tab survive remounts and reverting clears the guard', async () => {
  const { recordDraftHasChanges } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const record = {
    values: { name: 'Edited', body: '' },
    initialValues: { name: 'Saved', body: '' },
    checks: { 'tags\u0000one': false },
    initialChecks: { 'tags\u0000one': true },
  }
  assert.equal(recordDraftHasChanges(record), true)
  // Capturing an untouched dialog must not clear the underlying record's guard.
  const dialog = { values: { reason: '' }, initialValues: { reason: '' }, checks: {}, initialChecks: {} }
  assert.equal(recordDraftHasChanges(dialog), false)
  assert.equal(recordDraftHasChanges(record), true)
  record.values.name = 'Saved'
  assert.equal(recordDraftHasChanges(record), true, 'unchecked options are also unsaved edits')
  record.checks['tags\u0000one'] = true
  assert.equal(recordDraftHasChanges(record), false)
})

test('record modal: route contexts preserve authorization failures and abort signals, reject external origins', async (t) => {
  const { readRecordContextRoute } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', {
    value: new URL('https://care.test/admin/crm/followups'),
    configurable: true,
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'location', original)
    else Reflect.deleteProperty(globalThis, 'location')
  })
  const controller = new AbortController()
  const fetcher = t.mock.method(
    globalThis,
    'fetch',
    async (input: string | URL | Request, init?: RequestInit) => {
      assert.equal(input, 'https://care.test/_care/context?id=one')
      assert.equal(init?.credentials, 'same-origin')
      assert.equal(init?.signal, controller.signal)
      return new Response(JSON.stringify({ data: { id: 'one' } }), { status: 200 })
    },
  )
  assert.deepEqual(await readRecordContextRoute('/_care/context?id=one', controller.signal), {
    ok: true,
    value: { data: { id: 'one' } },
  })
  await assert.rejects(readRecordContextRoute('https://external.test/context'), /same-origin/)
  assert.equal(fetcher.mock.callCount(), 1)
  fetcher.mock.mockImplementation(async () => new Response(null, { status: 403 }))
  assert.deepEqual(await readRecordContextRoute('/private'), {
    ok: false,
    issues: [],
    message: null,
    status: 403,
  })
})

test('record modal: public forms associate fixed-footer submitters and retain command fields', async () => {
  const { RecordFieldForm } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const { Button } = await import('faifo-design')
  const html = await renderToString(
    ModalSheet({
      id: 'nested',
      title: 'Milestone',
      mode: 'client',
      closeLabel: 'Close',
      body: RecordFieldForm({
        kind: 'care.program',
        id: 'milestone-form',
        hidden: { __command: 'saveMilestone', id: 'one' },
        fields: [{ id: 'title', name: 'title', label: 'Title', required: true }],
      }),
      actions: Button({ type: 'submit', form: 'milestone-form', label: 'Save' }),
    }),
  )
  assert.match(html, /id="milestone-form"/)
  assert.match(html, /name="__command" value="saveMilestone"/)
  assert.match(html, /form="milestone-form"/)
  assert.ok(html.indexOf('form="milestone-form"') > html.indexOf('</form>'))
})

test('record modal: action forms opt out of field container sizing in fixed footers', () => {
  const css = readFileSync('node_modules/faifo-design/dist/patterns/record-form/styles.css', 'utf8')
  const actionRule = css.match(/\[data-ui="record-form"\]\[data-layout="actions"\]\s*\{([^}]+)\}/u)?.[1] ?? ''
  assert.match(actionRule, /container-type:\s*normal/u)
  assert.match(actionRule, /flex:\s*0 0 auto/u)
})

test('record modal: a server failure never shows the server text to the user', async (t) => {
  const answer = (status: number, body: unknown) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(body), { status }))
  }
  answer(500, { code: 'E_INTERNAL', message: '"x.fn" attempted write on x.Model but declares effects []' })
  const failed = await callRecordFunction('x.fn', {})
  assert.equal(failed.ok, false)
  assert.equal(failed.ok ? null : failed.message, null, 'the modal falls back to its own words')

  t.mock.restoreAll()
  answer(400, { code: 'E_EXPECTED', message: 'Số điện thoại đã có người dùng' })
  const refused = await callRecordFunction('x.fn', {})
  assert.equal(refused.ok ? null : refused.message, 'Số điện thoại đã có người dùng')
})

test('record modal: command routes reject external destinations and preserve refusal fields', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (path: unknown, init: RequestInit) => {
    calls++
    assert.equal(path, '/admin/identity/command')
    assert.equal(init.credentials, 'same-origin')
    assert.equal((init.headers as Record<string, string>)['idempotency-key'], 'intent')
    return Response.json({
      ok: true,
      value: { ok: false, errors: [{ field: 'email', code: 'unavailable' }] },
    })
  })
  for (const path of ['https://evil.test/x', '//evil.test/x', '/\\evil.test/x'])
    await assert.rejects(callRecordRoute(path, {}), /same-origin/)
  assert.equal(calls, 0)
  const result = await callRecordRoute('/admin/identity/command', {}, { idempotencyKey: 'intent' })
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.issues[0].field, 'email')
})

test('record modal: a refusal that may mean the record moved reads it again and keeps what was typed', () => {
  const start = runtime.indexOf('        if (!result.ok) {')
  const refused = runtime.slice(start, runtime.indexOf('        if (command.preview) {', start))
  assert.match(
    refused,
    /if \(command\.refreshOnRefusal\) await load\(current\.id, true\)/u,
    'a quiet read: the frame stays on screen, no loading state',
  )
  assert.doesNotMatch(
    refused,
    /dialogDrafts\.set|recordDrafts\.set|issues\.set\((?:\[\]|NO_ISSUES)\)/u,
    'typed values and guidance stay',
  )
  // The new read replaces hidden stamps because a draft never holds one.
  assert.match(runtime, /if \(control\.type === 'file' \|\| control\.type === 'hidden'\) continue/u)
})

test('record modal: unknown refusal codes use a translated fallback without hiding known field guidance', () => {
  const labels = { 'recordModal.saveFailed': 'Không thể lưu thay đổi.' }
  assert.equal(resolveRecordLabel('E_PROVIDER_UNAVAILABLE', { labels }), labels['recordModal.saveFailed'])
  assert.equal(
    resolveRecordLabel('E_ROLE_NOT_ASSIGNABLE', {
      labels,
      messages: { E_ROLE_NOT_ASSIGNABLE: 'Chọn lại vai trò.' },
    }),
    'Chọn lại vai trò.',
  )
})

test('record modal: a refusal code no source translates never reaches the reader', () => {
  const labels = {
    'recordModal.saveFailed': 'Không thể lưu thay đổi.',
    'users.emailTaken': 'Email đã có người dùng.',
  }
  for (const code of ['unknown', 'self_change_forbidden', 'E_PROVIDER_UNAVAILABLE'])
    assert.equal(resolveRecordIssue(code, { labels }), labels['recordModal.saveFailed'], code)
  assert.equal(resolveRecordIssue('users.emailTaken', { labels }), 'Email đã có người dùng.')
  assert.equal(
    resolveRecordIssue('unavailable', { messages: { unavailable: 'Email này không dùng được.' } }),
    'Email này không dùng được.',
  )
  assert.equal(resolveRecordIssue('unknown', {}), RECORD_LABELS['recordModal.saveFailed'])
})

test('record modal: public dropzone forms submit selected files through the upload runtime', () => {
  const source = readFileSync('packages/ketsuite/src/ui/client/record-form.tsx', 'utf8')
  assert.match(source, /dropzone\?: boolean/u)
  assert.match(source, /data-record-dropzone=\{props\.dropzone \? '' : null\}/u)
  assert.match(runtime, /control\.form\?\.hasAttribute\('data-record-dropzone'\)/u)
  assert.match(runtime, /control\.form\?\.requestSubmit\(\)/u)
})

test('record modal: a pending dialog deep link is cleared by normal navigation and close', () => {
  const href = recordModalHref('/admin/crm/tickets?owner=me', {
    kind: 'customer_care.ticket',
    id: 't1',
    tab: 'handle',
    dialog: 'move-progress',
  })
  assert.deepEqual(readRecordModalTarget(href), {
    kind: 'customer_care.ticket',
    id: 't1',
    tab: 'handle',
    dialog: 'move-progress',
  })
  assert.equal(recordModalClosedHref(href), '/admin/crm/tickets?owner=me')
  assert.doesNotMatch(recordModalHref(href, { kind: 'customer_care.ticket', id: 't2' }), /recordDialog/)
  assert.match(runtime, /definition\.dialogs\?\.\[pendingEntryDialog\]/u)
  assert.match(runtime, /pendingEntryDialog = null/u)
})

test('record modal: cancelling one inline editor preserves other drafts and their dirty guard', async () => {
  const { resetRecordDraftFields, recordDraftHasChanges } = await import(
    '../packages/ketsuite/src/ui/client/record-runtime.tsx'
  )
  const record = {
    values: { milestone: 'discard', call: 'keep' },
    initialValues: { milestone: 'saved', call: '' },
    checks: { confirmed: true },
    initialChecks: { confirmed: false },
  }
  const cancelled = resetRecordDraftFields(record, ['milestone'])
  assert.equal(cancelled.values.milestone, undefined)
  assert.equal(cancelled.initialValues.milestone, undefined)
  assert.equal(cancelled.values.call, 'keep')
  assert.equal(cancelled.checks.confirmed, true)
  assert.equal(recordDraftHasChanges(cancelled), true)
  assert.equal(record.values.milestone, 'discard', 'draft snapshots stay immutable')
  assert.equal(recordDraftHasChanges(resetRecordDraftFields(cancelled, ['call', 'confirmed'])), false)
})

test('record modal: an inline command consumes line drafts while preserving unsaved header information', async () => {
  const { consumeRecordCommandDrafts, recordDraftHasChanges } = await import(
    '../packages/ketsuite/src/ui/client/record-runtime.tsx'
  )
  const draft = {
    values: { phone: '0900 123 456', productId: 'sku-65', productUomQty: '2' },
    initialValues: { phone: '0901 000 111', productId: '', productUomQty: '1' },
    checks: {},
    initialChecks: {},
  }
  const afterAdd = consumeRecordCommandDrafts(draft, ['productId', 'productUomQty'])
  assert.deepEqual(afterAdd.values, { phone: '0900 123 456' })
  assert.equal(recordDraftHasChanges(afterAdd), true)
  assert.equal(draft.values.productId, 'sku-65')
  assert.deepEqual(consumeRecordCommandDrafts(draft).values, {}, 'legacy commands retain full-reset behavior')
  assert.deepEqual(
    consumeRecordCommandDrafts(draft, []).values,
    draft.values,
    'an explicit empty set consumes nothing',
  )
})

test('record modal: a state select reads its field help and error with the choice', async () => {
  const { recordStateSelectControl } = await import('../packages/ketsuite/src/ui/client/record-form.tsx')
  const options = [
    { value: '', label: 'Choose' },
    { value: 'v1', label: 'Vendor' },
  ]
  const described = renderToString(
    recordStateSelectControl({
      id: 'vendor',
      name: 'vendor',
      state: 'vendor',
      value: 'v1',
      options,
      describedBy: 'vendor-help vendor-error',
    }),
  )
  assert.match(described, /aria-describedby="vendor-help vendor-error"/)
  const plain = renderToString(
    recordStateSelectControl({ id: 'vendor', name: 'vendor', state: 'vendor', value: '', options }),
  )
  assert.doesNotMatch(plain, /aria-describedby/)
})

test('record modal: a section-composed form does not reserve an empty field grid', async () => {
  const { RecordFieldForm } = await import('../packages/ketsuite/src/ui/client/record-form.tsx')
  const html = renderToString(
    RecordFieldForm({ kind: 'test', fields: [], command: 'save', body: <section>Grouped fields</section> }),
  )
  assert.doesNotMatch(html, /data-ui="form-grid"/)
  assert.match(html, /name="__command" value="save"/)
  assert.match(html.replace(/<!--.*?-->/g, ''), /<section>Grouped fields<\/section>/)
  const withFields = renderToString(
    RecordFieldForm({ kind: 'test', fields: [{ id: 'name', name: 'name', label: 'Name' }] }),
  )
  assert.match(withFields, /data-ui="form-grid"/)
  assert.match(withFields, /data-layout="inline"/)
  assert.match(withFields, /for="name"/)
})

test('record modal: child view state is isolated and cleared with its draft lifecycle', () => {
  assert.match(runtime, /scope === 'dialog' \? dialogViewState\(\)\[key\] : undefined/u)
  assert.equal(
    (runtime.match(/const stateStore = dialog\(\) \? dialogViewState : viewState/gu) ?? []).length,
    3,
    'a state control, a cancelled editor and a chosen file each write to the layer they sit in',
  )
  const resets = [...runtime.matchAll(/dialogDrafts\.set\(emptyDraftState\(\)\)/gu)]
  assert.ok(resets.length > 0)
  for (const reset of resets)
    assert.match(runtime.slice(reset.index, reset.index + 120), /dialogViewState\.set\(EMPTY_VIEW_STATE\)/u)
})

test('record page: the server renders the RecordPage loading state the client adopts', () => {
  const props = {
    id: 'tpl',
    title: 'Áo thun',
    loading: 'Đang tải…',
    back: '/admin/product/templates?lang=vi',
    width: 'wide',
  }
  const island = defineRecordPageIsland({ kind: 'product.template', client: 'p.mjs', export: 'templatePage' })
  assert.deepEqual(island.key, ['id'])
  const controller = island.view(props) as { view: () => ReturnType<typeof recordPageLoading> }
  const html = renderToString(controller.view())
  assert.equal(
    html,
    renderToString(recordPageLoading(props)),
    'server and first client render are the same markup',
  )
  assert.match(html, /data-ui="record-page"/u)
  assert.match(html, /Áo thun/u)
  assert.match(html, /Đang tải…/u)
  assert.throws(
    () => defineRecordPageIsland({ kind: 'Product', client: 'p.mjs', export: 'x' }),
    /invalid record kind/u,
  )
})

test('record page: supporting facts stay in an accessible rail before stacked work', () => {
  const markup = renderToString(
    recordPageFrame({
      title: 'Shipping case',
      body: 'Work history',
      aside: 'Customer and SLA',
      asideLabel: 'Case facts',
    }),
  )
  assert.match(markup, /data-ui="record-page-aside"/u)
  assert.match(markup, /aria-label="Case facts"/u)
  assert.match(markup, /data-aside-stacked="before"/u)
  assert.match(markup, /Work history/u)
  assert.match(markup, /Customer and SLA/u)
  // Reference facts may follow the record instead; the definition chooses, both page kinds honour it.
  const after = renderToString(
    recordPageFrame({ title: 'Invoice', body: 'Lines', aside: 'Totals', asideWhenStacked: 'after' }),
  )
  assert.doesNotMatch(after, /data-aside-stacked/u)
  assert.ok(after.indexOf('Lines') < after.indexOf('Totals'), 'the rail follows the record')
  assert.match(runtime, /asideWhenStacked: definition\.pageAsideWhenStacked \?\? 'before'/u)
  assert.match(runtime, /asideWhenStacked: definition\.pageAsideWhenStacked,/u)
})

test('record page: the record runtime renders a page that leaves for its collection and owns no history', () => {
  // One controller serves both presentations; a page is not a layer.
  assert.match(runtime, /export const createRecordPage =/u)
  assert.match(runtime, /: page\s*\? `\[data-ui="record-page"\], \$\{MODAL_LAYER\}`\s*: MODAL_LAYER/u)
  assert.match(runtime, /if \(page\) return pageView\(page\)/u)
  // Closing a page (Close, a delete that closes) leaves through the shell's link handling.
  const hide = runtime.slice(runtime.indexOf('const hide = ('), runtime.indexOf('const close = async ('))
  assert.match(hide, /if \(page && how !== 'none'\) \{\s*leave\(\)\s*return/u)
  // Nothing outside the page turns inert and focus is not forced into it.
  const show = runtime.slice(runtime.indexOf('const show = ('), runtime.indexOf('const hide = ('))
  assert.ok(show.indexOf('if (page) {') < show.indexOf('releaseInert = inertOutside(root)'))
  // Back and forward are the shell's on a page.
  assert.match(runtime, /'ket:popstate',\s*\(event\) => \{\s*\/\/[^\n]*\n\s*if \(page\) return/u)
  assert.match(runtime, /'ket:navigation-complete',\s*\(\) => \{\s*if \(page\) return/u)
  // A page re-reads its own context; the shell has no collection behind it to refresh.
  assert.match(runtime, /\.\.\.\(page \? \{ page: true \} : \{\}\)/u)
  const refresh = readFileSync('packages/ketsuite/src/ui/client/table-selection-view.tsx', 'utf8')
  assert.match(refresh, /detail\?\.page\) return/u)
})

// ── Record pages ──────────────────────────────────────────────────────────────

test('record page: the server writes the frame the browser adopts, titled and on its trail', () => {
  const props = {
    id: 'u-1',
    title: 'Minh Trang',
    loadingLabel: 'Đang tải…',
    trail: [
      { label: 'Hệ thống' },
      { label: 'Người dùng', href: '/admin/users?q=tr' },
      { label: 'Minh Trang' },
    ],
    trailLabel: 'Người dùng',
    envelope: { data: {}, messages: {} },
  }
  const html = renderToString(recordPageShell(props))
  assert.match(html, /^<div data-record-layer="page">(?:<!--k\[-->)*<section data-ui="record-page"/u)
  assert.match(html, /data-width="default"/u, 'an administrative profile is a bounded column')
  assert.match(
    html,
    /data-variant="operational"/u,
    'it sits in the operational shell like every other record screen',
  )
  assert.match(
    html,
    /data-variant="operational"/u,
    'it sits in the operational shell like every other record screen',
  )
  assert.match(html, /<nav data-ui="breadcrumbs"[^>]*aria-label="Người dùng"/u)
  assert.match(html, /href="\/admin\/users\?q=tr"/u, 'the way back keeps the collection as it was left')
  assert.match(html, /Minh Trang/u)
  assert.match(html, /Đang tải…/u)
  // The record data rides in the island props, never in the frame itself.
  assert.doesNotMatch(html, /messages/u)

  const island = defineRecordPageIsland({ kind: 'user.user', client: 'user-modal.mjs', export: 'userPage' })
  assert.deepEqual(Object.keys(island.props ?? {}), [
    'id',
    'title',
    'loadingLabel',
    'loading',
    'back',
    'tab',
    'dialog',
    'width',
    'trail',
    'trailLabel',
    'envelope',
  ])
  assert.deepEqual(island.key, ['id'])
  const view = island.view(props)
  assert.equal(renderToString((typeof view === 'function' ? view : view.view)()), html)
  assert.throws(() => defineRecordPageIsland({ kind: 'Bad Kind', client: 'x.mjs', export: 'x' }), TypeError)
})

test('record page: the runtime keeps a page a page — no history, no fence, no close', () => {
  // Hydration adopts exactly the server frame before the record is drawn.
  assert.match(runtime, /if \(!adopted\(\)\) return recordPageShell\(pageProps!\)/u)
  assert.match(runtime, /if \(serverPage\) \{\s*adopted\.set\(true\)/u)
  // Links naming records, back/forward and the deep link stay with the modal hosts.
  const click = runtime.slice(runtime.indexOf('const inModal = element?.closest(layerSelector)'))
  assert.match(click.slice(0, click.indexOf('const href = openerHref(element)')), /if \(serverPage\) return/u)
  const mount = runtime.slice(runtime.indexOf('mount: ({ root: host, lifetime })'))
  assert.ok(
    mount.indexOf('if (serverPage) {') < mount.indexOf("'ket:popstate'"),
    'a page returns before it listens to history',
  )
  // The rest of the document is fenced off only while a dialog is over the page.
  const show = runtime.slice(runtime.indexOf('const show = ('), runtime.indexOf('const hide = ('))
  assert.ok(show.indexOf('if (page) {') < show.indexOf('releaseInert = inertOutside(root)'))
  assert.match(
    runtime,
    /if \(currentLayers\.length > 1\) \{\s*if \(root && !releaseInert\) releaseInert = inertOutside\(root\)/u,
  )
  // Closing a dialog leaves the address alone; the page itself never closes.
  assert.match(runtime, /if \(current && !serverPage\)\s*history\.replaceState/u)
  assert.match(
    runtime,
    /if \(serverPage\) return\s*const current = open\(\)\s*if \(!\(await mayDiscard\(recordLayer\(\)\)\) \|\| open\(\) !== current\) return/u,
  )
  // What would close the modal closes the dialog and reads the record again in place.
  assert.match(runtime, /serverPage &&[\s\S]{0,200}declared === 'close'[\s\S]{0,200}\? \{ dialog: null \}/u)
})

test('record panel: adopts its SSR loading frame without creating another page or form', () => {
  const props = { id: 'current', title: 'Shipping policy', loading: 'Loading' }
  const panel = createRecordPanel({
    kind: 'test.policy',
    title: () => props.title,
    context: { fn: 'test.context' },
  })(props)
  const initial = renderToString(panel.view())
  assert.equal(initial, renderToString(recordPanelLoading(props)))
  assert.match(initial, /data-record-layer="panel"/)
  assert.doesNotMatch(initial, /data-ui="record-page"|<h1|<form|role="dialog"/)
  const ready = renderToString(
    recordPanelFrame({ body: 'Policy fields', actions: 'Save', aside: 'Policy behavior' }),
  )
  assert.match(ready, /Save[\s\S]*Policy fields[\s\S]*Policy behavior/)
  assert.doesNotMatch(ready, /data-ui="record-page"|<h1|<form/)
})

test('record page: both client-read and route-context factories adopt their server frame', () => {
  const definition = {
    kind: 'test.record',
    title: () => 'Record',
    context: { fn: 'test.context' },
  }
  const clientProps = {
    id: 'new',
    title: 'Create',
    loading: 'Loading',
    back: '/admin/records',
    width: 'wide',
  }
  const client = createRecordPage(definition, { path: (id) => `/admin/records/${id}` })({
    ...clientProps,
    envelope: { data: { name: 'Destination' }, messages: {} },
  })
  assert.equal(renderToString(client.view()), renderToString(recordPageLoading(clientProps)))
  const routeProps = {
    id: 'r-1',
    title: 'Record',
    loadingLabel: 'Loading',
    trail: [{ label: 'Records', href: '/admin/records' }],
    envelope: { data: { name: 'Record' }, messages: {} },
  }
  for (const factory of [
    createRecordPage(definition),
    createRecordModal(definition, { presentation: 'page' }),
  ]) {
    const page = factory(routeProps)
    assert.equal(renderToString(page.view()), renderToString(recordPageShell(routeProps)))
  }
})

test('record page: a rename shows on the trail as on the heading', () => {
  const trail = [
    { label: 'Users', href: '/admin/users?q=An' },
    { label: 'Nguyễn An', href: null },
  ]
  assert.deepEqual(renamedTrail(trail, 'Nguyễn An', 'Nguyễn An Bình'), [
    { label: 'Users', href: '/admin/users?q=An' },
    { label: 'Nguyễn An Bình', href: null },
  ])
  // Only the record's own step follows it: a linked step, or a last step that is not the record, stays.
  const collection = [{ label: 'Nguyễn An', href: '/admin/users' }]
  assert.deepEqual(renamedTrail(collection, 'Nguyễn An', 'Nguyễn An Bình'), collection)
  const elsewhere = [{ label: 'Users', href: '/admin/users' }, { label: 'Profile' }]
  assert.deepEqual(renamedTrail(elsewhere, 'Nguyễn An', 'Nguyễn An Bình'), elsewhere)
  assert.equal(renamedTrail(null, 'a', 'b'), undefined)
  // Both kinds of page draw the trail from the record they have read, and the server's until they have one; a
  // route-context page retitles the tab only where the server titled it with the record.
  assert.match(
    runtime,
    /context \? renamedTrail\(mode\.props\.trail, mode\.props\.title, title\) : mode\.props\.trail/u,
  )
  assert.match(
    runtime,
    /trail: context \? renamedTrail\(pageProps!\.trail, pageProps!\.title, title\) : pageProps!\.trail/u,
  )
  assert.match(
    runtime,
    /if \(document\.title === was\) queueMicrotask\(\(\) => \(document\.title = title\)\)/u,
  )
})

test('record page: Back guards client-read drafts and returns; route-context profiles stay open', async () => {
  const close = runtime.slice(runtime.indexOf('const close = async ('), runtime.indexOf('const run = async'))
  const tail = close.slice(close.indexOf('// Route-context pages'), close.lastIndexOf('}'))
  const AsyncFunction = (async () => undefined).constructor as FunctionConstructor
  const run = new AsyncFunction('serverPage', 'mayDiscard', 'recordLayer', 'hide', 'open', tail)
  const calls: string[] = []
  const layer = {}
  const current = { id: 'r-1' }
  let opened: unknown = current
  const invoke = (serverPage: boolean, discard: boolean) =>
    run(
      serverPage,
      async (value: unknown) => {
        assert.equal(value, layer)
        calls.push('guard')
        return discard
      },
      () => layer,
      (how: string) => calls.push(how),
      () => opened,
    )
  await invoke(false, true)
  assert.deepEqual(calls, ['guard', 'history'])
  calls.length = 0
  await invoke(false, false)
  assert.deepEqual(calls, ['guard'], 'canceling discard keeps the client-read page')
  calls.length = 0
  // A record that changed while the question was open is not the one to close.
  const later = run(
    false,
    async () => {
      opened = { id: 'r-2' }
      return true
    },
    () => layer,
    (how: string) => calls.push(how),
    () => opened,
  )
  await later
  assert.deepEqual(calls, [], 'the answer applies only to the record it was asked about')
  opened = current
  await invoke(true, true)
  assert.deepEqual(calls, [], 'a route-context profile has no close action')
  assert.match(runtime, /\(!serverPage \|\| inModal\.matches\('\[data-ui="modal-layer"\]'\)\)/u)
})

test('record page: compound date/time has one draft and an untouched dialog closes cleanly', async () => {
  const { transform } = await import('esbuild')
  const source = runtime.slice(
    runtime.indexOf('const keepDrafts = ('),
    runtime.indexOf('const keepAllDrafts = ('),
  )
  const { code } = await transform(source, { loader: 'ts', target: 'es2022' })
  const empty = () => ({ values: {}, checks: {}, initialValues: {}, initialChecks: {} })
  let state: ReturnType<typeof empty> = empty()
  const store = Object.assign(() => state, {
    set: (next: typeof state) => {
      state = next
    },
  })
  class Input {
    disabled = false
    type = 'hidden'
    name: string
    value: string
    defaultValue: string
    picker: unknown
    constructor(name: string, value: string, defaultValue: string, picker: unknown = null) {
      this.name = name
      this.value = value
      this.defaultValue = defaultValue
      this.picker = picker
    }
    closest() {
      return this.picker
    }
    matches() {
      return true
    }
  }
  class Select {}
  const day = new Input('', '2026-10-09', '2026-10-09')
  const time = new Input('', '10:00', '10:00')
  day.type = 'date'
  time.type = 'time'
  const picker = { querySelector: (selector: string) => (selector.includes('date') ? day : time) }
  const canonical = new Input('nextContactAt', '2026-10-09T10:00', '2026-10-09T10:00', picker)
  const layer = { querySelectorAll: () => [canonical, day, time] }
  const capture = new Function(
    'HTMLInputElement',
    'HTMLSelectElement',
    'dialogDrafts',
    'recordDrafts',
    'RECORD_COMMAND_FIELD',
    `${code}; return keepDrafts`,
  )(Input, Select, store, store, '__command')
  const { recordDraftHasChanges } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  capture(layer, 'dialog')
  assert.deepEqual(state.values, { nextContactAt: '2026-10-09T10:00' })
  assert.equal(recordDraftHasChanges(state), false, 'opening the populated form is not an edit')
  time.value = '11:30'
  canonical.value = canonical.defaultValue = '2026-10-09T11:30'
  capture(layer, 'dialog')
  assert.equal(recordDraftHasChanges(state), true, 'changing only the clock still needs the discard guard')
  state = empty()
  capture(layer, 'dialog')
  assert.equal(
    recordDraftHasChanges(state),
    true,
    'helper defaults retain the initial value even before the first snapshot',
  )
  time.value = '10:00'
  canonical.value = '2026-10-09T10:00'
  capture(layer, 'dialog')
  assert.equal(recordDraftHasChanges(state), false, 'restoring the original time clears the dirty state')
})

test('record page: a link naming a dialog of the same record opens it as its trigger would', () => {
  const start = runtime.indexOf('if (current?.id === target.id) {\n              if ((target.tab')
  const branch = runtime.slice(
    start,
    runtime.indexOf("show(target.id, target.tab ?? null, 'push', undefined, target.dialog)", start),
  )
  assert.ok(start > 0 && branch.length > 0, 'the same-record link branch is where it was')
  // An overflow menu's command is a link: it opens the dialog on a new entry, focus inside it.
  assert.match(
    branch,
    /if \(target\.dialog\) \{[\s\S]*?show\(\s*target\.id,\s*target\.tab \?\? null,\s*'push',\s*\(\) => null,\s*target\.dialog,\s*dialogId \? \{ id: dialogId \} : \{\},\s*\)\s*return/u,
  )
  // Closing returns focus to the menu's button, since the link's disclosure has closed.
  assert.match(
    branch,
    /dialogReturnFocus =\s*opener\?\.closest\('details'\)\?\.querySelector<HTMLElement>\(':scope > summary'\) \?\? opener/u,
  )
  // A tab alone still replaces the entry and focuses the tab.
  assert.match(
    branch,
    /'replace',\s*\(\) =>\s*recordLayer\(\)\?\.querySelector<HTMLElement>\('\[data-ui="tab"\]\[data-active="true"\]'\)/u,
  )
})

test('record modal: a link may open a dialog for one item, so a row can be its editor', async () => {
  const { recordDialogHref } = await import('../packages/ketsuite/src/ui/client/record-form.tsx')
  const context = { tab: 'stock', href: (tab: string) => `/admin/products/tpl-1?tab=${tab}&dialogId=old` }
  assert.equal(
    recordDialogHref(context, 'editVariant', 'v 50'),
    '/admin/products/tpl-1?tab=stock&dialogId=v+50&dialog=editVariant',
  )
  assert.equal(recordDialogHref(context, 'addImage'), '/admin/products/tpl-1?tab=stock&dialog=addImage')
  // A link to the tab already open stays with the record even when its definition
  // declares no such tab (the product page's route names `general`); otherwise the
  // shell would fetch the page again and the dialog would never open.
  assert.match(
    runtime,
    /tab &&\s*current &&\s*tab !== current\.tab &&\s*data !== undefined &&\s*!visibleTabs/u,
  )
  // The runtime opens it from the clicked URL, not from the address bar it is leaving.
  assert.match(runtime, /const dialogId = url\.searchParams\.get\('dialogId'\)/u)
  assert.match(runtime, /params:\s*entryParams \?\?/u)
  assert.match(
    runtime,
    /if \(entryDialog && entryParams\?\.id\) entryHref\.searchParams\.set\('dialogId', entryParams\.id\)/u,
  )
  // A dialog a link opens starts clean, as one a button opens does: the "Saved" or refusal
  // of the command before it belongs to that command, not to this dialog.
  assert.match(
    runtime,
    /if \(sameRecord && entryDialog && definition\.dialogs\?\.\[entryDialog\]\) \{\s*keepAllDrafts\(\)\s*dialogDrafts\.set\(emptyDraftState\(\)\)\s*dialogViewState\.set\(EMPTY_VIEW_STATE\)\s*\/\/[^\n]*\s*issues\.set\(NO_ISSUES\)\s*outcome\.set\(null\)\s*saved\.set\(false\)\s*dialog\.set\(/u,
  )
})

test('record modal: a chosen picture previews from an object URL the runtime revokes', () => {
  assert.match(runtime, /\[key\]: src, \[`\$\{key\}:name`\]: src \? file!\.name : ''/u)
  assert.match(runtime, /file\?\.type\.startsWith\('image\/'\) \? URL\.createObjectURL\(file\) : ''/u)
  assert.match(runtime, /if \(previous\) \{\s*URL\.revokeObjectURL\(previous\)/u)
  assert.match(runtime, /for \(const src of filePreviews\) URL\.revokeObjectURL\(src\)/u)
})

test('record modal: a relation change retains its selected value when draft capture detaches the old select', async () => {
  const { applyRecordControlState } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const control = { value: 'chosen-property' }
  let selected = ''
  applyRecordControlState(
    control,
    () => {
      control.value = ''
    },
    (value) => {
      selected = value
    },
  )
  assert.equal(selected, 'chosen-property')
})

test('record modal: nested islands retain unchanged contexts and replace the controller host when props change', async () => {
  const { recordIsland } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const host = countingHost(),
    root = host.root()
  const props = signal({ id: 'dependent-type', config: { disabled: true, propertyId: '' } })
  const mounted = mount(host, root, () => recordIsland('backend.relation-select', props()))
  const island = (node: HostNode): HostNode | undefined =>
    node.tag === 'ket-island' ? node : node.children?.map(island).find(Boolean)
  const first = island(root)
  assert.ok(first)
  props.set({ id: 'dependent-type', config: { disabled: true, propertyId: '' } })
  assert.equal(island(root), first)
  props.set({ id: 'dependent-type', config: { disabled: false, propertyId: 'selected' } })
  assert.notEqual(island(root), first)
  assert.equal(JSON.parse(island(root)!.attrs!['data-props']!).config.disabled, false)
  mounted.dispose()
})

test('record modal: request context keeps tenant branch locale and excludes modal and business query fields', async () => {
  const { recordRequestHref } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const current =
    'https://hotel.test/admin/hospitality/rooms?company=hotel&companies=a&companies=b&branch=front&lang=vi&q=guest&record=hospitality.room:one'
  const href = new URL(recordRequestHref('/admin/hospitality/rooms/one/record-context', current))
  assert.equal(href.searchParams.get('company'), 'hotel')
  assert.deepEqual(href.searchParams.getAll('companies'), ['a', 'b'])
  assert.equal(href.searchParams.get('branch'), 'front')
  assert.equal(href.searchParams.get('lang'), 'vi')
  assert.equal(href.searchParams.has('q'), false)
  assert.equal(href.searchParams.has('record'), false)
  assert.equal(
    new URL(recordRequestHref('/context?company=other&lang=en', current)).searchParams.get('company'),
    'other',
  )
  assert.throws(() => recordRequestHref('https://outside.test/context', current), /same-origin/)
})

test('record modal: route context forwards only declared parent and pagination keys with execution scope', async () => {
  const { recordContextRequestHref } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const current =
    'https://hotel.test/admin/hospitality/properties/one?company=hotel&branch=front&lang=vi&property=one&building=tower&itemsPage=3&q=guest&record=hospitality.fee:new'
  const target = new URL(recordContextRequestHref('/context', current, ['property', 'building', 'itemsPage']))
  assert.equal(target.searchParams.get('company'), 'hotel')
  assert.equal(target.searchParams.get('branch'), 'front')
  assert.equal(target.searchParams.get('lang'), 'vi')
  assert.equal(target.searchParams.get('property'), 'one')
  assert.equal(target.searchParams.get('building'), 'tower')
  assert.equal(target.searchParams.get('itemsPage'), '3')
  assert.equal(target.searchParams.has('q'), false)
  assert.equal(target.searchParams.has('record'), false)
  assert.equal(
    new URL(recordContextRequestHref('/context?property=two', current, ['property'])).searchParams.get(
      'property',
    ),
    'two',
  )
  assert.throws(
    () => recordContextRequestHref('https://external.test/context', current, ['property']),
    /same-origin/,
  )
})

test('record modal: a pending close owns only its collection return and preserves filter and tenant boundaries', async () => {
  const { recordModalReturnMatches } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const expected = 'https://hotel.test/admin/hospitality/rooms?company=hotel&q=201&lang=vi'
  assert.equal(
    recordModalReturnMatches(
      expected,
      'https://hotel.test/admin/hospitality/rooms?lang=vi&q=201&company=hotel',
    ),
    true,
  )
  for (const current of [
    expected.replace('company=hotel', 'company=other'),
    expected.replace('q=201', 'q=202'),
    expected.replace('/rooms?', '/stays?'),
    `${expected}&record=hospitality.room:one`,
    expected.replace('https://hotel.test', 'https://other.test'),
  ])
    assert.equal(recordModalReturnMatches(expected, current), false)
})

test('record modal: a refusal reads in the page language when its key, or a message that is a key, is known', () => {
  const messages = { 'sale.error.quantityPositive': 'Số lượng phải lớn hơn 0.' }
  // A domain sends both: the developer message for API clients, the key for the form.
  assert.equal(
    recordIssueWording(
      { message: 'ordered quantity must be positive', messageKey: 'sale.error.quantityPositive' },
      { messages },
    ),
    'Số lượng phải lớn hơn 0.',
  )
  // An older function puts the key itself in the message.
  assert.equal(
    recordIssueWording({ message: 'sale.error.quantityPositive', messageKey: undefined }, { messages }),
    'Số lượng phải lớn hơn 0.',
  )
  // Nothing known: the caller falls back to the message as sent.
  assert.equal(recordIssueWording({ message: 'ordered quantity must be positive' }, { messages }), null)
  assert.equal(recordIssueWording({ message: 'constructor' }, { messages }), null)
})

test('record modal: domain refusal message keys retain field identity and resolve localized repair text', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      ok: true,
      value: {
        ok: false,
        errors: [
          {
            field: 'taxExemptReason',
            code: 'tax_exempt_reason',
            messageKey: 'hospitality_billing.validation.tax_exempt_reason',
          },
        ],
      },
    }),
  )
  const result = await callRecordFunction('hospitality_billing.saveChargeRule', {})
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.issues[0]?.field, 'taxExemptReason')
  assert.equal(result.issues[0]?.messageKey, 'hospitality_billing.validation.tax_exempt_reason')
  assert.equal(
    resolveRecordIssue(result.issues[0]!.messageKey!, {
      messages: { 'hospitality_billing.validation.tax_exempt_reason': 'Ghi lý do từ 3 đến 2.000 ký tự.' },
    }),
    'Ghi lý do từ 3 đến 2.000 ký tự.',
  )
  assert.equal(resolveRecordIssue('unknown.validation.private', {}), RECORD_LABELS['recordModal.saveFailed'])
})

test('record page: Hospitality dialogs and reload preserve tenant branches and declared history pages', async () => {
  const { recordClientPageHref } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const current =
    'https://hotel.test/admin/hospitality/reservations/one?company=hotel&companies=a&companies=b&branch=front&branches=x&branches=y&lang=vi&historyPage=2&assignmentPage=3&returnTo=%2Fadmin%2Fhospitality%2Ffront-desk&q=guest'
  const keys = ['historyPage', 'assignmentPage', 'returnTo']
  const opened = new URL(
    recordClientPageHref('/admin/hospitality/reservations/one', current, null, 'amend', keys),
    current,
  )
  assert.equal(opened.searchParams.get('company'), 'hotel')
  assert.deepEqual(opened.searchParams.getAll('companies'), ['a', 'b'])
  assert.deepEqual(opened.searchParams.getAll('branches'), ['x', 'y'])
  assert.equal(opened.searchParams.get('branch'), 'front')
  assert.equal(opened.searchParams.get('lang'), 'vi')
  assert.equal(opened.searchParams.get('historyPage'), '2')
  assert.equal(opened.searchParams.get('assignmentPage'), '3')
  assert.equal(opened.searchParams.get('returnTo'), '/admin/hospitality/front-desk')
  assert.equal(opened.searchParams.get('dialog'), 'amend')
  assert.equal(opened.searchParams.has('q'), false)
  const closed = new URL(
    recordClientPageHref('/admin/hospitality/reservations/one', opened.href, null, null, keys),
    current,
  )
  assert.equal(closed.searchParams.get('company'), 'hotel')
  assert.equal(closed.searchParams.get('historyPage'), '2')
  assert.equal(closed.searchParams.has('dialog'), false)
  assert.throws(() => recordClientPageHref('https://outside.test/record', current, null), /same-origin/)
})

test('record page: a server-rendered destination adopts its requested dialog after fragment navigation', () => {
  const body = /if \(serverPage\) \{\n {10}adopted.set\(true\)([\s\S]*?)\n {10}return\n {8}\}/u.exec(runtime)
  assert.ok(body)
  const execute = new Function(
    'pageProps',
    'definition',
    'dialog',
    'afterRender',
    'status',
    'load',
    'open',
    body[1]!.replace('open()!.id', 'open().id'),
  )
  const events: unknown[] = []
  const invoke = (name: string | null) =>
    execute(
      { dialog: name },
      { dialogs: { hold: {} } },
      { set: (value: unknown) => events.push(value) },
      () => events.push('focused'),
      () => 'ready',
      () => events.push('load'),
      () => ({ id: 'booking' }),
    )
  invoke('hold')
  assert.deepEqual(events, [{ name: 'hold', params: {} }, 'focused'])
  invoke(null)
  invoke('unknown')
  invoke('toString')
  assert.equal(events.length, 2, 'missing, unknown and inherited names never open a step')
})

test('record page: destination dialog props take precedence over the previous fragment URL', () => {
  const expression =
    /show\(\s*page\.props\.id,\s*tab,\s*'none',\s*undefined,\s*(page\.props\.dialog[^\n]+?),?\s*\)\n/u.exec(
      runtime,
    )
  assert.ok(expression)
  const resolve = new Function('page', 'location', `return ${expression[1]}`)
  const location = { href: 'https://hotel.test/admin/hospitality/front-desk?dialog=old' }
  assert.equal(resolve({ props: { dialog: 'hold' } }, location), 'hold')
  assert.equal(resolve({ props: { dialog: '' } }, location), '')
  assert.equal(resolve({ props: {} }, location), 'old')
})

test('record page: same-record links retain an action dialog while changing selected charge context', () => {
  const start = runtime.indexOf('// Switching tab is not discarding:')
  const finish = runtime.indexOf('            }\n            show(', start)
  assert.ok(start >= 0 && finish > start)
  const body = runtime
    .slice(start, finish)
    .replaceAll('querySelector<HTMLElement>', 'querySelector')
    .replaceAll('closest<HTMLElement>', 'closest')
  const execute = new Function(
    'target',
    'recordLayer',
    'keepDrafts',
    'issues',
    'outcome',
    'show',
    "let element = null, dialogReturnFocus = null, url = new URL('https://ket.test/admin/hospitality/folios/folio-1'), NO_ISSUES = [];\n" +
      body,
  )
  const calls: unknown[][] = []
  const show = (...args: unknown[]) => calls.push(args)
  const signal = { set: () => undefined }
  execute(
    { id: 'folio-1', tab: undefined, dialog: 'void' },
    () => null,
    () => undefined,
    signal,
    signal,
    show,
  )
  assert.deepEqual(calls[0]?.slice(0, 3), ['folio-1', null, 'push'])
  assert.equal(calls[0]?.[4], 'void', 'opening a charge action must retain its dialog')
  execute(
    { id: 'folio-1', tab: 'history', dialog: undefined },
    () => null,
    () => undefined,
    signal,
    signal,
    show,
  )
  assert.deepEqual(calls[1]?.slice(0, 3), ['folio-1', 'history', 'replace'])
  assert.equal(calls[1]?.[4], undefined)
})

test('record page: native search submits normally and command submits remain atomic', () => {
  const start = runtime.indexOf("          'submit',")
  const end = runtime.indexOf('          { signal: lifetime },', start)
  const handler = runtime
    .slice(start, end)
    .replace(/^\s*'submit',\s*/u, '')
    .replace(/,\s*$/u, '')
    .replace('(event as SubmitEvent)', 'event')
  class Form {}
  class Submitter {
    name: string
    value: string
    constructor(name: string, value: string) {
      this.name = name
      this.value = value
    }
  }
  class Data {
    get() {
      return null
    }
  }
  const calls: unknown[] = []
  const callback = new Function(
    'HTMLFormElement',
    'HTMLButtonElement',
    'FormData',
    'root',
    'RECORD_COMMAND_FIELD',
    'run',
    'recordFormOwnedByHost',
    `return (${handler})`,
  )(
    Form,
    Submitter,
    Data,
    { contains: () => true },
    '__command',
    (...args: unknown[]) => calls.push(args),
    () => true,
  )
  let prevented = 0
  const event = { target: new Form(), submitter: new Submitter('', ''), preventDefault: () => prevented++ }
  callback(event)
  assert.equal(prevented, 0, 'a native GET search must navigate')
  assert.equal(calls.length, 0)
  callback({ ...event, submitter: new Submitter('__command', 'confirm') })
  assert.equal(prevented, 1)
  assert.equal(calls.length, 1)
  assert.equal((calls[0] as unknown[])[0], 'confirm')
})

test('record page: selected quote context reaches the read before a same-tab click returns', () => {
  const start = runtime.indexOf('            if (changedContext) {')
  const end = runtime.indexOf('            if (current?.id === target.id) {', start)
  const execute = new Function(
    'changedContext',
    'contextQuery',
    'url',
    'previousUrl',
    'keepDrafts',
    'recordLayer',
    'history',
    'current',
    'target',
    'load',
    runtime.slice(start, end),
  )
  const previousUrl = new URL('http://example.test/new?company=a&search=1')
  let recorded = '',
    readUrl = ''
  execute(
    true,
    ['company', 'search', 'ratePlanId'],
    new URL('http://example.test/new?company=a&search=1&ratePlanId=rate-2'),
    previousUrl,
    () => undefined,
    () => null,
    {
      state: {},
      replaceState: (_state: unknown, _title: string, href: string) => {
        recorded = href
      },
    },
    { id: 'new' },
    { id: 'new' },
    () => {
      readUrl = recorded
    },
  )
  assert.equal(new URL(readUrl).searchParams.get('ratePlanId'), 'rate-2')
  assert.equal(new URL(readUrl).searchParams.get('company'), 'a')
})

test('record page: fragment mount adopts destination search context after hydration without reading the previous URL', () => {
  const start = runtime.indexOf('          if (page.props.envelope) {')
  const end = runtime.indexOf('          show(\n            page.props.id,', start)
  assert.ok(start > 0 && end > start)
  const execute = new Function(
    'page',
    'open',
    'envelope',
    'status',
    runtime.slice(start, end).replace(' as RecordContextEnvelope<Data>', ''),
  )
  const received: unknown[] = []
  const next = { data: { query: { adults: 1, search: '1', ratePlanId: 'destination-rate' } } }
  execute(
    { props: { id: 'new', envelope: next } },
    { set: (value: unknown) => received.push(value) },
    { set: (value: unknown) => received.push(value) },
    { set: (value: unknown) => received.push(value) },
  )
  assert.deepEqual(received, [{ id: 'new', tab: '' }, next, 'ready'])
  execute(
    { props: { id: 'new' } },
    { set: () => assert.fail('no preload') },
    { set: () => assert.fail('no preload') },
    { set: () => assert.fail('no preload') },
  )
})

test('record modal: a created record gets its own clean draft baseline under synchronous rendering', async () => {
  const { recordDraftHasChanges } = await import('../packages/ketsuite/src/ui/client/record-runtime.tsx')
  const empty = () => ({
    values: {} as Record<string, string>,
    checks: {},
    initialValues: {} as Record<string, string>,
    initialChecks: {},
  })
  const recordDrafts = signal(empty())
  const envelope = signal<{ title: string; description: string } | null>({ title: 'Deluxe', description: '' })
  // A real signal effect represents the fields registering their initial values.
  const dispose = effect(() => {
    const row = envelope()
    if (!row) return
    const draft = recordDrafts()
    for (const [name, value] of Object.entries(row)) draft.initialValues[name] ??= value
  })
  const start = runtime.indexOf('      if (!sameRecord) {', runtime.indexOf('    const show = ('))
  const end = runtime.indexOf('      if (sameRecord &&', start)
  assert.ok(start > 0 && end > start)
  const bindings = {
    sameRecord: false,
    tallestRecordHeight: 0,
    pendingEntryDialog: null,
    entryDialog: null,
    returnFocus: null,
    opener: {},
    issues: signal([]),
    saved: signal(false),
    recordDrafts,
    dialogDrafts: signal(empty()),
    dialogViewState: signal({}),
    viewState: signal({}),
    outcome: signal(null),
    dialog: signal(null),
    dialogReturnFocus: null,
    envelope,
    emptyDraftState: empty,
    NO_ISSUES: [],
    EMPTY_VIEW_STATE: {},
    id: 'room-type:deluxe:en',
    load: () => {},
  }
  try {
    new Function(...Object.keys(bindings), runtime.slice(start, end))(...Object.values(bindings))
    const saved = { title: 'Deluxe room', description: 'A saved room description.' }
    envelope.set(saved)
    recordDrafts.set({ ...recordDrafts(), values: { ...saved } })
    assert.equal(
      recordDraftHasChanges(recordDrafts()),
      false,
      'saving and opening the new record is not an edit',
    )
    recordDrafts.set({ ...recordDrafts(), values: { ...saved, description: 'Unsaved changes' } })
    assert.equal(recordDraftHasChanges(recordDrafts()), true, 'later edits still require the discard guard')
  } finally {
    dispose()
  }
})

test('record preview: edits preserve drafts and invalidate only the owning form preview', () => {
  const start = runtime.indexOf('        const invalidatePreview = (event: Event): void => {')
  const end = runtime.indexOf("        document.addEventListener('input', invalidatePreview", start)
  assert.ok(start > 0 && end > start)
  const source = runtime.slice(start, end).replace('(event: Event): void', '(event)')
  const execute = new Function(
    'Element',
    'root',
    'recordFormOwnedByHost',
    'outcome',
    'definition',
    'batch',
    'keepAllDrafts',
    'previewPending',
    `let previewRevision = 0; ${source}; return { input: invalidatePreview, revision: () => previewRevision }`,
  )
  const form = {},
    other = {}
  class Control {
    form: object
    constructor(form: object) {
      this.form = form
    }
    closest() {
      return this.form
    }
  }
  let result: { command: string; value: unknown } | null = { command: 'quote', value: 100 }
  let drafts = 0
  const outcome = Object.assign(() => result, {
    set: (value: typeof result) => {
      result = value
    },
  })
  const handler = (pending = false) =>
    execute(
      Control,
      { contains: () => true },
      (candidate: object) => candidate === form,
      outcome,
      { commands: { quote: { preview: true }, save: {} } },
      (fn: () => void) => fn(),
      () => drafts++,
      pending,
    )
  const h = handler()
  h.input({ target: new Control(other) })
  assert.equal(result?.value, 100)
  h.input({ target: new Control(form) })
  assert.equal(result, null)
  assert.equal(drafts, 1)
  assert.equal(h.revision(), 1)
  result = { command: 'save', value: 'once-only outcome' }
  h.input({ target: new Control(form) })
  assert.equal(result.value, 'once-only outcome')
  const pending = handler(true)
  pending.input({ target: new Control(form) })
  assert.equal(pending.revision(), 1)
  assert.equal(drafts, 2, 'pending preview edits are captured before a response can render')
  assert.match(runtime, /if \(command.preview && requestedPreviewRevision !== previewRevision\) return/)
})

test('record modal: only a form that asks for the upload card keeps its failure off the issues', () => {
  const source = readFileSync('packages/ketsuite/src/ui/client/record-form.tsx', 'utf8')
  const runtime = readFileSync('packages/ketsuite/src/ui/client/record-runtime.tsx', 'utf8')
  assert.match(source, /uploadCard\?: boolean/u)
  assert.match(source, /data-record-upload-card=\{props\.dropzone && props\.uploadCard \? '' : null\}/u)
  assert.match(runtime, /form\.hasAttribute\('data-record-upload-card'\) && form\.id/u)
  assert.doesNotMatch(runtime, /form\.hasAttribute\('data-record-dropzone'\) && form\.id/u)
  assert.match(runtime, /faifo:record-upload-retry/u)
  assert.match(runtime, /faifo:record-upload-dismiss/u)
  // The care photo form (RecordImageField) is a dropzone without the card, so it keeps its page issue.
  const image = source.slice(source.indexOf('export const RecordImageField'))
  assert.doesNotMatch(image, /data-record-upload-card/u)
})
