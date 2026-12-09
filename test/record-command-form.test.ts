// A record command that declares a form schema (`RecordCommand.form`): the schema is the
// one its server handler checks, so the page refuses in the browser exactly what the route
// would refuse, in the same words. The variant page's save is the reference use.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formIssueMessages } from '../packages/ketsuite/src/modules/backend/forms.ts'
import { messages as backendMessages } from '../packages/ketsuite/src/modules/backend/messages.ts'
import { variantForm } from '../packages/ketsuite/src/modules/product_backend/screens/variant/form.ts'
import { variantPageDefinition } from '../packages/ketsuite/src/modules/product_backend/screens/variant/page.tsx'
import type { VariantPageData } from '../packages/ketsuite/src/modules/product_backend/screens/variant/types.ts'
import {
  recordCommandInput,
  recordIssueWording,
  type RecordContext,
} from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

const save = variantPageDefinition({ templateId: 'tpl', id: 'sku', lang: 'vi' }).commands!.save!
const context = {} as RecordContext<VariantPageData>
const posted = (fields: Record<string, string>): FormData => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return form
}
const prepared = (fields: Record<string, string>) =>
  recordCommandInput(save, save.input(posted(fields), context, {}))

test('record command form: a command without a schema sends what its input built', () => {
  const input = { name: 'Áo', tags: [] }
  const result = recordCommandInput({}, input)
  assert.ok(result.ok)
  assert.equal(result.input, input)
})

test('record command form: the variant save declares the schema its route checks', () => {
  assert.equal(save.form, variantForm)
  assert.equal(save.route, '/admin/product/templates/tpl/variants/sku')
})

test('record command form: a refused value is an issue on its field, worded by the backend', () => {
  const result = prepared({ defaultCode: 'AO-1', weight: 'nặng', volume: '0.5', uomId: 'unit' })
  assert.deepEqual(result, {
    ok: false,
    status: 422,
    message: null,
    issues: [
      {
        field: 'weight',
        code: 'type',
        messageKey: 'backend.validation.type',
        message: null,
        params: { expected: 'decimal', actual: 'string' },
      },
    ],
  })
  if (result.ok) return
  // The context ships these words (`formIssueMessages`), so the issue reads as `formRefusal` words it.
  for (const lang of ['vi', 'en'] as const) {
    const manifest = {
      messages: {
        [lang]: {
          'backend.validation.type': backendMessages[lang]!['validation.type']!,
          'backend.action.save': 'not a validation message',
          'product_backend.validation.type': 'not the backend module',
        },
      },
    }
    const messages = formIssueMessages(manifest, lang)
    assert.deepEqual(Object.keys(messages), ['backend.validation.type'])
    assert.equal(
      recordIssueWording(result.issues[0]!, { messages }),
      backendMessages[lang]!['validation.type'],
    )
  }
})

test('record command form: an accepted save sends only the fields the form posted', () => {
  // A viewer without `product.cost` gets no cost field: the input must not name the cost,
  // or the route would write zero over what it never showed. An emptied field is sent
  // empty, which the route reads as "clear".
  const result = prepared({
    __command: 'save',
    defaultCode: 'AO-1',
    barcode: '',
    weight: '0.250',
    volume: '0',
    uomId: 'unit',
    uomBarcode: '8938500000119',
  })
  assert.deepEqual(result, {
    ok: true,
    input: {
      defaultCode: 'AO-1',
      barcode: '',
      weight: '0.250',
      volume: '0',
      uomId: 'unit',
      uomBarcode: '8938500000119',
    },
  })
  const withCost = prepared({ defaultCode: 'AO-1', standardPrice: '61.50' })
  assert.deepEqual(withCost, { ok: true, input: { defaultCode: 'AO-1', standardPrice: '61.50' } })
})

test('record command form: keys outside the schema pass through, schema fields are normalized', () => {
  const input = {
    ...save.input(posted({ defaultCode: 'AO-1', weight: '1.5', uomId: 'unit' }), context, {}),
    id: 'rec-1',
    expectedRevisionId: 'rev-9',
    items: [{ productId: 'p1', surcharge: 0 }],
    locale: 'vi',
  }
  const result = recordCommandInput(save, input)
  assert.ok(result.ok)
  assert.equal(result.input.id, 'rec-1')
  assert.equal(result.input.expectedRevisionId, 'rev-9')
  assert.deepEqual(result.input.items, [{ productId: 'p1', surcharge: 0 }])
  assert.equal(result.input.locale, 'vi')
  assert.equal(result.input.defaultCode, 'AO-1')
  // A refused schema field still blocks the call.
  assert.equal(recordCommandInput(save, { ...input, weight: 'nặng' }).ok, false)
})
