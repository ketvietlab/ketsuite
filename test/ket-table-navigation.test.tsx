import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { createFaifoTableView, FaifoTable } from 'faifo-design'
import { faifoTableDemoConfig } from '#faifo-design/interactions/faifo-table/demo.js'
import { selectionRange } from '#faifo-design/interactions/faifo-table/selection.js'

test('FaifoTable: descriptive wrapping preserves the complete value and native record link in both renderers', () => {
  const name = 'A long product description with meaningful detail that must remain readable'
  const rows = [{ id: 'item', name, price: 12000 }]
  const island = createFaifoTableView({
    id: 'wrapped-table',
    config: {
      ...faifoTableDemoConfig,
      columns: [
        { key: 'name', label: 'Product', wrap: true, format: { kind: 'text', field: 'name' } },
        { key: 'price', label: 'Price', format: { kind: 'number', field: 'price' } },
      ],
      rows,
      rowHrefTemplate: '/products/{id}',
    },
  }).view()
  const server = (
    <FaifoTable
      columns={[
        { key: 'name', label: 'Product', wrap: true, cell: (row: (typeof rows)[number]) => row.name },
        { key: 'price', label: 'Price', cell: (row: (typeof rows)[number]) => String(row.price) },
      ]}
      rows={rows}
      id={(row) => row.id}
      rowHref={(row) => `/products/${row.id}`}
      labels={faifoTableDemoConfig.labels}
    />
  )
  for (const view of [island, server]) {
    const output = renderToString(view)
    assert.match(output, /data-ui="ft-cell" data-col="name"[^>]*data-wrap="true"/)
    assert.doesNotMatch(output, /data-ui="ft-cell" data-col="price"[^>]*data-wrap=/)
    assert.match(output, /href="\/products\/item"/)
    assert.ok(output.includes(name))
  }
})

test('FaifoTable: fixed geometry is independent of rows, sorting, loading and grouping in both renderers', () => {
  const columns = [
    {
      key: 'name',
      label: 'Name',
      width: 'wide' as const,
      wrap: true,
      cell: (row: { id: string; name: string }) => row.name,
    },
    {
      key: 'id',
      label: 'Reference',
      width: 'narrow' as const,
      cell: (row: { id: string; name: string }) => row.id,
    },
  ]
  const rows = [
    { id: 'a', name: 'Short' },
    { id: 'b', name: 'A much longer descriptive value that must stay accessible after sorting' },
  ]
  const groupMarkup = (output: string) => output.match(/<colgroup[^>]*>[\s\S]*?<\/colgroup>/)?.[0]
  const outputs = [
    ...[false, true].map((reverse) =>
      renderToString(
        FaifoTable({
          layout: 'fixed',
          columns,
          rows: reverse ? [...rows].reverse() : rows,
          id: (row) => row.id,
          labels: faifoTableDemoConfig.labels,
          sort: { field: 'name', direction: reverse ? 'desc' : 'asc' },
        }),
      ),
    ),
    renderToString(
      FaifoTable({
        layout: 'fixed',
        columns,
        rows,
        id: (row) => row.id,
        labels: faifoTableDemoConfig.labels,
        loading: { rows: 25 },
      }),
    ),
    renderToString(
      FaifoTable({
        layout: 'fixed',
        columns,
        rows,
        id: (row) => row.id,
        labels: faifoTableDemoConfig.labels,
        groups: [{ id: 'group', label: 'Group', count: rows.length, href: '?group=closed', rows }],
      }),
    ),
    renderToString(
      createFaifoTableView({
        id: 'fixed-client',
        config: {
          ...faifoTableDemoConfig,
          selection: undefined,
          layout: 'fixed',
          columns: columns.map(({ cell: _cell, ...column }) => ({
            ...column,
            format: { kind: 'text', field: column.key },
          })),
          rows,
        },
      }).view(),
    ),
  ]
  for (const output of outputs) {
    assert.match(output, /data-layout="fixed"/)
    assert.equal(groupMarkup(output), groupMarkup(outputs[0]!))
  }
  assert.match(groupMarkup(outputs[0]!)!, /75%/)
  assert.match(groupMarkup(outputs[0]!)!, /25%/)
  assert.ok(outputs[1]!.includes(rows[1]!.name))
  const selected = renderToString(
    FaifoTable({
      layout: 'fixed',
      columns,
      rows,
      id: (row) => row.id,
      labels: faifoTableDemoConfig.labels,
      selection: { formId: 'bulk', fieldName: 'selected' },
    }),
  )
  assert.match(groupMarkup(selected)!, /data-ui="ft-select-col"/)
  // Table layout treats a width mixing a percentage and a length as auto (equal columns).
  assert.match(groupMarkup(selected)!, /data-col="[^"]+" style="width: 75%"/)
  assert.doesNotMatch(groupMarkup(selected)!, /calc\(/)
  assert.equal(
    groupMarkup(
      renderToString(FaifoTable({ columns, rows, id: (row) => row.id, labels: faifoTableDemoConfig.labels })),
    ),
    undefined,
  )
})

test('FaifoTable: URL-driven pagination and sorting preserve the server state', () => {
  const html = renderToString(
    createFaifoTableView({
      id: 'navigation-table',
      config: {
        ...faifoTableDemoConfig,
        columns: [{ ...faifoTableDemoConfig.columns[0]!, sortHref: '?sort=name:desc&page=1' }],
        manager: { listFunction: '', pageSize: 30 },
        page: 2,
        total: 70,
        sort: { field: 'name', direction: 'asc' },
        pager: { prev: '?page=1', next: '?page=3' },
      },
    }).view(),
  )
  assert.match(html, /aria-sort="ascending"/)
  assert.match(html, /<a data-ui="ft-sort-button" href="\?sort=name:desc&amp;page=1"/)
  assert.match(html, /31–60 \/ 70/)
  assert.match(html, /data-direction="next" href="\?page=3"/)
  assert.doesNotMatch(html, /<button data-ui="ft-pager-button"/)
})

test('FaifoTable: pre-expanded nested groups, native leaf paging and closed nodes render correctly', () => {
  const html = renderToString(
    createFaifoTableView({
      id: 'nested-table',
      config: {
        ...faifoTableDemoConfig,
        manager: undefined,
        groupBy: ['type', 'category'],
        groups: [
          {
            id: 'goods',
            label: 'Goods',
            count: 40,
            open: true,
            href: '?close=goods',
            children: [
              {
                id: 'wear',
                label: 'Workwear',
                count: 35,
                open: true,
                href: '?close=wear',
                rows: [faifoTableDemoConfig.rows[0]!],
                pager: { label: '31–35 / 35', prev: '?groupPage=1' },
              },
              {
                id: 'hidden',
                label: 'Closed',
                count: 5,
                open: false,
                rows: [{ id: 'hidden-row', name: 'Should not render' }],
              },
            ],
          },
        ],
      },
    }).view(),
  ).replace(/<!--.*?-->/gs, '')
  assert.match(
    html,
    /href="\?close=wear" aria-expanded="true"><span[^>]*data-ui="ft-group-indent"[^>]*><\/span><svg[^>]*aria-hidden="true"/,
  )
  assert.match(
    html,
    /<button[^>]*data-ui="ft-group-toggle"[^>]*aria-expanded="false"><span[^>]*data-ui="ft-group-indent"[^>]*><\/span><svg[^>]*aria-hidden="true"/,
  )
  assert.match(html, /data-row="p1"/)
  assert.match(html, /31–35 \/ 35/)
  assert.match(html, /href="\?groupPage=1"/)
  assert.doesNotMatch(html, /data-row="hidden-row"/)
})

test('FaifoTable: empty grouped results expose an empty state and external paging is not duplicated', () => {
  for (const groupBy of [[], ['type']]) {
    const html = renderToString(
      createFaifoTableView({
        id: 'empty-table',
        config: {
          ...faifoTableDemoConfig,
          rows: [],
          total: 0,
          groupBy,
          groups: [],
          pager: false,
        },
      }).view(),
    )
    assert.match(html, /data-ui="empty"/)
    assert.doesNotMatch(html, /data-ui="ft-pager"/)
  }
})

test('FaifoTable: currency cells retain database decimal precision and the requested locale', () => {
  const html = renderToString(
    createFaifoTableView({
      id: 'decimal-table',
      config: {
        ...faifoTableDemoConfig,
        locale: 'en-US',
        columns: [
          { key: 'price', label: 'Price', format: { kind: 'currency', field: 'price', currency: 'USD' } },
        ],
        rows: [{ id: 'large-price', price: '9007199254740993.25' }],
      },
    }).view(),
  )
  assert.match(html, /value="9007199254740993\.25"/)
  assert.match(html, /9,007,199,254,740,993\.25/)
})

test('FaifoTable: Shift extends a selection from the last toggled row, in either direction', () => {
  const visible = ['a', 'b', 'c', 'd', 'e']
  // A plain click, and a first Shift-click with nothing to extend from, change one row.
  assert.deepEqual(selectionRange(visible, 'b', 'd', false), ['d'])
  assert.deepEqual(selectionRange(visible, null, 'd', true), ['d'])
  // Downwards and upwards the range includes both ends.
  assert.deepEqual(selectionRange(visible, 'b', 'd', true), ['b', 'c', 'd'])
  assert.deepEqual(selectionRange(visible, 'e', 'c', true), ['c', 'd', 'e'])
  assert.deepEqual(selectionRange(visible, 'c', 'c', true), ['c'])
  // An anchor no longer on screen (another page, a collapsed group) does not invent a range.
  assert.deepEqual(selectionRange(visible, 'gone', 'c', true), ['c'])
})
