import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { sqliteAdapter } from '@ketvietlab/ketjs'
import { verifyPassword } from '@ketvietlab/ketsuite'
import { ensureDevelopmentAdmin } from '../packages/ketsuite/src/development.ts'
import { VERSION, scaffoldKetsuite } from '../packages/ketsuite/src/scaffold/index.ts'

test('KetSuite scaffold writes the packaged app and safe development scripts', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'ketsuite-scaffold-'))
  const target = join(parent, 'my-suite')
  try {
    const output = scaffoldKetsuite('my_suite', target)
    assert.ok(output.some((line) => line.includes('npm install && npm run dev')))
    const pkg = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'))
    // The scaffold has to pin the version this repository ships. Which version
    // that is belongs in package.json, not in a literal here that a release has
    // to remember to move.
    const shipped = JSON.parse(await readFile('package.json', 'utf8')).version
    assert.equal(pkg.dependencies['@ketvietlab/ketsuite'], `^${shipped}`)
    // `ketsuite --version` prints the same constant, so it cannot fall behind the release.
    assert.equal(VERSION, shipped)
    // KetJS has its own version line, so the app asks for the KetJS release the package
    // itself depends on rather than reusing the KetSuite number.
    const suite = JSON.parse(await readFile('packages/ketsuite/package.json', 'utf8'))
    assert.equal(pkg.dependencies['@ketvietlab/ketjs'], `^${suite.dependencies['@ketvietlab/ketjs']}`)
    // A generated app is one product, commerce unless asked, and every command it
    // runs names that product, so `ket` and `ketsuite serve` reach the same database.
    assert.equal(pkg.scripts.dev, 'ketsuite serve --deployment commerce --dev-admin')
    assert.equal(pkg.scripts.start, 'ketsuite serve --deployment commerce')
    const workspace = await readFile(join(target, 'ket.workspace.mjs'), 'utf8')
    assert.match(workspace, /import \{ commerce \} from '@ketvietlab\/ketsuite\/deployment'/)
    assert.match(workspace, /export const deployments = \[commerce\]/)
    assert.throws(() => scaffoldKetsuite('my_suite', target), /refusing to overwrite/)
    assert.throws(() => scaffoldKetsuite('My-Suite', join(parent, 'invalid')), /invalid app name/)

    const hotel = join(parent, 'hotel')
    scaffoldKetsuite('hotel', hotel, 'hospitality')
    const hotelPkg = JSON.parse(await readFile(join(hotel, 'package.json'), 'utf8'))
    assert.equal(hotelPkg.scripts.start, 'ketsuite serve --deployment hospitality')
    assert.match(await readFile(join(hotel, 'ket.workspace.mjs'), 'utf8'), /\[hospitality\]/)
    // The development composition is not a product anyone should ship.
    assert.throws(() => scaffoldKetsuite('everything', join(parent, 'dev'), 'dev'), /one product/)
  } finally {
    await rm(parent, { recursive: true, force: true })
  }
})

test('development bootstrap creates admin/admin once on an empty SQLite database', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ketsuite-dev-admin-'))
  const database = join(dir, 'ketsuite.db')
  // Not a spread of `process.env`: this test is named after SQLite, and the
  // Postgres CI job sets DATABASE_URL for every step it runs — which the packaged
  // app rightly refuses, because it only knows how to open SQLite. Inheriting the
  // ambient environment made a test about one database fail because of another.
  const env = {
    ...process.env,
    DATABASE_URL: undefined,
    KET_SQLITE: database,
    KET_STORAGE_DIR: join(dir, 'storage'),
  }
  try {
    assert.equal(await ensureDevelopmentAdmin(undefined, env), 'created')
    assert.equal(await ensureDevelopmentAdmin(undefined, env), 'exists')

    const adapter = sqliteAdapter(database)
    await adapter.open()
    try {
      const rows = await adapter.all('SELECT login, "passwordHash", superuser FROM user_user')
      assert.equal(rows.length, 1)
      assert.equal(rows[0]?.login, 'admin')
      assert.equal(rows[0]?.superuser, 1)
      assert.equal(await verifyPassword('admin', String(rows[0]?.passwordHash)), true)
    } finally {
      await adapter.close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('the CLI answers to faifosuite and keeps ketsuite as an alias during the rename', async () => {
  // docs/rename/faifosuite-plan.md, section 3.1: both bins run the same entry until G8.
  const suite = JSON.parse(await readFile('packages/ketsuite/package.json', 'utf8'))
  assert.equal(suite.bin.faifosuite, './dist/cli.js')
  assert.equal(suite.bin.ketsuite, suite.bin.faifosuite)
})
