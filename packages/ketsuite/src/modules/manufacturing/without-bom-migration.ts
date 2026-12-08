import { isDeepStrictEqual } from 'node:util'
import {
  confirmManualMigration,
  planMigration,
  renderSql,
  schemaFromManifest,
  verifyPhysicalSchema,
} from '@ketvietlab/ketjs'
import type { Adapter, Manifest } from '@ketvietlab/ketjs'

/** A reviewed plan cannot safely apply to this database; runtime/I/O failures stay distinct. */
export class ManufacturingMigrationRefusedError extends Error {}

/**
 * Orders made without a BOM (M11): `manufacturing_production.bomId` drops NOT NULL, which the
 * schema cannot do on its own. Explicit and operator-owned; never invoked by a request or module
 * load. A deployment's reviewed release migration takes the same transition on PostgreSQL.
 */
export async function migrateProductionWithoutBom(adapter: Adapter, manifest: Manifest) {
  if (!['sqlite', 'postgres'].includes(adapter.name))
    throw new ManufacturingMigrationRefusedError('Unsupported Manufacturing migration adapter')
  return adapter.tx(async (tx) => {
    const checked = await verifyPhysicalSchema(tx, manifest)
    if (checked.markerIssues.length)
      throw new ManufacturingMigrationRefusedError('Manufacturing migration refuses physical schema drift')
    if (checked.ok && checked.markerMatchesManifest) return { state: 'already-applied' as const }
    if (!checked.applied)
      throw new ManufacturingMigrationRefusedError(
        'Migrate a fresh database normally before applying Manufacturing changes',
      )
    const target = schemaFromManifest(manifest)
    const normalized = structuredClone(checked.applied)
    const previous = normalized.tables.manufacturing_production
    const next = target.tables.manufacturing_production
    if (!previous || !next)
      throw new ManufacturingMigrationRefusedError('Manufacturing order schema is missing')
    const field = 'bomId'
    if (!previous.columns[field] || next.columns[field]?.optional !== true)
      throw new ManufacturingMigrationRefusedError('Unexpected Manufacturing order BOM contract')
    const held = previous.columns[field]!.optional === true
    previous.columns[field] = { ...previous.columns[field]!, optional: true }
    if (!isDeepStrictEqual(previous, next))
      throw new ManufacturingMigrationRefusedError(
        'Unrelated Manufacturing order migration requires a separate plan',
      )
    const additions = planMigration(normalized, target)
    // The tables M11 adds beside it (lines added, made to order, records of use), and the optional
    // column a record used below zero keeps, are created by the same plan; anything else is its own
    // migration.
    const m11 = (op: (typeof additions)[number]) =>
      'table' in op &&
      (([
        'manufacturing_added_component',
        'manufacturing_make_to_order',
        'manufacturing_consumption_report',
      ].includes(op.table) &&
        ['CREATE_TABLE', 'CREATE_INDEX'].includes(op.op)) ||
        (op.op === 'ADD_COLUMN' && op.table === 'manufacturing_production_move' && op.column === 'short'))
    if (additions.some((op) => !m11(op)))
      throw new ManufacturingMigrationRefusedError('Unrelated schema changes require a separate migration')
    if (held) {
      // The column already takes null (a release migration dropped it); only the marker is behind.
    } else if (tx.name === 'postgres') {
      await tx.exec('ALTER TABLE manufacturing_production ALTER COLUMN "bomId" DROP NOT NULL')
    } else {
      const schema = await tx.all(
        "SELECT type, name, sql FROM sqlite_master WHERE tbl_name = 'manufacturing_production' AND sql IS NOT NULL",
      )
      const table = schema.find((row) => row.type === 'table')
      if (!table) throw new ManufacturingMigrationRefusedError('Manufacturing order table is missing')
      // Preserve the original declaration, including constraints outside the model registry.
      let ddl = String(table.sql).replace(
        /^CREATE TABLE (?:"manufacturing_production"|manufacturing_production)/iu,
        'CREATE TABLE "manufacturing_production__without_bom"',
      )
      if (!ddl.includes('"manufacturing_production__without_bom"'))
        throw new ManufacturingMigrationRefusedError('Unsupported Manufacturing table declaration')
      const declared = ddl
      ddl = ddl.replace(/("bomId"\s+TEXT)\s+NOT NULL/iu, '$1')
      // A declaration this does not recognise would rebuild the table as it was and still confirm.
      if (ddl === declared)
        throw new ManufacturingMigrationRefusedError('Unsupported Manufacturing BOM column declaration')
      // Reject inbound physical foreign keys: DROP TABLE can run cascades under SQLite.
      for (const row of await tx.all(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )) {
        const name = String(row.name).replaceAll('"', '""')
        if (
          (await tx.all(`PRAGMA foreign_key_list("${name}")`)).some(
            (fk) => fk.table === 'manufacturing_production',
          )
        )
          throw new ManufacturingMigrationRefusedError(
            'Manufacturing migration needs an operator plan for inbound physical foreign keys',
          )
      }
      const columns = (await tx.all('PRAGMA table_info("manufacturing_production")'))
        .map((row) => `"${String(row.name).replaceAll('"', '""')}"`)
        .join(', ')
      await tx.exec(ddl)
      await tx.exec(
        `INSERT INTO manufacturing_production__without_bom (${columns}) SELECT ${columns} FROM manufacturing_production`,
      )
      await tx.exec('DROP TABLE manufacturing_production')
      await tx.exec('ALTER TABLE manufacturing_production__without_bom RENAME TO manufacturing_production')
      for (const item of schema.filter((row) => row.type !== 'table')) await tx.exec(String(item.sql))
      const rebuilt = (await tx.all('PRAGMA table_info("manufacturing_production")')).find(
        (row) => row.name === field,
      )
      if (!rebuilt || Number(rebuilt.notnull) !== 0)
        throw new ManufacturingMigrationRefusedError('Manufacturing order BOM column still refuses null')
    }
    for (const statement of renderSql(additions, tx)) await tx.exec(statement)
    await confirmManualMigration(tx, manifest)
    return { state: 'applied' as const }
  })
}
