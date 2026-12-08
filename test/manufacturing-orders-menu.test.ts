// The production order list is the first screen of Manufacturing. The root entry has children, so the
// sidebar draws it as a heading without a link: the list needs a leaf of its own, shown to exactly the
// people who may call `manufacturing.listProductions` (T-55: a tenant administrator saw Operations,
// BOMs and Use against BOM but no way to open the orders).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildMenu, compose } from '@ketvietlab/ketjs'
import { commerce } from '../packages/ketsuite/src/deployment.ts'

const modules = [...commerce.modules, ...(commerce.theme ? [commerce.theme] : []), ...(commerce.themes ?? [])]
const manifest = compose(modules, {
  headless: commerce.headless ?? false,
  companies: commerce.companies,
  modulePermissionDeclarations: commerce.permissions?.modules,
  roleTemplates: commerce.permissions?.roleTemplates,
})

const ids = (nodes: ReturnType<typeof buildMenu>): string[] =>
  nodes.flatMap((node) => [node.id, ...ids(node.children)])

test('the production order list has its own sidebar leaf, named in both languages', () => {
  const orders = manifest.menus['manufacturing.orders']
  assert.ok(orders, 'manufacturing.orders must be declared')
  assert.equal(orders.parent, 'manufacturing')
  assert.equal(orders.path, '/admin/manufacturing')
  assert.equal(orders.needs, 'manufacturing.listProductions')
  for (const [locale, label] of [
    ['vi', 'Danh sách lệnh sản xuất'],
    ['en', 'Production orders'],
  ] as const) {
    const tree = buildMenu(manifest, {
      translate: (key) => {
        const message = manifest.messages?.[locale]?.[key]
        return typeof message === 'string' ? message : key
      },
      locale,
    })
    const root = tree.find((node) => node.id === 'manufacturing')
    assert.ok(root, 'the Manufacturing root is shown')
    assert.equal(root.children[0]?.id, 'manufacturing.orders', 'the orders list leads the sidebar')
    assert.equal(root.children[0]?.label, label)
  }
})

test('the orders leaf follows manufacturing.listProductions, not the other manufacturing screens', () => {
  const withList = buildMenu(manifest, { allow: ['manufacturing.listProductions'] })
  assert.ok(ids(withList).includes('manufacturing.orders'))

  // The other screens keep their own gates: orders without operations shows only the orders.
  // (The deployment's real roles are checked in apps/faifosuite/apps/__test__/commerce-manufacturing-menu.test.ts.)
  assert.ok(!ids(withList).includes('manufacturing.work'))
  assert.ok(!ids(withList).includes('manufacturing.boms'))

  // A person who may not read production orders is not offered the list.
  const withoutList = ids(buildMenu(manifest, { allow: ['manufacturing.listBoms'] }))
  assert.ok(!withoutList.includes('manufacturing.orders'))

  assert.ok(!ids(buildMenu(manifest, { allow: [] })).includes('manufacturing.orders'))
})
