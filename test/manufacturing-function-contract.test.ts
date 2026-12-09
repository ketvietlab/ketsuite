import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { manufacturingFunctionSpecs } from '../packages/ketsuite/src/modules/manufacturing/index.ts'

// The complete public descriptors, excluding executable handlers: those before splitting the registry for
// #2130, plus `listSaleProductions` (a sale lists the orders it opened), and a record of use that may
// have no transfer and keeps the lines its save changed (`listConsumptionReports`, #2249 F4), and the
// latest record of use on each order a sale opened, with who reported it (`listSaleProductions.latest`, D-7),
// and an order's lines read with whether they are fixed and start from the BOM (`getConsumption`, M12/Q18),
// and a draft's materials saved, read and confirmed, which may save or rewrite its product's BOM
// (`saveProduction.plan`, `getProduction.plan`, `confirmProduction.plan`/`updateBom`, M11).
test('manufacturing capability registries preserve every public function descriptor', () => {
  const contract = Object.fromEntries(
    Object.entries(manufacturingFunctionSpecs)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, { handler: _handler, ...spec }]) => [name, spec]),
  )
  assert.equal(
    createHash('sha256').update(JSON.stringify(contract)).digest('hex'),
    'c8fdf75c0c13fd2632c1294a3ba3907d037f984c0ae150880e13c930fa3c6b58',
  )
})
