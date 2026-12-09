import { withoutGlobalSearchDialog } from './helpers/shell.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Translator } from '@ketvietlab/ketjs'
import { renderToString } from '@ketvietlab/ketjs-view'
import { bomsListScreen } from '../packages/ketsuite/src/modules/manufacturing_backend/screens/index.ts'

const messages: Record<string, string> = {
  'manufacturing_backend.action.cancel': 'Hủy',
  'manufacturing_backend.action.create': 'Tạo',
  'manufacturing_backend.boms.create': 'Tạo định mức cơ bản',
  'manufacturing_backend.boms.title': 'Định mức nguyên liệu',
  'manufacturing_backend.empty.boms': 'Chưa có định mức',
  'manufacturing_backend.empty.bomsHint': 'Tạo định mức nguyên liệu đầu tiên.',
  'manufacturing_backend.field.code': 'Mã',
  'manufacturing_backend.field.component': 'Nguyên liệu',
  'manufacturing_backend.field.duration': 'Phút dự kiến',
  'manufacturing_backend.field.operation': 'Công đoạn',
  'manufacturing_backend.field.product': 'Thành phẩm',
  'manufacturing_backend.field.quantity': 'Số lượng',
  'manufacturing_backend.field.uom': 'Đơn vị',
  'manufacturing_backend.field.workCenter': 'Trung tâm',
}

const translate = ((key: string) => messages[key] ?? key) as Translator
translate.locale = 'vi'
translate.has = (key) => key in messages
translate.resolves = translate.has

test('manufacturing BOM list: ListPage is collection-only and Create opens the BOM page in create mode', () => {
  const html = renderToString(
    bomsListScreen(
      translate,
      {
        createHref: '/admin/manufacturing/boms/new?lang=vi',
        rows: [{ id: 'bom-1', code: 'BOM/0001', product: 'Giỏ trái cây', quantity: '10' }],
      },
      {},
    ),
  )

  assert.match(html, /data-ui="faifo-table"/)
  assert.ok(html.indexOf('data-ui="page-context"') < html.indexOf('data-ui="faifo-table"'))
  assert.match(html, /data-ui="list-page"/)
  assert.match(html, /href="\/admin\/manufacturing\/boms\/new\?lang=vi"/)
  assert.match(html, /BOM\/0001/)
  assert.match(html, /Giỏ trái cây/)
  assert.match(html, />10</)
  assert.doesNotMatch(withoutGlobalSearchDialog(html), /data-ui="record-form"|data-ui="modal-layer"/)
})

test('manufacturing BOM list: a reader who cannot save sees no Create', () => {
  const html = renderToString(
    bomsListScreen(
      translate,
      {
        createHref: null,
        rows: [{ id: 'bom-1', code: 'BOM/0001', product: 'Giỏ trái cây', quantity: '10' }],
      },
      {},
    ),
  )
  assert.doesNotMatch(html, /Tạo định mức cơ bản/)
  assert.match(html, /BOM\/0001/)
})
