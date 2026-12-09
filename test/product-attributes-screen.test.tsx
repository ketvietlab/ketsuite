import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Translator } from '@ketvietlab/ketjs'
import { renderToString } from '@ketvietlab/ketjs-view'
import { attributesScreen } from '../packages/ketsuite/src/modules/product_backend/screens/attributes/shell.tsx'
import { attributeQuery } from '../packages/ketsuite/src/modules/product_backend/screens/attributes/query.ts'
import { ATTRIBUTE_PATH } from '../packages/ketsuite/src/modules/product_backend/screens/attributes/paths.ts'

const translate = ((key: string) => key) as Translator
translate.locale = 'vi'
translate.has = () => true
translate.resolves = translate.has
const url = (search = '') => new URL(`http://local${ATTRIBUTE_PATH}${search}`)

test('attribute list SSR is the frame, three islands and the loading state, with create only when permitted', () => {
  const html = renderToString(attributesScreen(translate, {}, url('?lang=vi'), true))
  assert.match(html, /data-ui="list-page"[^>]*data-variant="operational"/)
  assert.match(
    html,
    /data-ui="list-page-header"[\s\S]*?record=product\.attribute(?::|%3A)new[\s\S]*?<\/header>/,
  )
  for (const part of ['controls', 'results', 'footer'])
    assert.match(html, new RegExp(`data-island="product\\.attribute-${part}"`))
  assert.match(html, /aria-busy="true"|data-ui="faifo-table"/, 'the rows are read in the browser')
  assert.doesNotMatch(html, /record=product\.attribute(?::|%3A)(?!new)/)
  assert.doesNotMatch(renderToString(attributesScreen(translate, {}, url(), false)), /(?::|%3A)new/)
})

test('attribute list query keeps search and filter groups, bounds the page and drops modal state', () => {
  const query = attributeQuery(
    url(
      '?lang=vi&company=c1&q=M%C3%A0u&displayType=select,bogus,color&createVariant=always&page=0&pageSize=900&record=product.attribute:x&dialog=state&create=1&columns=name',
    ),
  )
  const next = new URL(query.href, 'http://local')
  assert.equal(next.pathname, ATTRIBUTE_PATH)
  assert.equal(next.searchParams.get('displayType'), 'select,color', 'filter values keep the group order')
  assert.equal(next.searchParams.get('createVariant'), 'always')
  assert.equal(next.searchParams.get('company'), 'c1')
  assert.equal(next.searchParams.get('q'), 'Màu')
  for (const key of ['record', 'dialog', 'create', 'columns', 'page'])
    assert.equal(next.searchParams.has(key), false, key)
  assert.equal(query.page, 1)
  assert.equal(query.pageSize, 100)
})
