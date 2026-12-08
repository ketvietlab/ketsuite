import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import type { Translator } from '@ketvietlab/ketjs'
import { CountPrint } from '../packages/ketsuite/src/modules/stock_backend/screens/count-print.tsx'
const _ = ((key: string) => key) as Translator
const data = {
  company: { name: 'Test company' },
  committee: [{ id: 'a', name: 'Nguyen An', title: 'Manager', role: 'Chair' }],
  name: 'WH/KK/1',
  startedAt: '2030-01-31T05:00:00Z',
  timezone: 'Asia/Ho_Chi_Minh',
  warehouse: 'Main',
  resolution: 'Investigate',
  currency: 'VND',
  lines: [
    {
      id: '1',
      product: 'Goods',
      expected: 10,
      counted: 8,
      difference: -2,
      qualityGood: 6,
      qualityPoor: 1,
      qualityLost: 1,
      bookValue: '10000',
      physicalValue: '8000',
      differenceValue: '-2000',
    },
  ],
}
test('05-VT prints committee, quality, time and resolution; quantity copies omit value columns', () => {
  const plain = renderToString(
    CountPrint({ _, data: { ...data, valued: false }, back: '/admin/stock/counts' }),
  )
  for (const text of [
    'Nguyen An',
    'Manager',
    'Chair',
    'Investigate',
    'qualityGood',
    'qualityPoor',
    'qualityLost',
    '31/01/2030',
    '12:00',
  ])
    assert.ok(plain.includes(text), text)
  assert.ok(!plain.includes('stock_backend.count.value'))
  assert.ok(!plain.includes('10.000'))
  const valued = renderToString(
    CountPrint({ _, data: { ...data, valued: true }, back: '/admin/stock/counts' }),
  )
  assert.ok(valued.includes('stock_backend.count.value'))
  assert.ok(valued.includes('stock_backend.count.difference'))
})

test('05-VT on paper: the way back stays on screen, each line keeps together, the closing keeps with the last line', () => {
  const lines = ['1', '2', '3'].map((id) => ({ ...data.lines[0], id, no: Number(id), code: `CODE-${id}` }))
  const html = renderToString(
    CountPrint({ _, data: { ...data, lines, valued: false }, back: '/admin/stock/counts' }),
  )
  const omitted = html.indexOf('data-print="omit"')
  assert.ok(omitted >= 0 && omitted < html.indexOf('stock_backend.count.backToCount'))
  assert.ok(html.indexOf('stock_backend.print.hint') < html.indexOf('Test company'))
  // Two lines on their own, then one kept group of the last line, the resolution and the signatures.
  const kept = [...html.matchAll(/data-print="keep"/g)].map((match) => match.index!)
  assert.equal(kept.length, 4)
  const closing = kept[2]!
  assert.ok(closing < html.indexOf('CODE-3') && html.indexOf('CODE-2') < closing)
  assert.ok(kept[3]! < html.indexOf('CODE-3'))
  assert.ok(html.indexOf('CODE-3') < html.indexOf('stock_backend.count.resolution'))
  assert.ok(html.indexOf('stock_backend.count.resolution') < html.indexOf('data-ui="signature-block"'))
})
