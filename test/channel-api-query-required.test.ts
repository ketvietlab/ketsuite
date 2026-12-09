import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compose, defineModule, text, type JsonSchema } from '@ketvietlab/ketjs'
import { defineChannelRoute, routesOf } from '../packages/ketsuite/src/modules/channel_api/core.ts'
import { openApiDocument } from '../packages/ketsuite/src/modules/channel_api/openapi.ts'

type Parameter = { name: string; in: string; required: boolean; schema: JsonSchema }
type Operation = {
  parameters: Parameter[]
  security: unknown[]
  responses: unknown
  'x-ket-capability': unknown
  'x-ket-auth': string
}

const response = { type: 'object', properties: { ok: { type: 'boolean' } } }
const capability = { key: 'probe.items', action: 'read' }
const operation = (query?: JsonSchema) => {
  const owner = defineModule({ name: 'channel_api', version: '1.0.0', reserves: ['/api/staff/v1/'] })
  const probe = defineModule({
    name: 'probe',
    depends: ['channel_api'],
    compatible: { channel_api: '^1' },
    routes: routesOf(
      defineChannelRoute({
        profile: 'staff',
        method: 'GET',
        path: 'query-probe/{id}',
        operationId: 'staff.probe.query',
        auth: 'required',
        capability,
        request: {
          params: { type: 'object', properties: { id: { type: 'string' } } },
          headers: { type: 'object', properties: { 'X-Probe': { type: 'string' } }, required: ['X-Probe'] },
          ...(query ? { query } : {}),
        },
        responses: { '200': response },
        handler: async () => text('ok'),
      }),
    ),
  })
  return openApiDocument(compose([owner, probe], { companies: true }), 'staff').paths['/query-probe/{id}']
    .get as Operation
}

test('Staff producer marks only query properties in the request required list', () => {
  const productId = { type: 'string', minLength: 1 }
  const quantity = { type: 'integer', minimum: 1 }
  const uomId = { type: 'string' }
  const query = {
    type: 'object',
    properties: { productId, quantity, uomId },
    required: ['productId', 'quantity'],
  }
  const before = structuredClone(query)
  assert.deepEqual(
    operation(query).parameters.filter((parameter) => parameter.in === 'query'),
    [
      { name: 'productId', in: 'query', required: true, schema: productId },
      { name: 'quantity', in: 'query', required: true, schema: quantity },
      { name: 'uomId', in: 'query', required: false, schema: uomId },
    ],
  )
  assert.deepEqual(query, before, 'publishing must not mutate the route contract')
})

test('Staff producer preserves optional queries and absent query contracts', () => {
  for (const extra of [{}, { required: [] }]) {
    const nested = { type: 'object', properties: { child: { type: 'string' } }, required: ['child'] }
    assert.deepEqual(
      operation({ type: 'object', properties: { filter: nested }, ...extra }).parameters.filter(
        (parameter) => parameter.in === 'query',
      ),
      [{ name: 'filter', in: 'query', required: false, schema: nested }],
    )
  }
  for (const query of [undefined, { type: 'object', required: ['notDeclared'] }]) {
    assert.deepEqual(
      operation(query).parameters.filter((parameter) => parameter.in === 'query'),
      [],
    )
  }
})

test('query publication preserves path/header requirements, auth and response schemas', () => {
  const held = operation({ type: 'object', properties: { id: { type: 'string' } } })
  assert.deepEqual(
    held.parameters.map(({ name, in: location, required }) => ({ name, location, required })),
    [
      { name: 'id', location: 'path', required: true },
      { name: 'id', location: 'query', required: false },
      { name: 'X-Probe', location: 'header', required: true },
    ],
  )
  assert.deepEqual(held.security, [{ staffBearer: [] }, { staffCookie: [] }, { staffGateway: [] }])
  assert.deepEqual(held['x-ket-capability'], capability)
  assert.equal(held['x-ket-auth'], 'required')
  assert.deepEqual(held.responses, {
    '200': { description: 'Success', content: { 'application/json': { schema: response } } },
  })
})
