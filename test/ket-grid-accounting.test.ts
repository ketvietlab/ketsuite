import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computedGridValue, sumGridDecimals } from '#faifo-design/interactions/faifo-grid/calculations.js'
import { faifoGridOptions } from '#faifo-design/interactions/faifo-grid/index.js'
import { moneyMinor, minorText } from '../packages/ketsuite/src/modules/account/money.ts'

test('FaifoGrid opt-in decimals match rounded VND posting above safe integer precision', () => {
  for (const amount of ['9007199254740993', '101.5', '10.49', '99999999999999999']) {
    const base = moneyMinor(amount, 0)
    const tax = (base * 80000n + 500000n) / 1000000n
    const actual = computedGridValue(
      {
        decimal: {
          add: [
            { multiply: ['amount'], digits: 0 },
            { multiply: [{ multiply: ['amount'], digits: 0 }, 'rate'], digits: 0 },
          ],
          digits: 0,
        },
      },
      { amount, rate: '0.08' },
    )
    assert.equal(actual, minorText(base + tax, 0))
  }
  assert.equal(sumGridDecimals(['9007199254740993', '2']), '9007199254740995')
  assert.equal(sumGridDecimals(['-1.5']), '-2')
  assert.equal(sumGridDecimals(['bad']), null)
  assert.equal(computedGridValue({ multiply: ['a', 'b'] }, { a: 3, b: 2 }), 6)
})

test('FaifoGrid island preserves server errors and computes exact footer and balance summary', () => {
  const errors = { row1: { amount: 'Invalid amount' } }
  const options = faifoGridOptions({
    label: 'Expenses',
    rows: [],
    errors,
    newRow: { amount: '' },
    columns: [{ key: 'amount', label: 'Amount', type: 'text', editable: true, footer: { decimalSum: 0 } }],
    totals: [{ key: 'amount', label: 'Spent', compareTo: '9007199254740999', differenceLabel: 'Remaining' }],
    carry: {
      added: [{ id: 'row1', index: 0, values: { amount: '9007199254740993' } }],
      updated: [],
      removed: [],
      order: null,
    },
  })
  assert.equal(options.errors, errors)
  const footer = options.columns[0]!.footer
  assert.equal(typeof footer, 'function')
  if (typeof footer === 'function')
    assert.equal(footer([{ amount: '9007199254740993' }, { amount: '2' }]), '9007199254740995')
  if (typeof footer === 'function') assert.equal(footer([{ amount: '101.5' }, { amount: '101.5' }]), '204')
  assert.equal(options.summary?.([{ amount: '9007199254740993' }]), 'Spent: 9007199254740993 · Remaining: 6')
  assert.equal(
    options.summary?.([{ amount: '101.5' }, { amount: '101.5' }]),
    'Spent: 204 · Remaining: 9007199254740795',
  )
  assert.equal(options.carry?.added[0]?.id, 'row1')
  assert.equal(faifoGridOptions({ label: 'Old', rows: [], columns: [] }).errors, undefined)
})
