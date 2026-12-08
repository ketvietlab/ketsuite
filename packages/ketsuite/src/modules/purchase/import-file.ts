// Bounded CSV/XLSX decoder, promoted from the Commerce import prototype.
import { inflateRawSync } from 'node:zlib'
const reject = (): never => {
  throw new Error('price-file-invalid')
}
const decode = (value: string): string =>
  value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, v) =>
    v[0] === '#'
      ? String.fromCodePoint(v[1]!.toLowerCase() === 'x' ? parseInt(v.slice(2), 16) : Number(v.slice(1)))
      : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[v]!,
  )
// Limits default to the price import's; the product import reads larger files and tab-separated cells
// pasted from a spreadsheet.
// onRow optionally reports the 1-based source position of each returned nonempty row.
// CSV uses the physical starting line; XLSX requires unambiguous row/cell coordinates.
export const csvRows = (
  text: string,
  {
    maxBytes = 65536,
    maxRows = 501,
    delimiter = ',',
    onRow,
  }: { maxBytes?: number; maxRows?: number; delimiter?: string; onRow?: (sourceRow: number) => void } = {},
) => {
  if (typeof text !== 'string' || Buffer.byteLength(text) > maxBytes) reject()
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false
  const push = () => {
    row.push(cell.trim())
    cell = ''
    closed = false
  }
  let line = 1,
    rowLine = 1
  const end = () => {
    push()
    if (row.some(Boolean)) {
      rows.push(row)
      onRow?.(rowLine)
    }
    row = []
    if (rows.length > maxRows) reject()
  }
  const source = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (quoted) {
      if (c === '"') {
        if (source[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else {
        cell += c
        if (c === '\n') line++
      }
      continue
    }
    if (c === delimiter) {
      push()
      continue
    }
    if (c === '\n') {
      end()
      rowLine = ++line
      continue
    }
    if (c === '"') {
      if (cell || closed) reject()
      quoted = true
      continue
    }
    if (closed && c.trim()) reject()
    if (!closed) cell += c
  }
  if (quoted) reject()
  if (cell || row.length || closed) end()
  return rows
}
export const spreadsheetRows = (
  bytes: Buffer,
  filename: string,
  {
    maxBytes = 96000,
    maxRows = 501,
    maxColumns = 9,
    onRow,
  }: { maxBytes?: number; maxRows?: number; maxColumns?: number; onRow?: (sourceRow: number) => void } = {},
) => {
  if (bytes.length > maxBytes) reject()
  if (/\.csv$/i.test(filename))
    return csvRows(new TextDecoder('utf-8', { fatal: true }).decode(bytes), {
      maxBytes,
      maxRows,
      onRow,
    })
  if (!/\.xlsx$/i.test(filename)) reject()
  const files = new Map<string, string>()
  let total = 0,
    eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--)
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  if (eocd < 0 || bytes.readUInt16LE(eocd + 4) || bytes.readUInt16LE(eocd + 6)) reject()
  const count = bytes.readUInt16LE(eocd + 10)
  let offset = bytes.readUInt32LE(eocd + 16)
  if (!count || count > 64) reject()
  for (let entry = 0; entry < count; entry++) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) reject()
    const flags = bytes.readUInt16LE(offset + 8),
      method = bytes.readUInt16LE(offset + 10),
      compressed = bytes.readUInt32LE(offset + 20),
      size = bytes.readUInt32LE(offset + 24),
      n = bytes.readUInt16LE(offset + 28),
      extra = bytes.readUInt16LE(offset + 30),
      comment = bytes.readUInt16LE(offset + 32),
      local = bytes.readUInt32LE(offset + 42)
    if (
      flags & 1 ||
      ![0, 8].includes(method) ||
      offset + 46 + n + extra + comment > bytes.length ||
      local + 30 > bytes.length ||
      bytes.readUInt32LE(local) !== 0x04034b50 ||
      size > 1048576
    )
      reject()
    const name = bytes.subarray(offset + 46, offset + 46 + n).toString('utf8'),
      start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28)
    if (
      files.has(name) ||
      name.includes('..') ||
      /vbaProject|externalLinks/i.test(name) ||
      start + compressed > bytes.length
    )
      reject()
    const data =
      method === 8
        ? inflateRawSync(bytes.subarray(start, start + compressed), {
            maxOutputLength: 1048576,
          })
        : bytes.subarray(start, start + compressed)
    total += data.length
    if (data.length !== size || total > 2097152) reject()
    files.set(name, data.toString('utf8'))
    offset += 46 + n + extra + comment
  }
  // Accept one data worksheet, no macros, external references, formulas or implicit sheet selection.
  const sheets = [...files].filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
  if (sheets.length !== 1) reject()
  const xml = sheets[0]![1],
    strings = files.get('xl/sharedStrings.xml') ?? ''
  if (/<!DOCTYPE|<!ENTITY|<(?:\w+:)?f[\s/>]/i.test(xml + strings)) reject()
  const textOf = (s: string) =>
    [...s.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1]!)).join('')
  const shared = [...strings.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]!))
  const rows: string[][] = []
  let previousRow = 0
  for (const match of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const sourceRow = Number(match[1]!.match(/\br="(\d+)"/)?.[1])
    if (onRow && (!Number.isSafeInteger(sourceRow) || sourceRow <= previousRow || sourceRow > 1048576))
      reject()
    previousRow = sourceRow
    const row: string[] = []
    for (const cell of (match[2] ?? '').matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const ref = cell[1]!.match(/\br="([A-Z]+)\d+"/)?.[1]
      if (!ref) reject()
      if (onRow && Number(cell[1]!.match(/\br="[A-Z]+(\d+)"/)?.[1]) !== sourceRow) reject()
      let col = 0
      for (const c of ref!) col = col * 26 + c.charCodeAt(0) - 64
      if (col > maxColumns || row[col - 1] !== undefined) reject()
      const type = cell[1]!.match(/\bt="([^"]+)"/)?.[1],
        raw = cell[2]!.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? ''
      if (type && !['s', 'inlineStr', 'n', 'str'].includes(type)) reject()
      const value = type === 's' ? shared[Number(raw)] : type === 'inlineStr' ? textOf(cell[2]!) : decode(raw)
      if (value === undefined) reject()
      row[col - 1] = value
    }
    if (row.some(Boolean)) {
      rows.push(Array.from({ length: Math.max(maxColumns, row.length) }, (_, i) => row[i] ?? ''))
      onRow?.(sourceRow)
    }
    if (rows.length > maxRows) reject()
  }
  return rows
}
export const priceImportColumns = [
  'vendor',
  'product',
  'minQty',
  'price',
  'lead',
  'validFrom',
  'validTo',
  'vendorCode',
  'id',
]
