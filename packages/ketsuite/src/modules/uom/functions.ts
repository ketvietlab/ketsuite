import { KetError, asc, defineFn, eq, from, inArray, translator } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { compareQty, convertQty, roundTo, type Unit, type UomError } from './convert.ts'
import { UNIT_NAME_MAX } from './limits.ts'

const PRECISION_ID = 'product'

/**
 * The `search` and `limit` a relation picker sends, applied in memory.
 *
 * These lists are small and already fully loaded by the handler, so narrowing
 * here costs nothing and keeps the picker's contract — a `search` term and a
 * `limit` on every call — satisfiable without a second query path.
 */
const narrow = (rows: Row[], args: { search?: unknown; limit?: unknown }, fields: string[]): Row[] => {
  const needle = String(args.search ?? '')
    .trim()
    .toLocaleLowerCase()
  const matched = needle
    ? rows.filter((row) =>
        fields.some((field) =>
          String(row[field] ?? '')
            .toLocaleLowerCase()
            .includes(needle),
        ),
      )
    : rows
  const limit = Number(args.limit)
  return Number.isInteger(limit) && limit > 0 ? matched.slice(0, limit) : matched
}

const asUnit = (row: Row): Unit => ({
  id: String(row.id),
  parentPath: String(row.parentPath),
  absoluteFactor: Number(row.absoluteFactor),
  rounding: Number(row.rounding),
})

type UnitRow = {
  id: string
  name: string
  sequence: number
  relativeFactor: number
  relativeUomId: string | null
  absoluteFactor: number
  rounding: number
  parentPath: string
  active: boolean
  locked: boolean
}

function deriveTree(rows: UnitRow[]): { ok: true; rows: UnitRow[] } | { ok: false; errors: object[] } {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const state = new Map<string, 0 | 1 | 2>()
  const visit = (row: UnitRow): string | null => {
    if (state.get(row.id) === 2) return null
    if (state.get(row.id) === 1) return row.id
    state.set(row.id, 1)
    if (!row.relativeUomId) {
      if (row.relativeFactor !== 1) return `${row.id}: reference root must have relativeFactor 1`
      row.absoluteFactor = 1
      row.parentPath = `${row.id}/`
    } else {
      const parent = byId.get(row.relativeUomId)
      if (!parent) return `${row.id}: unknown relativeUomId ${row.relativeUomId}`
      const error = visit(parent)
      if (error) return error
      row.absoluteFactor = row.relativeFactor * parent.absoluteFactor
      row.parentPath = `${parent.parentPath}${row.id}/`
    }
    state.set(row.id, 2)
    return null
  }
  for (const row of rows) {
    if (!(row.relativeFactor > 0))
      return {
        ok: false,
        errors: [{ field: 'relativeFactor', code: 'uom.error.factorPositive', message: 'phải lớn hơn 0' }],
      }
    const error = visit(row)
    if (error)
      return {
        ok: false,
        errors: [
          {
            field: 'relativeUomId',
            code: 'uom.error.referenceLoop',
            message: error.includes('reference root')
              ? error
              : `cây đơn vị có vòng lặp hoặc cha không hợp lệ: ${error}`,
          },
        ],
      }
  }
  return { ok: true, rows }
}

export const functions: Record<string, FnSpec> = {
  /**
   * `search` and `limit` are what a relation picker sends on every keystroke, so
   * they are part of the signature rather than something a caller has to work
   * around. Both are optional: omitting them still returns the whole tree.
   */
  listUnits: defineFn({
    // `ids` is for the caller that already knows which units it needs: a page of
    // products wants the names behind its handful of uomIds, and reading every
    // unit in the tenant to build that map is the same mistake on a smaller
    // table.
    input: { rootId: 'id?', search: 'text?', ids: 'json?', limit: 'int?' },
    effects: ['read:uom.Unit'],
    agent: true,
    handler: async (ctx, args) => {
      const U = ctx.table('uom.Unit')
      const wanted = Array.isArray(args.ids) ? [...new Set(args.ids.map(String))] : null
      if (wanted && !wanted.length) return []
      let query = from(U).where(eq(U.active, true))
      if (wanted) query = query.where(inArray(U.id, wanted))
      const rows = await ctx.db.all(query.orderBy(asc(U.sequence), asc(U.name)))
      const inTree =
        args.rootId == null
          ? rows
          : rows.filter((row) => String(row.parentPath).split('/').filter(Boolean)[0] === args.rootId)
      return narrow(inTree, args, ['name'])
    },
  }),

  savePrecision: defineFn({
    input: { digits: 'int' },
    output: { ok: 'bool', errors: 'json?', digits: 'int?' },
    effects: ['read:uom.Precision', 'write:uom.Precision', 'read:uom.Unit'],
    idempotent: true,
    agent: true,
    handler: async (ctx, args) => {
      const digits = Number(args.digits)
      if (digits < 0 || digits > 12)
        return { ok: false, errors: [{ field: 'digits', message: 'phải nằm trong khoảng 0..12' }] }
      const existing = (await ctx.db.select('uom.Precision', { id: PRECISION_ID }))[0]
      const units = await ctx.db.select('uom.Unit')
      if (units.length && Number(existing?.digits ?? 2) !== digits)
        return {
          ok: false,
          errors: [
            {
              field: 'digits',
              message: 'precision phải được cấu hình trước khi tạo đơn vị và không thể đổi sau đó',
            },
          ],
        }
      if (existing) await ctx.db.update('uom.Precision', { id: PRECISION_ID }, { digits })
      else await ctx.db.insert('uom.Precision', { id: PRECISION_ID, digits })
      return { ok: true, digits }
    },
  }),

  saveUnit: defineFn({
    input: {
      id: 'id',
      name: 'text',
      relativeUomId: 'id?',
      relativeFactor: 'decimal',
      sequence: 'int?',
      active: 'bool?',
    },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:uom.Unit', 'write:uom.Unit', 'read:uom.Precision', 'write:uom.Precision'],
    idempotent: true,
    agent: true,
    handler: async (ctx: Ctx, args) => {
      if (args.relativeUomId === args.id)
        return {
          ok: false,
          errors: [
            {
              field: 'relativeUomId',
              code: 'uom.error.referenceLoop',
              message: 'một đơn vị không thể tham chiếu chính nó',
            },
          ],
        }
      const stored = await ctx.db.select('uom.Unit')
      const current = stored.find((row) => row.id === args.id)
      // A unit is picked by name on every document, so two may not share one.
      const name = String(args.name ?? '').trim()
      if (!name)
        return { ok: false, errors: [{ field: 'name', code: 'uom.error.nameRequired', message: 'bắt buộc' }] }
      if (
        stored.some(
          (row) => row.id !== args.id && String(row.name).trim().toLowerCase() === name.toLowerCase(),
        )
      )
        return { ok: false, errors: [{ field: 'name', code: 'uom.error.nameTaken', message: 'tên đã có' }] }
      // Quantities are kept to three decimals; a finer conversion would round away.
      if (/\.\d{4,}$/u.test(String(args.relativeFactor).trim()))
        return {
          ok: false,
          errors: [
            { field: 'relativeFactor', code: 'uom.error.factorDigits', message: 'tối đa 3 chữ số thập phân' },
          ],
        }
      // Archiving a unit another active unit counts in would leave that one counting nothing.
      if (
        current &&
        args.active === false &&
        stored.some((row) => row.active !== false && String(row.relativeUomId ?? '') === String(args.id))
      )
        return {
          ok: false,
          errors: [
            {
              field: 'active',
              code: 'uom.error.archiveCounted',
              message: 'còn đơn vị đang quy đổi từ đơn vị này',
            },
          ],
        }
      const precision = (await ctx.db.select('uom.Precision', { id: PRECISION_ID }))[0]
      const digits = precision ? Number(precision.digits) : 2
      const rounding = 10 ** -digits
      const conversionChanged =
        current &&
        (String(current.relativeUomId ?? '') !== String(args.relativeUomId ?? '') ||
          Number(current.relativeFactor) !== Number(args.relativeFactor))
      const lockedDescendant = conversionChanged
        ? stored.find(
            (row) =>
              row.id !== args.id &&
              Boolean(row.locked) &&
              String(row.parentPath).split('/').includes(String(args.id)),
          )
        : null
      if (conversionChanged && (current?.locked || lockedDescendant))
        return {
          ok: false,
          errors: [
            {
              field: 'relativeFactor',
              code: lockedDescendant ? 'uom.error.conversionUsedBelow' : 'uom.error.conversionLocked',
              params: lockedDescendant ? { unit: String(lockedDescendant.name ?? lockedDescendant.id) } : {},
              message: lockedDescendant
                ? `conversion identity ảnh hưởng đơn vị đã sử dụng ${String(lockedDescendant.id)}`
                : 'conversion identity đã được sử dụng và không thể đổi',
            },
          ],
        }
      const candidate: UnitRow = {
        id: String(args.id),
        name,
        sequence:
          args.sequence == null
            ? Math.min(Math.trunc(Number(args.relativeFactor) * 100), 1000)
            : Number(args.sequence),
        relativeFactor: Number(args.relativeFactor),
        relativeUomId: args.relativeUomId == null ? null : String(args.relativeUomId),
        absoluteFactor: 1,
        rounding,
        parentPath: '',
        active: args.active == null ? (current ? Boolean(current.active) : true) : Boolean(args.active),
        locked: current ? Boolean(current.locked) : false,
      }
      const rows = stored
        .filter((row) => row.id !== args.id)
        .map((row) => ({
          id: String(row.id),
          name: String(row.name),
          sequence: Number(row.sequence),
          relativeFactor: Number(row.relativeFactor),
          relativeUomId: row.relativeUomId == null ? null : String(row.relativeUomId),
          absoluteFactor: Number(row.absoluteFactor),
          rounding,
          parentPath: String(row.parentPath),
          active: Boolean(row.active),
          locked: Boolean(row.locked),
        }))
      rows.push(candidate)
      const derived = deriveTree(rows)
      if (!derived.ok) return derived

      await ctx.tx(async (tx) => {
        await tx.db.insertIfAbsent('uom.Precision', { id: PRECISION_ID, digits })
        for (const row of derived.rows) {
          const values = {
            name: row.name,
            sequence: row.sequence,
            relativeFactor: String(row.relativeFactor),
            relativeUomId: row.relativeUomId,
            absoluteFactor: String(row.absoluteFactor),
            rounding: String(row.rounding),
            parentPath: row.parentPath,
            locked: row.locked,
            active: row.active,
          }
          if (stored.some((old) => old.id === row.id)) await tx.db.update('uom.Unit', { id: row.id }, values)
          else await tx.db.insert('uom.Unit', { id: row.id, ...values })
        }
      })
      return { ok: true, id: args.id }
    },
  }),

  /**
   * A unit created from a relation picker (the product page's unit field): a typed name
   * becomes a new reference unit (factor 1, no parent), so a tenant with no unit yet can
   * make its first product. Boxes and cartons that count it are set up on the units screen,
   * and so is every change to a unit that exists: the picker's own **Edit** command is
   * refused here, because that screen keeps the rules for a unit in use. It keeps every rule
   * of `saveUnit` and the screen's name length. A refusal is thrown with its message in the
   * caller's language, because the picker shows an error it is answered with and would read
   * a returned `{ ok: false }` as a saved unit.
   */
  createUnit: defineFn({
    input: { id: 'id', name: 'text', lang: 'text?' },
    output: { id: 'id', name: 'text' },
    effects: ['read:uom.Unit', 'write:uom.Unit', 'read:uom.Precision', 'write:uom.Precision'],
    idempotent: true,
    handler: async (ctx: Ctx, args) => {
      const say = translator(ctx.manifest, args.lang === 'en' ? 'en' : 'vi')
      const refuse = (key: string, params: Record<string, unknown> = {}): never => {
        throw new KetError({ code: 'E_UOM_UNIT_REFUSED', module: 'uom', message: say(key, params) })
      }
      const name = String(args.name ?? '').trim()
      if ((await ctx.db.select('uom.Unit', { id: args.id })).length) refuse('uom.error.editOnScreen')
      if (name.length > UNIT_NAME_MAX) refuse('uom.error.nameLength', { max: UNIT_NAME_MAX })
      const saved = (await functions.saveUnit!.handler(ctx, { id: args.id, name, relativeFactor: '1' })) as {
        ok: boolean
        errors?: { code?: string }[]
      }
      if (!saved.ok) refuse(saved.errors?.[0]?.code ?? 'uom.error.nameRequired')
      return { id: args.id, name }
    },
  }),

  lockUnit: defineFn({
    input: { id: 'id' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:uom.Unit', 'write:uom.Unit'],
    idempotent: true,
    handler: async (ctx, args) => {
      const unit = (await ctx.db.select('uom.Unit', { id: args.id }))[0]
      if (!unit) return { ok: false, errors: [{ field: 'id', message: 'đơn vị không tồn tại' }] }
      await ctx.db.update('uom.Unit', { id: args.id }, { locked: true })
      return { ok: true, id: args.id }
    },
  }),

  convert: defineFn({
    input: { qty: 'float', fromId: 'id', toId: 'id' },
    output: { ok: 'bool', qty: 'float?', errors: 'json?', code: 'text?' },
    effects: ['read:uom.Unit'],
    agent: true,
    handler: async (ctx, args) => {
      const fromUnit = (await ctx.db.select('uom.Unit', { id: args.fromId }))[0]
      const toUnit = (await ctx.db.select('uom.Unit', { id: args.toId }))[0]
      if (!fromUnit || !toUnit)
        return {
          ok: false,
          errors: [{ field: fromUnit ? 'toId' : 'fromId', message: 'không có đơn vị nào mang id này' }],
        }
      try {
        return { ok: true, qty: convertQty(Number(args.qty), asUnit(fromUnit), asUnit(toUnit)) }
      } catch (error) {
        const problem = error as UomError
        return { ok: false, errors: [{ field: 'toId', message: problem.message }], code: problem.code }
      }
    },
  }),
}

export { compareQty, convertQty, roundTo }
