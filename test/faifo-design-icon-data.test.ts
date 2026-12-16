import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { glob } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// Faifo Design 0.7 draws an icon given by name only once that name is registered, and
// KetSuite registers none: a Faifo Design component is handed the icon itself, an export
// of `faifo-design/icons` (`icon: iconPlus`). A name passed anyway type-checks (the prop
// still accepts registered names) and only throws when the screen renders, which is how
// `icon: 'plus'` reached the CRM sales screens from a `.mjs` file no type check reads.
// This reads every KetSuite source, JavaScript included, and refuses a string literal in
// an icon prop of a call or element whose name is a Faifo Design component. KetSuite's
// own helpers (`icon('plus')`, `iconButton({ icon })`, `FlowButton({ icon })`) draw from
// their own glyph tables and take names by design; they are not Faifo Design components.

const authored = import.meta.url.endsWith('.ts')
const root = fileURLToPath(new URL(authored ? '../' : '../../', import.meta.url))

const SOURCES = ['packages/*/src/**/*.{ts,tsx,mjs,js}', 'packages/website-client/client/**/*.{ts,tsx,mjs,js}']
const SKIP = /\.d\.ts$|\.test\.[cm]?[jt]sx?$/

type IconByName = { line: number; component: string; prop: string; name: string }

/** The props that take an icon, and on which component a prop of another name does. */
const ICON_PROPS = new Set(['icon'])
const COMPONENT_ICON_PROPS: Record<string, string[]> = { Icon: ['name'], MediaLabel: ['placeholder'] }

/** The quote that opened the string ending at `end`, skipping escaped quotes. */
const stringStart = (source: string, end: number): number => {
  const quote = source[end] as string
  let i = end - 1
  for (;;) {
    i = source.lastIndexOf(quote, i)
    if (i <= 0 || source[i - 1] !== '\\') return i
    i -= 1
  }
}

/**
 * The name of the call or element a prop at `at` is written in: `Button` for
 * `Button({ …, icon: … })` and `ds.Button({ … })`, `Icon` for `<Icon … name="…" />`;
 * null when the prop sits in a nested object or anywhere else.
 */
const enclosingComponent = (source: string, at: number): string | null => {
  let depth = 0
  for (let i = at - 1; i >= 0; i--) {
    const c = source[i] as string
    if (c === '"' || c === "'" || c === '`') {
      i = stringStart(source, i)
      if (i < 0) return null
    } else if (c === ')' || c === ']' || c === '}') depth++
    else if (c === '(' || c === '[') {
      if (depth === 0) return null
      depth--
    } else if (c === '{') {
      if (depth > 0) {
        depth--
        continue
      }
      const before = source.slice(0, i).trimEnd()
      if (!before.endsWith('(')) return null
      return /([A-Za-z_$][\w$]*)\s*$/.exec(before.slice(0, -1))?.[1] ?? null
    } else if (depth === 0 && c === '<') {
      return /^<(?:[\w$]+\.)*([A-Z][\w$]*)/.exec(source.slice(i))?.[1] ?? null
    } else if (depth === 0 && c === '>' && source[i - 1] !== '=') return null
  }
  return null
}

/** Every icon given by name to one of `components` in `source`. */
const iconsByName = (source: string, components: ReadonlySet<string>): IconByName[] => {
  const found: IconByName[] = []
  const props = [...ICON_PROPS, ...Object.values(COMPONENT_ICON_PROPS).flat()].join('|')
  const shapes = [
    // `icon: 'plus'` in an argument object
    new RegExp(`(?<![\\w$.])(${props})\\s*:\\s*(['"\`])([^'"\`\\s]+)\\2`, 'g'),
    // `icon="plus"` and `icon={'plus'}` on an element
    new RegExp(`(?<![\\w$.-])(${props})=(?:\\{\\s*)?(['"\`])([^'"\`\\s]+)\\2`, 'g'),
  ]
  for (const shape of shapes) {
    for (const match of source.matchAll(shape)) {
      const [, prop, , name] = match as unknown as [string, string, string, string]
      const component = enclosingComponent(source, match.index)
      if (!component || !components.has(component)) continue
      if (!ICON_PROPS.has(prop) && !COMPONENT_ICON_PROPS[component]?.includes(prop)) continue
      found.push({ line: source.slice(0, match.index).split('\n').length, component, prop, name })
    }
  }
  return found.sort((a, b) => a.line - b.line)
}

/** The components the file can reach from Faifo Design: the package's own, and any it imports by name. */
const reachable = (source: string, designComponents: ReadonlySet<string>): Set<string> => {
  const names = new Set(designComponents)
  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]faifo-design(?:\/[^'"]*)?['"]/g)) {
    for (const part of (match[1] as string).split(',')) {
      const local = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.trim()
      if (local && /^[A-Z]/.test(local)) names.add(local)
    }
  }
  return names
}

test('the scanner names the Faifo Design component an icon prop belongs to', () => {
  const components = new Set(['Button', 'LinkButton', 'Icon', 'MediaLabel', 'EmptyState'])
  const source = [
    "LinkButton({ label: t('Tạo', 'Create'), href: k.href('new'), icon: 'plus' })",
    "ds.Button({ label, onClick: () => go({ to: 'x' }), icon: 'x' })",
    '<Icon size="small" name="check" />',
    "<Button label={label} onClick={() => run()} icon={'trash-2'} />",
    "MediaLabel({ label, placeholder: 'image' })",
    // Data, not icons for Faifo Design: helpers with their own glyphs, nested objects,
    // text placeholders and icon exports.
    "iconButton({ label, icon: 'x' })",
    "FlowButton({ label, icon: 'close' })",
    "defineModule({ menus: { crm: { icon: 'contact-round' } } })",
    'EmptyState({ title, actions: [Button({ label, icon: iconPlus })] })',
    "TextField({ placeholder: 'search' })",
    '<Button label="Bỏ" icon={iconX} />',
  ].join('\n')
  assert.deepEqual(iconsByName(source, components), [
    { line: 1, component: 'LinkButton', prop: 'icon', name: 'plus' },
    { line: 2, component: 'Button', prop: 'icon', name: 'x' },
    { line: 3, component: 'Icon', prop: 'name', name: 'check' },
    { line: 4, component: 'Button', prop: 'icon', name: 'trash-2' },
    { line: 5, component: 'MediaLabel', prop: 'placeholder', name: 'image' },
  ])
})

test('no KetSuite source gives a Faifo Design component an icon by name', async () => {
  const design = await import('faifo-design')
  const designComponents = new Set(Object.keys(design).filter((name) => /^[A-Z]/.test(name)))
  assert.ok(
    designComponents.has('LinkButton') && designComponents.has('Icon'),
    'faifo-design exports its components',
  )

  const problems: string[] = []
  let scanned = 0
  for (const pattern of SOURCES) {
    for await (const file of glob(pattern, { cwd: root })) {
      const path = file.replaceAll('\\', '/')
      if (SKIP.test(path)) continue
      scanned++
      const source = readFileSync(join(root, path), 'utf8')
      for (const found of iconsByName(source, reachable(source, designComponents))) {
        problems.push(`${path}:${found.line} ${found.component} ${found.prop}: '${found.name}'`)
      }
    }
  }
  assert.ok(scanned > 100, `scanned ${scanned} KetSuite sources`)
  assert.deepEqual(
    problems,
    [],
    'pass the icon from faifo-design/icons (icon: iconPlus); KetSuite registers no icon names',
  )
})
