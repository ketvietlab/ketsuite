// The catalogue list's URL helpers and its bulk toolbar (product_backend/screens/list/query.ts,
// bulk/bar.tsx): the helpers the server read and the three islands share.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  exportHref,
  listUrl,
  pageNumberOf,
  viewOf,
  withView,
} from '../packages/ketsuite/src/modules/product_backend/screens/list/query.ts'
import {
  BULK_EDIT_LIMIT,
  bulkBar,
} from '../packages/ketsuite/src/modules/product_backend/screens/list/bulk/bar.tsx'
import { createWording } from '../packages/ketsuite/src/modules/product_backend/screens/list/present.ts'
import {
  LIST_LABEL_KEYS,
  listMessages,
} from '../packages/ketsuite/src/modules/product_backend/screens/list/words.ts'
import type { ProductListProps } from '../packages/ketsuite/src/modules/product_backend/screens/list/types.ts'

const path = '/admin/product/templates'

test('the list URL keeps its filters and drops the route modal state', () => {
  const url = listUrl(`${path}?q=mat&page=3&record=x&bulkProduct=1&bulkError=archive`)
  assert.equal(`${url.pathname}${url.search}`, `${path}?q=mat&page=3`)
  assert.equal(listUrl('/elsewhere?q=1').pathname, path)
})

test('the view and the page are read from the address and written back', () => {
  assert.equal(viewOf(`${path}?view=kanban`), 'kanban')
  assert.equal(viewOf(`${path}?view=other`), 'list')
  assert.equal(withView(`${path}?q=a`, 'kanban'), `${path}?q=a&view=kanban`)
  assert.equal(withView(`${path}?q=a&view=kanban`, 'list'), `${path}?q=a`)
  assert.equal(pageNumberOf(`${path}?page=4`), 4)
  assert.equal(pageNumberOf(`${path}?page=0`), 1)
  assert.equal(pageNumberOf(`${path}?page=x`), 1)
})

test('the export carries the list as it is now', () => {
  assert.equal(exportHref(`${path}?q=a&sort=name`), `${path}/export?q=a&sort=name`)
})

test('the bulk toolbar offers what the viewer may do and bounds the edit', () => {
  const labels = Object.fromEntries(
    LIST_LABEL_KEYS.map((key) => [key, listMessages.vi[`product_backend.list.${key}`] ?? key]),
  ) as ProductListProps['labels']
  const wording = createWording({ lang: 'vi', labels } as ProductListProps)
  const bulk = { action: `${path}/bulk`, archive: true, delete: false, edit: true }
  const ready = bulkBar(bulk, wording, 3, 'ready').bulk
  assert.deepEqual(
    ready.actions.map((action) => action.id),
    ['edit', 'archive'],
  )
  assert.ok(ready.actions.every((action) => !action.disabled))
  const many = bulkBar(bulk, wording, BULK_EDIT_LIMIT + 1, 'ready').bulk
  assert.equal(many.actions.find((action) => action.id === 'edit')?.disabled, true)
  assert.equal(many.actions.find((action) => action.id === 'archive')?.disabled, false)
  const loading = bulkBar(bulk, wording, 1, 'loading').bulk
  assert.ok(loading.actions.every((action) => action.disabled))
})
