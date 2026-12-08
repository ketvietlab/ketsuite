import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticString } from '@ketvietlab/ketjs-view'
import { createLiveDocView } from '@ketvietlab/ketsuite/livedoc'
import { FlowLiveDoc, FlowLiveDocBlocks, FlowLiveDocText, FlowLiveDocLegacyBlocks } from '../src/live-doc.mjs'
import { readFile } from 'node:fs/promises'

test('legacy blocks preserve text, marks, alignment, checkboxes and tables', () => {
  const blocks = FlowLiveDocBlocks([
    { id: 'h', type: 'heading', text: '日本語 và tiếng Việt', bold: true, italic: true, align: 'center' },
    {
      id: 't',
      type: 'table',
      rows: [
        ['A', 'B'],
        ['<img>', 'two\nlines'],
      ],
    },
    { id: 'c', type: 'check', text: 'Done', checked: true },
  ])
  assert.equal(blocks[0].type, 'h2')
  assert.deepEqual(blocks[0].delta[0].attributes, { bold: true, italic: true })
  assert.equal(blocks[0].align, 'center')
  const value = { snapshot: '', blocks }
  assert.deepEqual(FlowLiveDocLegacyBlocks(value)[1].rows, [
    ['A', 'B'],
    ['<img>', 'two\nlines'],
  ])
  assert.equal(FlowLiveDocLegacyBlocks(value)[2].checked, true)
  assert.match(FlowLiveDocText(value), /日本語 và tiếng Việt\n\nA \| B/)
})
test('LiveDoc SSR shell is inert and editor supports Japanese', () => {
  assert.match(
    renderToStaticString(
      FlowLiveDoc({
        id: 'x',
        label: 'Description',
        text: 'hello',
        onChange: () => assert.fail('SSR change'),
      }),
    ),
    /data-flow="live-doc"/,
  )
  const editor = createLiveDocView({ docId: 'ja', local: true, lang: 'ja' })
  assert.match(renderToStaticString(editor.view()), /書式/)
  editor.dispose()
})

test('a note title keeps its h1 level across legacy fallback projection', () => {
  const value = { snapshot: '', blocks: [{ id: 'title', type: 'h1', delta: [{ insert: 'Untitle' }] }] }
  assert.equal(FlowLiveDocBlocks(FlowLiveDocLegacyBlocks(value))[0].type, 'h1')
})

test('document presentation hides only the visible field label and keeps a stable mode-scoped mount key', () => {
  const view = renderToStaticString(
    FlowLiveDoc({
      id: 'note',
      label: 'Nội dung',
      toolbar: 'floating',
      surface: 'plain',
      hideLabel: true,
      onChange: () => assert.fail('SSR change'),
    }),
  )
  assert.doesNotMatch(view, /data-flow="field-label"/)
  assert.match(view, /data-live-key="note:[^:]+:false:floating:plain"/)
})
test('document reading column has a moderate 1200px cap, separate from full shell', async () => {
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')
  const paper = css.match(/\[data-flow="doc-paper"\]\s*\{([^}]+)\}/)[1]
  assert.match(paper, /max-width: 1200px/)
  assert.match(paper, /margin: 0 auto/)
})

test('screens without an editor never download the LiveDoc bundle', async () => {
  const source = await readFile(new URL('../src/live-doc.mjs', import.meta.url), 'utf8')
  // The editor is the host's: the kit never names the suite, and loads what the
  // host named only when a live document mounts.
  assert.doesNotMatch(source, /@ketvietlab\/ketsuite/)
  assert.match(source, /editorModule\s*\?\s*import\(editorModule\)/)
})

test('checklist boxes show the host-rendered check symbol only when checked', async () => {
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')
  // The editor writes one SVG into every box; a drawn ::after tick on top of it
  // would paint a second mark, and an unhidden SVG would tick unchecked boxes.
  assert.doesNotMatch(css, /\[data-ui="flow-editor-check"\][^{]*::(?:after|before)/)
  const rule = (selector) =>
    css.match(new RegExp(`${selector.replace(/[[\]"=>-]/g, '\\$&')}\\s*\\{([^}]+)\\}`))?.[1] ?? ''
  const base = '[data-flow-ui] [data-flow="live-doc"] [data-ui="flow-editor-check"]'
  assert.match(rule(`${base} > [data-ui="icon"]`), /display: none/)
  assert.match(rule(`${base}[aria-checked="true"] > [data-ui="icon"]`), /display: block/)
  assert.doesNotMatch(css, /flow-editor-check"\]\[aria-checked="false"\][^{]*\{[^}]*display: block/)
})
