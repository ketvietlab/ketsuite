import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { RecordPage } from '../packages/ketsuite/src/ui/record-page.tsx'

test('records keep their frame breadcrumbs unless the screen supplies its own context', () => {
  // Operational records outside Hospitality (partner, company, employee) still say where the reader is.
  const operational = renderToString(
    <RecordPage variant="operational" frame={{}} title="Create property" body="Property form" />,
  )
  assert.match(operational, /data-ui="page-context"/)
  const standalone = renderToString(<RecordPage frame={{}} title="Create property" body="Property form" />)
  assert.match(standalone, /data-ui="page-context"/)
  // A shell that already carries the trail, like Hospitality's, opts out explicitly.
  const shellContext = renderToString(
    <RecordPage variant="operational" context={null} title="Create property" body="Property form" />,
  )
  assert.doesNotMatch(shellContext, /data-ui="page-context"/)
  const explicit = renderToString(
    <RecordPage variant="operational" context="Explicit context" title="Property" body="Property form" />,
  )
  assert.match(explicit, /Explicit context/)
})
