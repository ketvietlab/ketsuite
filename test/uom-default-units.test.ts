import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callFn, compose, migrateOne, sqliteAdapter } from '@ketvietlab/ketjs'
import type { Row } from '@ketvietlab/ketjs'
import { DEFAULT_UNITS, planDefaultUnits, product, uom } from '@ketvietlab/ketsuite'

const manifest = compose([uom, product], { headless: true, companies: true })

async function boot() {
  const adapter = sqliteAdapter()
  await adapter.open()
  await migrateOne(adapter, manifest)
  return adapter
}

async function install(adapter: Awaited<ReturnType<typeof boot>>, locale: string) {
  const existing = await adapter.all('SELECT id, name, active FROM uom_unit')
  const { create } = planDefaultUnits(existing, locale)
  for (const unit of create) {
    const result = await callFn('uom.saveUnit', unit, { adapter, manifest })
    assert.equal((result.value as Row).ok, true, `${unit.id}: ${JSON.stringify(result.value)}`)
  }
  return create.length
}

const convert = async (
  adapter: Awaited<ReturnType<typeof boot>>,
  qty: number,
  fromId: string,
  toId: string,
) => ((await callFn('uom.convert', { qty, fromId, toId }, { adapter, manifest })).value as Row).qty

test('uom defaults: every family has one reference and names are unique in both languages', () => {
  const ids = new Set(DEFAULT_UNITS.map((unit) => unit.id))
  assert.equal(ids.size, DEFAULT_UNITS.length)
  for (const language of ['vi', 'en'] as const) {
    const names = DEFAULT_UNITS.map((unit) => unit.names[language].toLocaleLowerCase())
    assert.equal(new Set(names).size, names.length, language)
    for (const name of names) assert.ok(name.length <= 20, name)
  }
  for (const unit of DEFAULT_UNITS) {
    if (!unit.reference) {
      assert.equal(unit.factor, '1', unit.id)
      continue
    }
    const reference = DEFAULT_UNITS.find((candidate) => candidate.id === unit.reference)
    assert.ok(reference && !reference.reference, `${unit.id} counts in a reference`)
    assert.ok(
      DEFAULT_UNITS.indexOf(reference) < DEFAULT_UNITS.indexOf(unit),
      `${unit.id} after its reference`,
    )
  }
})

test('uom defaults: an empty tenant gets the families with the right conversions', async () => {
  const adapter = await boot()
  try {
    assert.equal(await install(adapter, 'vi'), DEFAULT_UNITS.length)
    const rows = await adapter.all('SELECT * FROM uom_unit ORDER BY sequence')
    assert.deepEqual(
      rows.map((row) => row.name),
      [
        'Cái',
        'Chiếc',
        'Quả',
        'Bộ',
        'Đôi',
        'Gói',
        'Hộp',
        'Thùng',
        'kg',
        'g',
        'Tấn',
        'Lít',
        'ml',
        'm',
        'cm',
        'mm',
      ],
    )
    assert.equal(await convert(adapter, 1, 'uom-default-tonne', 'uom-default-kg'), 1000)
    assert.equal(await convert(adapter, 1500, 'uom-default-g', 'uom-default-kg'), 1.5)
    assert.equal(await convert(adapter, 2, 'uom-default-tonne', 'uom-default-g'), 2_000_000)
    assert.equal(await convert(adapter, 250, 'uom-default-ml', 'uom-default-litre'), 0.25)
    assert.equal(await convert(adapter, 1.2, 'uom-default-m', 'uom-default-cm'), 120)
    assert.equal(await convert(adapter, 35, 'uom-default-mm', 'uom-default-cm'), 3.5)
    // Counting units have no fixed conversion: a box is not some number of units.
    const boxToUnit = (
      await callFn(
        'uom.convert',
        { qty: 1, fromId: 'uom-default-box', toId: 'uom-default-unit' },
        { adapter, manifest },
      )
    ).value as Row
    assert.equal(boxToUnit.ok, false)
  } finally {
    await adapter.close()
  }
})

test('uom defaults: an English tenant gets English names', async () => {
  const adapter = await boot()
  try {
    await install(adapter, 'en')
    const [unit] = await adapter.all("SELECT name FROM uom_unit WHERE id = 'uom-default-carton'")
    assert.equal(unit?.name, 'Carton')
  } finally {
    await adapter.close()
  }
})

test('uom defaults: a rerun creates nothing and keeps edits, archives and own units', async () => {
  const adapter = await boot()
  try {
    // The tenant already had its own kilogram under another id, by name.
    await callFn('uom.saveUnit', { id: 'own-kg', name: 'KG', relativeFactor: '1' }, { adapter, manifest })
    await install(adapter, 'vi')
    assert.equal((await adapter.all("SELECT id FROM uom_unit WHERE id = 'uom-default-kg'")).length, 0)
    const [gram] = await adapter.all("SELECT relativeUomId FROM uom_unit WHERE id = 'uom-default-g'")
    assert.equal(gram?.relativeUomId, 'own-kg')

    await callFn(
      'uom.saveUnit',
      { id: 'uom-default-unit', name: 'Cái (chiếc)', relativeFactor: '1', sequence: 99 },
      { adapter, manifest },
    )
    await callFn(
      'uom.saveUnit',
      { id: 'uom-default-carton', name: 'Thùng', relativeFactor: '1', active: false },
      { adapter, manifest },
    )
    const before = await adapter.all('SELECT * FROM uom_unit ORDER BY id')
    assert.equal(await install(adapter, 'vi'), 0)
    assert.deepEqual(await adapter.all('SELECT * FROM uom_unit ORDER BY id'), before)
  } finally {
    await adapter.close()
  }
})

test('uom defaults: a unit is left out when its reference is archived', () => {
  const { create, present } = planDefaultUnits([{ id: 'uom-default-litre', name: 'Lít', active: 0 }], 'vi')
  assert.ok(present.includes('uom-default-litre'))
  assert.ok(!create.some((unit) => unit.id === 'uom-default-ml'))
  assert.ok(create.some((unit) => unit.id === 'uom-default-cm'))
})
