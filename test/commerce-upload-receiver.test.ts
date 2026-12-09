import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { defineModule, json, type ServeContext } from '@ketvietlab/ketjs'
import { receiveAttachment } from '../packages/ketsuite/src/modules/storage/routes.ts'
import { boot } from './fixtures/sale/commerce.ts'

const fileLimit = 5 * 1024 * 1024
const requestLimit = fileLimit + 64 * 1024
const header = (name: string, filename?: string) =>
  `--commerce-proof\r\nContent-Disposition: form-data; name="${name}"${filename ? `; filename="${filename}"` : ''}\r\n${filename ? 'Content-Type: image/png\r\n' : ''}\r\n`
const form = (size: number, suffix = '\r\n--commerce-proof--\r\n', prefix = '') =>
  Buffer.concat([
    Buffer.from(prefix + header('file', 'proof.png')),
    Buffer.alloc(size, 97),
    Buffer.from(suffix),
  ])
const temps = async () => (await readdir(tmpdir())).filter((name) => name.startsWith('ket-upload-'))

test('Commerce receiver: separate file/request budgets, chunked stream and pre-persistence cleanup', async (t) => {
  let storage: Awaited<ReturnType<ServeContext['storageOf']>> | undefined
  let declaredLength: unknown
  const probe = defineModule({
    name: 'commerce_upload_probe',
    depends: ['storage'],
    permissions: {
      owner: 'commerce_upload_probe',
      posture: 'projection/bridge',
      exemptions: {},
      bundles: {},
      functions: {},
    },
    routes: {
      '/commerce-upload-probe': {
        anonymous: true,
        handler: (ctx: ServeContext) => async (url, req) => {
          storage = await ctx.storageOf(url, req)
          declaredLength = req.headers['content-length']
          try {
            const attachment = await receiveAttachment(ctx, url, req, {
              resModel: 'sale.Collection',
              resId: 'receiver-test',
              public: false,
              maxBytes: requestLimit,
              ...(url.searchParams.has('legacy')
                ? {}
                : { maxFileBytes: fileLimit, maxParts: 3, maxHeaderBytes: 1024 }),
              onFields: () => {
                if (url.searchParams.has('reject')) throw new Error('domain validation failed')
              },
            })
            return json(attachment)
          } catch (error) {
            const code = String((error as { code?: string }).code ?? 'VALIDATION')
            return json(
              { code },
              { status: code === 'E_PAYLOAD_TOO_LARGE' ? 413 : code === 'E_MULTIPART_TYPE' ? 415 : 422 },
            )
          }
        },
      },
    },
  })
  const r = await boot(t, { probe: { modules: [probe], permissions: {} } })
  const send = async (
    bytes: Buffer,
    path = '',
    contentType = 'multipart/form-data; boundary=commerce-proof',
  ) => {
    let offset = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset === bytes.length) return controller.close()
        const end = Math.min(offset + 8192, bytes.length)
        controller.enqueue(bytes.subarray(offset, end))
        offset = end
      },
    })
    const init = { method: 'POST', headers: { 'content-type': contentType }, body, duplex: 'half' }
    return r.app.client.request(`/commerce-upload-probe${path}`, init)
  }
  const ok = await send(form(fileLimit))
  assert.equal(ok.status, 200, await ok.clone().text())
  const attachment = (await ok.json()) as { size: number; public: boolean; storeKey: string }
  assert.equal(attachment.size, fileLimit)
  assert.equal(attachment.public, false)
  assert.match(attachment.storeKey, /^blobs\/acme\//)
  assert.equal(declaredLength, undefined, 'test sends a chunked stream without Content-Length')
  const small = form(1)
  const exact = await send(Buffer.concat([small, Buffer.alloc(requestLimit - small.length, 120)]))
  assert.equal(exact.status, 200, await exact.clone().text())
  const legacy = await send(form(fileLimit + 1), '?legacy=1')
  assert.equal(legacy.status, 200, 'file ceiling is opt-in; previous receiver defaults stay unchanged')
  const rows = await r.app.adapter!.all('SELECT * FROM storage_attachment ORDER BY id')
  const keys = (await storage!.list('blobs/')).keys
  const beforeTemps = new Set(await temps())
  const denied = async (bytes: Buffer, status: number, path = '', type?: string) => {
    const response = await send(bytes, path, type)
    assert.equal(response.status, status, await response.clone().text())
    assert.deepEqual(await r.app.adapter!.all('SELECT * FROM storage_attachment ORDER BY id'), rows)
    assert.deepEqual(
      (await storage!.list('blobs/')).keys,
      keys,
      'failure must precede permanent object writes',
    )
    assert.deepEqual(
      (await temps()).filter((dir) => !beforeTemps.has(dir)),
      [],
      'partial spool removed',
    )
  }
  await denied(form(fileLimit + 1), 413)
  // The parser may reach its closing boundary before the rest of a chunked stream.
  // Even that epilogue counts against the same total encoded request ceiling.
  await denied(Buffer.concat([small, Buffer.alloc(requestLimit - small.length + 1, 120)]), 413)
  await denied(form(1024, ''), 422)
  await denied(form(10), 415, '', 'application/json')
  await denied(form(10), 422, '?reject=1')
  await denied(form(10, undefined, header('x'.repeat(1100)) + 'note\r\n'), 422)
  await denied(form(10, undefined, ['a', 'b', 'c'].map((name) => header(name) + 'note\r\n').join('')), 422)
})
