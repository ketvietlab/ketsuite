import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test, type TestContext } from 'node:test'
import { countingHost, mount, type HostNode } from '@ketvietlab/ketjs-view'
import { createRelationSelectView } from 'faifo-design'
import { relationSelectDemoConfig } from '#faifo-design/interactions/relation-select/demo.js'

const byUi = (node: HostNode, ui: string): HostNode[] => [
  ...(node.attrs?.['data-ui'] === ui ? [node] : []),
  ...(node.children ?? []).flatMap((child) => byUi(child, ui)),
]
const textOf = (node: HostNode): string => node.text ?? (node.children ?? []).map(textOf).join('')
const named = (nodes: HostNode[], text: string): HostNode => {
  const found = nodes.find((node) => textOf(node).trim() === text)
  assert.ok(found, `a control reading "${text}"`)
  return found
}
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

const rows = [
  { id: 'acme', name: 'Acme Trading', phone: '0900 000 001' },
  { id: 'bloom', name: 'Bloom Studio', phone: '0900 000 002' },
]

// The picker's browse dialog, opened and answered with two partners that can be edited and removed.
const browsing = async (t: TestContext) => {
  const requests: { url: string; resolve: (r: Response) => void }[] = []
  const previousFetch = globalThis.fetch
  globalThis.fetch = ((url: string) =>
    new Promise<Response>((resolve) => {
      requests.push({ url: String(url), resolve })
    })) as typeof fetch
  const controller = createRelationSelectView({
    id: 'dialog-partner',
    config: {
      ...relationSelectDemoConfig,
      value: 'acme',
      options: [{ value: 'acme', label: 'Acme Trading' }],
      manager: {
        listFunction: 'partner.listPartners',
        saveFunction: 'partner.savePartner',
        removeFunction: 'partner.removePartner',
        descriptionField: 'phone',
        fields: [{ name: 'name', label: 'Name', required: true }],
      },
    },
  })
  const host = countingHost()
  const root = host.root()
  const view = mount(host, root, controller.view)
  t.after(() => {
    view.dispose()
    controller.dispose?.()
    globalThis.fetch = previousFetch
  })
  const answer = async (value: unknown, status = 200) => {
    const request = requests.shift()
    assert.ok(request, 'the dialog must have asked the server')
    request.resolve(new Response(JSON.stringify(value), { status }))
    await flush()
    return request.url
  }
  host.fire(byUi(root, 'relation-trigger')[0]!, 'click')
  host.fire(named(byUi(byUi(root, 'relation-footer')[0]!, 'action'), 'Browse all'), 'click')
  await answer({ ok: true, value: rows })
  const row = (index: number): HostNode => byUi(root, 'relation-dialog-row')[index]!
  const more = (index: number): HostNode => byUi(row(index), 'relation-row-menu')[0]!.children![0]!
  return { host, root, answer, row, more, sheet: () => byUi(root, 'modal-sheet')[0]! }
}

test('relation dialog: browsing is a narrow sheet of one height, and a row is its name, the choice and one more button', async (t) => {
  const p = await browsing(t)
  assert.equal(p.sheet().attrs?.['data-size'], 'small')
  assert.equal(p.sheet().attrs?.['data-height'], 'fixed')
  assert.equal(p.sheet().attrs?.['data-relation-dialog'], 'browse')
  assert.equal(byUi(p.root, 'relation-dialog-toolbar').length, 1)
  assert.equal(byUi(p.root, 'modal-actions').length, 0, 'a list has no footer')

  assert.equal(p.row(0).attrs?.['data-selected'], 'true')
  assert.deepEqual(
    byUi(p.row(0), 'action').map((node) => textOf(node).trim()),
    ['Chosen', ''],
  )
  assert.deepEqual(
    byUi(p.row(1), 'action').map((node) => textOf(node).trim()),
    ['Select', ''],
  )
  assert.equal(p.more(1).attrs?.['aria-label'], 'Edit / Remove', 'the button is named by what it holds')
  assert.equal(p.more(1).attrs?.['aria-haspopup'], 'menu')
  assert.equal(p.more(1).attrs?.['aria-expanded'], 'false')
  assert.equal(byUi(p.root, 'menu-panel').length, 0)

  p.host.fire(p.more(1), 'click', { currentTarget: null })
  assert.equal(p.more(1).attrs?.['aria-expanded'], 'true')
  assert.deepEqual(
    byUi(p.row(1), 'menu-item').map((node) => textOf(node).trim()),
    ['Edit', 'Remove'],
  )
  assert.equal(byUi(p.row(1), 'menu-item')[1]!.attrs?.['data-destructive'], 'true')
  p.host.fire(p.more(1), 'click', { currentTarget: null })
  assert.equal(byUi(p.root, 'menu-panel').length, 0, 'the same button closes its menu')
})

test('relation dialog: a removal is asked for on its own row and can be taken back', async (t) => {
  const p = await browsing(t)
  p.host.fire(p.more(1), 'click', { currentTarget: null })
  p.host.fire(named(byUi(p.row(1), 'menu-item'), 'Remove'), 'click')
  assert.equal(byUi(p.root, 'menu-panel').length, 0)
  assert.equal(p.row(1).attrs?.['data-pending'], 'true')
  const asked = byUi(p.row(1), 'action')
  assert.deepEqual(
    asked.map((node) => textOf(node).trim()),
    ['Cancel', 'Confirm remove'],
  )
  assert.equal(asked[1]!.attrs?.['data-variant'], 'primary')
  assert.equal(asked[1]!.attrs?.['data-tone'], 'danger')

  p.host.fire(asked[0]!, 'click')
  assert.equal(p.row(1).attrs?.['data-pending'], undefined)
  assert.deepEqual(
    byUi(p.row(1), 'action').map((node) => textOf(node).trim()),
    ['Select', ''],
  )
})

test('relation dialog: a refused removal says why in a notice of its own and leaves the row as it was', async (t) => {
  const p = await browsing(t)
  p.host.fire(p.more(1), 'click', { currentTarget: null })
  p.host.fire(named(byUi(p.row(1), 'menu-item'), 'Remove'), 'click')
  p.host.fire(named(byUi(p.row(1), 'action'), 'Confirm remove'), 'click')
  assert.match(
    await p.answer({ ok: false, message: 'This partner has orders' }, 400),
    /partner\.removePartner/,
  )

  const notice = byUi(p.root, 'notice')[0]!
  assert.equal(notice.attrs?.['data-pattern'], 'notice', 'the design system notice, with its frame and mark')
  assert.equal(notice.attrs?.['data-tone'], 'danger')
  assert.equal(textOf(byUi(notice, 'notice-title')[0]!), 'This partner has orders')
  assert.equal(byUi(notice, 'action').length, 0, 'nothing to load again')
  assert.equal(p.row(1).attrs?.['data-pending'], undefined)
  assert.equal(byUi(p.root, 'relation-dialog-row').length, 2, 'the list stays on screen')
})

test('relation dialog: editing turns the sheet into the form, named for the record, with its actions in the footer', async (t) => {
  const p = await browsing(t)
  p.host.fire(p.more(1), 'click', { currentTarget: null })
  p.host.fire(named(byUi(p.row(1), 'menu-item'), 'Edit'), 'click')

  assert.equal(p.sheet().attrs?.['data-size'], 'small')
  assert.equal(p.sheet().attrs?.['data-height'], undefined, 'as tall as the form')
  assert.equal(p.sheet().attrs?.['data-relation-dialog'], 'form')
  assert.equal(byUi(p.root, 'relation-dialog-toolbar').length, 0)
  assert.equal(byUi(p.root, 'relation-dialog-list').length, 0)
  assert.equal(textOf(byUi(p.root, 'modal-title')[0]!).replace(/\s+/g, ' '), 'Edit Bloom Studio')
  assert.equal(textOf(byUi(p.root, 'relation-dialog-subject')[0]!), 'Bloom Studio')
  const editor = byUi(p.root, 'relation-editor')[0]!
  assert.equal(byUi(editor, 'action').length, 0, 'the form holds fields only')
  const footer = byUi(p.root, 'modal-actions')[0]!
  assert.deepEqual(
    byUi(footer, 'action').map((node) => textOf(node).trim()),
    ['Cancel', 'Save'],
  )
  assert.equal(byUi(footer, 'action')[1]!.attrs?.form, editor.attrs?.id)

  p.host.fire(byUi(footer, 'action')[0]!, 'click')
  assert.equal(p.sheet().attrs?.['data-relation-dialog'], 'browse', 'cancelling goes back to the list')
  assert.equal(byUi(p.root, 'relation-dialog-row').length, 2)
})

test('relation select CSS: the control fills its column; only its dialogs are narrow', () => {
  const css = readFileSync('node_modules/faifo-design/dist/interactions/relation-select/styles.css', 'utf8')
  const rule = (selector: string): string => {
    const at = css.indexOf(`${selector} {`)
    assert.ok(at >= 0, `rule for ${selector}`)
    return css.slice(at, css.indexOf('}', at))
  }
  assert.doesNotMatch(
    rule(':where([data-faifo-design]) [data-ui="relation-select"]'),
    /max-inline-size|max-width/,
  )
  assert.match(
    rule(':where([data-faifo-design]) [data-ui="modal-sheet"][data-relation-dialog="browse"]'),
    /--faifo-modal-fixed-height: min\(36rem, calc\(100dvh - var\(--faifo-space-12\)\)\);/,
  )
  assert.match(
    rule(':where([data-faifo-design]) [data-ui="relation-row-menu"] > [data-ui="menu-panel"]'),
    /min-width: 5rem;/,
  )
})
