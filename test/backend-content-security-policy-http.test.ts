// The backend shell's documents load under the Content-Security-Policy KetJS sends.
//
// The shared faifo-design stylesheet embeds its Porto Faifo faces as `data:` WOFF2, and
// the shell restores the reader's theme with one inline script before paint. KetJS's
// default policy names no `font-src` and trusts scripts by nonce alone, so both were
// refused: every face fell back, and the theme script never ran.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestDeployment } from '@ketvietlab/ketjs/testing'
import { commerce } from '../packages/ketsuite/src/deployment.ts'

const directives = (policy: string): Map<string, string[]> =>
  new Map(
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...values]) => [name, values]),
  )

test('a backend document admits the embedded fonts and nonces its theme script', async (t) => {
  const app = await createTestDeployment(commerce, { worker: false })
  t.after(() => app.close())
  const scope = { company: 'acme', branches: null }
  let actor: string | undefined
  const call = (name: string, input: Record<string, unknown>) =>
    app.fixture.call(name, input, { scope, actor }).then((result) => result.value)
  await call('partner.savePartner', { id: 'acme-party', kind: 'company', name: 'ACME' })
  await call('company.saveCompany', { id: 'acme', code: 'ACME', partnerId: 'acme-party', currency: 'VND' })
  await call('user.createUser', {
    id: 'admin',
    login: 'admin',
    password: 'correct horse battery',
    name: 'Admin',
    defaultCompanyId: 'acme',
    superuser: true,
  })
  await call('user.grantCompany', { id: 'admin:acme', userId: 'admin', companyId: 'acme' })
  actor = 'admin'
  await app.client.login({ login: 'admin', password: 'correct horse battery' })

  const response = await app.client.get('/admin/product/templates')
  assert.equal(response.status, 200)
  const policy = response.headers.get('content-security-policy')
  assert.ok(policy, 'a backend document carries a Content-Security-Policy')
  const parsed = directives(policy)

  // Exactly the narrowest source that admits the embedded faces: no wildcard, no inline.
  assert.deepEqual(parsed.get('font-src'), ["'self'", 'data:'])
  for (const name of ['font-src', 'script-src', 'default-src']) {
    const values = parsed.get(name) ?? []
    assert.ok(!values.includes("'unsafe-inline'"), `${name} must not allow unsafe-inline`)
    assert.ok(
      !values.some((value) => value === '*' || value.includes('*')),
      `${name} must not use a wildcard`,
    )
  }

  // Every inline script of the document carries this response's nonce.
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1]
  assert.ok(nonce, 'script-src names a nonce')
  const body = await response.text()
  const inline = [...body.matchAll(/<script\b([^>]*)>(?!<\/script>)/g)].filter(
    ([, attributes]) => !/\bsrc=/.test(attributes) && !/type="application\/(?:ld\+)?json"/.test(attributes),
  )
  assert.ok(inline.length > 0, 'the document has inline scripts to check')
  assert.ok(
    body.includes("localStorage.getItem('ket.backend.theme')"),
    'the shell restores the theme before paint',
  )
  for (const [tag, attributes] of inline)
    assert.match(attributes, new RegExp(`\\bnonce="${nonce.replace(/[+/=]/g, (c) => `\\${c}`)}"`), tag)
})
