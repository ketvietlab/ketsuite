import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guardedRecordNavigation } from '../packages/ketsuite/src/ui/client/record-guarded-navigation.ts'

test('guarded related navigation: declining keeps the current record mounted', async () => {
  const record = { id: 'room' }
  let navigations = 0
  assert.equal(
    await guardedRecordNavigation({
      current: record,
      readCurrent: () => record,
      mayDiscard: async () => false,
      navigate: () => {
        navigations++
      },
    }),
    false,
  )
  assert.equal(navigations, 0)
})

test('guarded related navigation: a delayed answer cannot leave another record', async () => {
  const record = { id: 'room' }
  let current = record,
    navigations = 0
  let answer!: (value: boolean) => void
  const question = new Promise<boolean>((resolve) => {
    answer = resolve
  })
  const pending = guardedRecordNavigation({
    current: record,
    readCurrent: () => current,
    mayDiscard: () => question,
    navigate: () => {
      navigations++
    },
  })
  current = { id: 'another-room' }
  answer(true)
  assert.equal(await pending, false)
  assert.equal(navigations, 0)
})

test('guarded related navigation: accepting leaves the same record once', async () => {
  const record = { id: 'room' }
  let navigations = 0
  assert.equal(
    await guardedRecordNavigation({
      current: record,
      readCurrent: () => record,
      mayDiscard: async () => true,
      navigate: () => {
        navigations++
      },
    }),
    true,
  )
  assert.equal(navigations, 1)
})
