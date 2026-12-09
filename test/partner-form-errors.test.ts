import assert from 'node:assert/strict'
import { test } from 'node:test'
import { translatedErrors } from '../packages/ketsuite/src/modules/partner_backend/routes.ts'

const words: Record<string, string> = {
  'partner_backend.field.name': 'Tên',
  'partner.error.required': 'Trường này là bắt buộc.',
  'partner.error.invalid': 'Dữ liệu chưa hợp lệ.',
}
const say = (key: string) => words[key] ?? key

test('a refused partner save leads with the field label, never the field key', () => {
  const result = { ok: false, errors: [{ field: 'name', code: 'partner.error.required' }] }
  assert.deepEqual(translatedErrors(result, say as never), ['Tên: Trường này là bắt buộc.'])
})

test('a field without a label shows the sentence alone', () => {
  const result = {
    ok: false,
    errors: [{ field: 'parentId', code: 'partner.error.required' }, { code: undefined }],
  }
  assert.deepEqual(translatedErrors(result, say as never), [
    'Trường này là bắt buộc.',
    'Dữ liệu chưa hợp lệ.',
  ])
})
