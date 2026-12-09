import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { csvRows, spreadsheetRows } from '../packages/ketsuite/src/modules/purchase/import-file.ts'
import { importRows } from '../packages/ketsuite/src/modules/purchase/supplier-import.ts'
const zip = (name: string, source: string) => {
  const filename = Buffer.from(name),
    data = Buffer.from(source),
    local = Buffer.alloc(30),
    central = Buffer.alloc(46),
    end = Buffer.alloc(22)
  local.writeUInt32LE(0x04034b50)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(filename.length, 26)
  central.writeUInt32LE(0x02014b50)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(filename.length, 28)
  const head = Buffer.concat([local, filename, data]),
    dir = Buffer.concat([central, filename])
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(head.length, 16)
  return Buffer.concat([head, dir, end])
}
test('supplier CSV preserves quotes, blank trailing fields and rejects malformed quoting/limits', () => {
  assert.deepEqual(csvRows('a,b,\n"a,b","a""b",'), [
    ['a', 'b', ''],
    ['a,b', 'a"b', ''],
  ])
  assert.throws(() => csvRows('a,"unterminated'))
  assert.throws(() => csvRows('a'.repeat(65537)))
  assert.throws(() => csvRows(Array(502).fill('a').join('\n')))
  assert.throws(() => importRows({ data: 'vendor,product\nA,B' }))
  assert.throws(() => spreadsheetRows(Buffer.from([0xff]), 'bad.csv'))
})
test('supplier XLSX preserves exact text and refuses cached formulas, self-closing formulas and zip bombs', () => {
  const xml =
    '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>NCC</t></is></c><c r="D1"><v>9007199254740993</v></c></row></sheetData></worksheet>'
  const rows = spreadsheetRows(zip('xl/worksheets/sheet1.xml', xml), 'prices.xlsx')
  assert.equal(rows[0]![0], 'NCC')
  assert.equal(rows[0]![3], '9007199254740993')
  assert.equal(rows[0]!.length, 9)
  for (const formula of ['<f>1+1</f>', '<f/>', '<x:f>1+1</x:f>'])
    assert.throws(() =>
      spreadsheetRows(zip('xl/worksheets/sheet1.xml', xml.replace('<v>', `${formula}<v>`)), 'prices.xlsx'),
    )
  const oversized = zip('xl/worksheets/sheet1.xml', xml)
  oversized.writeUInt32LE(
    2097152,
    oversized.length - 22 - Buffer.byteLength('xl/worksheets/sheet1.xml') - 46 + 24,
  )
  assert.throws(() => spreadsheetRows(oversized, 'prices.xlsx'))
  assert.throws(() => spreadsheetRows(Buffer.alloc(96001), 'prices.xlsx'))
})

test('supplier import accepts the real XLSX fixture with all nine columns', () => {
  // The browser specs' fixture (#2256): MN-01, valid until 2099 so it never expires under their filters.
  const data = readFileSync(resolve('e2e/commerce_supply/fixtures/supplier-prices.xlsx')).toString('base64')
  const rows = importRows({ fileName: 'supplier-prices.xlsx', data })
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0], [
    'NCC-IMPORT',
    'MN-01',
    '1',
    '17504',
    '3',
    '2026-01-01',
    '2099-12-31',
    'XLSX-IMPORT',
    '',
  ])
})
