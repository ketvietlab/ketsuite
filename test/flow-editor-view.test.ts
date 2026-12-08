// The Flow editor's document serializer, on its own.
//
// The binding around it needs a browser — a contenteditable, a selection and an
// IME — and is verified there. This half needs none of that: it turns a list of
// blocks into HTML, and every rule it follows is one the binding then reads
// back. Two of them were found the expensive way, by typing into a real editor
// and watching text disappear, and both are pinned here so they stay found.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToString } from '@ketvietlab/ketjs-view'
import {
  documentHtml,
  presenceHtml,
  liveDocShell,
} from '../packages/ketsuite/src/ui/client/live-doc-shell.tsx'

const text = (insert: string, attributes?: Record<string, unknown>) => ({ insert, attributes })
const block = (type: string, delta: Array<{ insert: string }>, checked = false) => ({
  type,
  delta,
  checked,
})

test('flow editor: a run of list items shares one wrapper, a different kind starts another', () => {
  const html = documentHtml(
    [
      block('bullet', [text('one')]),
      block('bullet', [text('two')]),
      block('ordered', [text('three')]),
      block('p', [text('after')]),
    ],
    'en',
  )
  assert.equal(html.match(/<ul /g)?.length, 1)
  assert.equal(html.match(/<ol /g)?.length, 1)
  // The numbering comes from the wrapper, which is the whole reason a run of
  // items shares one instead of each getting its own.
  assert.match(html, /<ol data-ui="flow-editor-list" data-kind="ordered"><li[^>]*>three<\/li><\/ol>/)
  assert.match(html, /<\/ol><p data-block="p" data-index="3">after<\/p>/)
})

test('flow editor: every block carries the index the binding finds it by', () => {
  const html = documentHtml([block('h1', [text('Title')]), block('bullet', [text('item')])], 'en')
  assert.match(html, /<h1 data-block="h1" data-index="0">/)
  // Nested inside its <ul>, so position among the container's children is not
  // the index — which is exactly why the index is written down.
  assert.match(html, /<li data-block="bullet" data-index="1">/)
})

test('flow editor: a checklist item keeps its tick box out of the text', () => {
  const html = documentHtml([block('check', [text('Call the vendor')], true)], 'en')
  assert.match(html, /data-checked="true"/)
  assert.match(html, /<span data-ui="flow-editor-check" contenteditable="false"[^>]*aria-checked="true"/)
  // The text lives in its own span: an empty item has no text node, and the
  // caret has to land after the tick box rather than before it.
  assert.match(html, /<span data-ui="flow-editor-line">Call the vendor<\/span>/)
})

test('flow editor: checklist boxes carry one check symbol that only the checked state shows', () => {
  const html = documentHtml(
    [block('check', [text('Done')], true), block('check', [text('Open')], false)],
    'en',
  ).replace(/<!--.*?-->/gs, '')
  const boxes = [...html.matchAll(/<span data-ui="flow-editor-check"[^>]*>.*?<\/span>/gs)].map((m) => m[0])
  assert.equal(boxes.length, 2)
  assert.match(boxes[0], /aria-checked="true"/)
  assert.match(boxes[1], /aria-checked="false"/)
  for (const box of boxes) {
    assert.match(box, /role="checkbox"/)
    assert.equal(box.match(/<svg/g)?.length, 1)
    assert.match(box, /<svg[^>]*aria-hidden="true"/)
  }
  // Both hosts of this markup hide the symbol unless checked and draw no
  // second tick of their own.
  for (const path of ['packages/ketsuite/src/ui/client/live-doc.css', 'packages/flow-ui/src/styles.css']) {
    const css = readFileSync(path, 'utf8')
    assert.doesNotMatch(css, /flow-editor-check"\][^{]*::(?:after|before)/, path)
    assert.match(css, /\[data-ui="flow-editor-check"\] > \[data-ui="icon"\] \{[^}]*display: none/, path)
    assert.match(
      css,
      /\[data-ui="flow-editor-check"\]\[aria-checked="true"\] > \[data-ui="icon"\] \{[^}]*display: block/,
      path,
    )
  }
})

test('flow editor: marks nest and their text is escaped', () => {
  const html = documentHtml([block('p', [text('<script>', { bold: true, italic: true, code: true })])], 'en')
  assert.equal(
    html,
    '<p data-block="p" data-index="0"><i><b><code data-ui="flow-editor-code">&lt;script&gt;</code></b></i></p>',
  )
})

/**
 * A link's address is whatever somebody typed, and it goes straight into an
 * `href` that the *next* reader clicks on a page already holding their session.
 */
test('flow editor: only http, https and mailto survive as a link address', () => {
  const unsafe = documentHtml([block('p', [text('click', { link: 'javascript:alert(1)' })])], 'en')
  assert.match(unsafe, /href="#"/)
  assert.doesNotMatch(unsafe, /javascript:/)
  const safe = documentHtml([block('p', [text('docs', { link: 'https://example.com/a"b' })])], 'en')
  assert.match(safe, /href="https:\/\/example\.com\/a&quot;b"/)
})

/**
 * Found by pressing Enter at the end of a code block and typing: the next line
 * landed on the end of the previous one. The renderer emitted one `<br>` per
 * newline, the binding drops one trailing `<br>` as the empty-line placeholder,
 * and so a newline at the very end read back as no newline at all.
 */
test('flow editor: a trailing newline gets a placeholder <br> of its own', () => {
  assert.equal(
    documentHtml([block('code', [text('cd build\n')])], 'en'),
    '<pre data-block="code" data-index="0">cd build<br><br></pre>',
  )
  // A newline in the middle needs no such help.
  assert.equal(
    documentHtml([block('code', [text('cd build\nmake')])], 'en'),
    '<pre data-block="code" data-index="0">cd build<br>make</pre>',
  )
})

test('flow editor: an empty block still gets a line box', () => {
  assert.equal(documentHtml([block('p', [])], 'en'), '<p data-block="p" data-index="0"><br></p>')
})

/** The point of a code block is that what is inside it is characters. */
test('flow editor: a code block carries no marks', () => {
  const html = documentHtml([block('code', [text('const x = 1', { bold: true })])], 'en')
  assert.equal(html, '<pre data-block="code" data-index="0">const x = 1</pre>')
})

test('flow editor: an unknown block type renders as a paragraph rather than an unknown tag', () => {
  assert.match(documentHtml([block('marquee', [text('no')])], 'en'), /^<p data-block="p"/)
})

test('flow editor: whoever is in a block is marked inside it', () => {
  const html = documentHtml([block('p', [text('first')]), block('p', [text('second')])], 'en', [
    { id: 'u2', name: 'Le Thi Mai', index: 1 },
  ])
  assert.doesNotMatch(html.split('data-index="1"')[0] ?? '', /flow-editor-viewer/)
  assert.match(html, /<p data-block="p" data-index="1">second<span data-ui="flow-editor-viewer"/)
  // Inert to the binding's own position arithmetic, which walks a block's text
  // and rejects anything the user cannot put a caret in.
  assert.match(html, /data-ui="flow-editor-viewer" contenteditable="false"/)
})

test('flow editor: two people in the same block are both marked', () => {
  const html = documentHtml([block('p', [text('shared')])], 'en', [
    { id: 'u2', name: 'Le Thi Mai', index: 0 },
    { id: 'u3', name: 'Tran Van Binh', index: 0 },
  ])
  assert.equal(html.match(/flow-editor-viewer/g)?.length, 2)
})

test('flow editor: nobody else here renders nothing at all', () => {
  assert.equal(presenceHtml([], 'en'), '')
  assert.equal(presenceHtml(undefined, 'en'), '')
})

test('flow editor: presence exposes the full escaped name to assistive technology', () => {
  const html = presenceHtml([{ id: 'u2', name: 'Mai "QA" <team>', index: 0 }], 'en')
  assert.match(html, /role="img" aria-label="Mai &quot;QA&quot; &lt;team&gt;"/)
  assert.doesNotMatch(html, /aria-hidden="true"/)
})

/**
 * The colour is what lets you match the initials beside a paragraph to the chip
 * in the row without reading either, so it has to be the same colour in every
 * tab — which means it comes from the person, not from who arrived first.
 */
test('flow editor: a person keeps the same colour wherever they appear', () => {
  const row = presenceHtml([{ id: 'u2', name: 'Le Thi Mai', index: 3 }], 'en')
  const inBlock = documentHtml([block('p', [text('x')])], 'en', [{ id: 'u2', name: 'Le Thi Mai', index: 0 }])
  const hue = /--flow-viewer-hue:(\d+)/
  assert.equal(row.match(hue)?.[1], inBlock.match(hue)?.[1])
  assert.match(row, />LM</)
  assert.match(row, /Also here:/)
})

test('flow editor: a table keeps its cells as plain, separately editable text', () => {
  const html = documentHtml(
    [
      {
        type: 'table',
        delta: [],
        rows: [
          ['a<b', ''],
          ['two\nlines', 'd'],
        ],
      },
    ],
    'en',
  )
  assert.match(html, /^<div data-block="table" data-index="0" contenteditable="false"><table><tbody>/)
  assert.match(
    html,
    /<td data-live-cell data-row="0" data-col="0" contenteditable="plaintext-only">a&lt;b<\/td>/,
  )
  // An empty cell still needs a line box to put the caret in.
  assert.match(html, /data-row="0" data-col="1" contenteditable="plaintext-only"><br><\/td>/)
  assert.match(html, /data-row="1" data-col="0" contenteditable="plaintext-only">two<br>lines<\/td>/)
})

test('flow editor: a divider is structure, not text', () => {
  assert.equal(
    documentHtml([{ type: 'divider', delta: [] }], 'en'),
    '<hr data-block="divider" data-index="0" contenteditable="false">',
  )
})

test('flow editor: a block id becomes its anchor and only known alignments survive', () => {
  const html = documentHtml(
    [
      { type: 'p', delta: [text('centred')], id: 'a"b', align: 'center' },
      { type: 'p', delta: [text('plain')], align: 'x;color:red' },
    ],
    'en',
  )
  assert.match(
    html,
    /<p data-block="p" data-index="0" id="doc-a&quot;b" style="text-align:center">centred<\/p>/,
  )
  assert.match(html, /<p data-block="p" data-index="1">plain<\/p>/)
})

test('flow editor: stored images use attachment URLs and escape alternative text', () => {
  const html = documentHtml(
    [{ type: 'image', delta: [], src: '/files/photo-1', alt: 'A "quote" <tag>' }],
    'en',
  )
  assert.match(html, /<figure data-block="image" data-index="0" contenteditable="false"/)
  assert.match(html, /src="\/files\/photo-1"/)
  assert.match(html, /alt="A &quot;quote&quot; &lt;tag&gt;"/)
  assert.equal(documentHtml([{ type: 'image', delta: [], src: 'javascript:alert(1)' }], 'en'), '')
})

test('flow editor: image action belongs to the toolbar and requires host capability', () => {
  const html = renderToString(liveDocShell({ containerId: 'doc', lang: 'vi', images: true }))
  assert.match(html, /role="toolbar"[\s\S]*data-flow-editor-mark="image"[\s\S]*aria-label="Chèn ảnh"/)
  assert.match(
    html.replace(/<!--.*?-->/gs, ''),
    /data-flow-editor-mark="image"[^>]*>\s*<svg[^>]*viewBox="0 0 20 20"[^>]*fill="currentColor"[^>]*aria-hidden="true"[^>]*>/,
  )
  assert.match(html, /<svg[^>]+aria-hidden="true"/)
  const plain = renderToString(liveDocShell({ containerId: 'doc' }))
  assert.doesNotMatch(plain, /data-flow-editor-mark="image"/)
  const disabled = renderToString(liveDocShell({ containerId: 'doc', images: true, imageDisabled: true }))
  assert.match(disabled, /data-flow-editor-mark="image"[^>]*disabled/)
})

test('flow editor: link and table actions render decorative symbols with named buttons', () => {
  const html = renderToString(liveDocShell({ containerId: 'doc', lang: 'en', tables: true })).replace(
    /<!--.*?-->/gs,
    '',
  )
  for (const [mark, label] of [
    ['link', 'Link'],
    ['table', 'Table'],
  ]) {
    const button = html.match(
      new RegExp(`<button[^>]*data-flow-editor-mark="${mark}"[^>]*>.*?</button>`, 's'),
    )?.[0]
    assert.ok(button, mark)
    assert.ok(button.includes(`aria-label="${label}"`), mark)
    assert.match(button, /<svg[^>]*viewBox="0 0 20 20"[^>]*fill="currentColor"[^>]*aria-hidden="true"[^>]*>/)
  }
  const plain = renderToString(liveDocShell({ containerId: 'doc' }))
  assert.doesNotMatch(plain, /data-flow-editor-mark="table"/)
})

test('flow editor: image editing controls stay out of readonly output and sizes are bounded', () => {
  const blocks = [{ type: 'image', delta: [], src: '/files/photo', alt: '', width: 45, align: 'center' }]
  const publicHtml = documentHtml(blocks, 'vi')
  assert.match(publicHtml, /style="width:45%"/)
  assert.match(publicHtml, /data-image-align="center"/)
  assert.doesNotMatch(publicHtml, /data-live-image-tools|data-live-image-resize|tabindex/)
  const edit = documentHtml(blocks, 'vi', [], true)
  assert.match(edit, /data-live-image-resize/)
  assert.match(edit, /data-live-image-remove/)
  assert.match(edit, /aria-label="Kích thước ảnh \(%\)"/)
  assert.match(documentHtml([{ ...blocks[0], width: 1000 }], 'vi'), /width:100%/)
})
