import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import { supplierImportDefinition as definition } from '../packages/ketsuite/src/modules/purchase_backend/modal/import-view.tsx'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
test('supplier import owns its Help, retains drafts and never submits a changed source with an old preview', () => {
  const draft: Record<string, string> = { data: 'source', fileData: '', fileName: '' }
  let preview: unknown = null
  const c: RecordContext<{ lang: 'vi' | 'en' }> = {
    id: 'new',
    kind: 'purchase.supplierImport',
    creating: true,
    tab: '',
    data: { lang: 'en' },
    t: (key) => key,
    outcome: <T,>() => preview as T | null,
    fieldError: (name) => (name === 'data' ? 'Row 3 refused' : null),
    draft: (name, fallback = '') => draft[name] ?? fallback,
    draftChecked: (_name, _value, fallback = false) => fallback,
    busy: false,
    dialog: null,
    href: () => '',
    state: (_key, fallback = '') => fallback,
  }
  const html = renderToString(definition.body!(c) as TemplateResult)
  assert.match(html, /Row 3 refused/)
  assert.match(html, /id="supplier-import-help"/)
  assert.match(html, /Importing CSV\/XLSX prices/)
  assert.match(html, /type="file"/)
  assert.match(html, /name="data"[^>]*>source/)
  const form = new FormData()
  form.set('data', 'source')
  assert.equal(definition.commands!.save!.input(form, c, {}).expectedRevision, '')
  preview = { valid: true, data: 'source', fileName: '', revision: 'preview-revision', rows: [], errors: [] }
  assert.equal(definition.commands!.save!.input(form, c, {}).expectedRevision, 'preview-revision')
  form.set('data', 'changed source')
  assert.equal(definition.commands!.save!.input(form, c, {}).expectedRevision, '')
  assert.equal(definition.commands!.preview!.preview, true)
  assert.equal(definition.commands!.save!.after, 'close')
})

test('a chosen file shows its name and can be saved once previewed, as the record runtime keeps it', () => {
  // The runtime never captures hidden inputs into drafts; an observed field's change goes to view state.
  const runtime = readFileSync('packages/ketsuite/src/ui/client/record-runtime.tsx', 'utf8')
  assert.match(runtime, /if \(control\.type === 'file' \|\| control\.type === 'hidden'\) continue/u)
  assert.match(runtime, /definition\.observeDrafts\?\.includes\(control\.getAttribute\('name'\) \?\? ''\)/u)
  assert.deepEqual([...(definition.observeDrafts ?? [])].sort(), ['data', 'fileData', 'fileName'])
  const file = { fileData: btoa('vendor,product\nNCC,MN-01'), fileName: 'supplier.csv' }
  let preview: unknown = null
  const c: RecordContext<{ lang: 'vi' | 'en' }> = {
    id: 'new',
    kind: 'purchase.supplierImport',
    creating: true,
    tab: '',
    data: { lang: 'en' },
    t: (key) => key,
    outcome: <T,>() => preview as T | null,
    fieldError: () => null,
    draft: (_name, fallback = '') => fallback,
    draftChecked: (_name, _value, fallback = false) => fallback,
    busy: false,
    dialog: null,
    href: () => '',
    state: (key, fallback = '') => file[key as keyof typeof file] ?? fallback,
  }
  const body = renderToString(definition.body!(c) as TemplateResult)
  assert.match(body, />supplier\.csv</u, 'the chosen file is named')
  assert.match(
    body,
    new RegExp(`name="fileData"[^>]*value="${file.fileData.replace(/[+/=]/gu, '\\$&')}"`, 'u'),
  )
  assert.match(body, /name="fileName"[^>]*value="supplier\.csv"/u)
  const save = () => {
    const html = renderToString(definition.actions!(c) as TemplateResult)
    return html.match(/<button[^>]*value="save"[^>]*>/u)![0]
  }
  assert.match(save(), /disabled/u, 'nothing previewed yet')
  preview = {
    valid: true,
    data: file.fileData,
    fileName: 'supplier.csv',
    revision: 'r1',
    rows: [],
    errors: [],
  }
  assert.doesNotMatch(save(), /disabled/u, 'the previewed file can be saved')
  // A different file after the preview locks saving until it is previewed again.
  file.fileName = 'other.csv'
  assert.match(save(), /disabled/u)
  file.fileName = 'supplier.csv'
  file.fileData = btoa('changed')
  assert.match(save(), /disabled/u)
  // An unreadable file is never saved, whatever was previewed before.
  file.fileData = '!invalid'
  preview = { valid: false, data: '!invalid', fileName: 'supplier.csv', revision: 'r2', rows: [], errors: [] }
  assert.match(save(), /disabled/u)
})
