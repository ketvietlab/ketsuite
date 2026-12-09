import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  designSystemHookRestyles,
  formatHookBaselineGrowth,
  formatHookRatchet,
  type HookBaseline,
  hookBaselineGrowth,
  HOOKS,
  hookRestyleRatchet,
} from 'faifo-design/contract'

/**
 * Stylesheets in this workspace that restyle a design-system element may only
 * become fewer. The hook list is the design system's own `HOOKS`, so a new
 * component is covered the day it ships.
 *
 * Scope: every stylesheet under `packages/` except the design system itself and
 * the Flow kit. `flow-ui` and `flow-client` are an owner-approved exception
 * (26-11-2026): Flow keeps its own stylesheet for the open-core kit and is not
 * part of the design-system refactor. Application modules outside this workspace
 * run the same check against their own baseline.
 */
const BASELINE = 'test/design-system-hook-baseline.json'
/** The target branch the baseline may only shrink against; CI sets it on pull requests. */
const BASE_REF = process.env.HOOK_BASELINE_BASE_REF
/**
 * The commit that introduced the baselines. Until the target branch has one, growth
 * is measured against this fixed copy, never against the baseline the change itself
 * brings. Merge the change that carries it with a merge commit so it stays reachable.
 */
const BOOTSTRAP_COMMIT = 'c9f0e17bde9f39249420ea1f9744e18577416e05'
const OUT_OF_SCOPE = /^packages\/(design-system|flow-ui|flow-client)\//u

const hooks = (css: string, known: readonly string[] = HOOKS) =>
  designSystemHookRestyles(css, known).map((restyle) => `${restyle.hook}:${restyle.line}`)

test('hook restyles: a declaration on a design-system subject, any property', () => {
  assert.deepEqual(hooks('.panel [data-ui="surface"] {\n  color: red;\n}'), ['surface:1'])
  assert.deepEqual(hooks("[data-ui='badge' i] { display: none }"), ['badge:1'])
  assert.deepEqual(hooks('[data-ui=tag] { gap: 0 }'), ['tag:1'])
  assert.deepEqual(hooks('.x :is([data-ui="badge"], [data-ui="tag"]) { opacity: 0.5 }'), ['badge:1', 'tag:1'])
  assert.deepEqual(
    hooks('@media (width < 40rem) {\n  .x {\n    & > [data-ui="icon"] { color: red }\n  }\n}'),
    ['icon:3'],
  )
})

test('hook restyles: every attribute form that selects a hook counts', () => {
  // Case-insensitive values, and any operator whose match includes a hook.
  assert.deepEqual(hooks('[data-ui="BADGE" i] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[DATA-UI="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="BADGE"] { color: red }'), [])
  assert.deepEqual(hooks('[data-ui^="bad"] { color: red }', ['badge', 'tag']), ['badge:1'])
  assert.deepEqual(hooks('[data-ui$="dge"] { color: red }', ['badge', 'tag']), ['badge:1'])
  assert.deepEqual(hooks('[data-ui*="a"] { color: red }', ['badge', 'tag', 'icon']), ['badge:1', 'tag:1'])
  assert.deepEqual(hooks('[data-ui|="section"] { color: red }', ['section', 'section-body', 'sections']), [
    'section:1',
    'section-body:1',
  ])
  assert.deepEqual(hooks('[data-ui~="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui^=""] { color: red }'), [])
  // A bare attribute selects every element the design system renders.
  assert.deepEqual(hooks('[data-ui] { color: red }', ['badge', 'tag']), ['badge:1', 'tag:1'])
  // :is() and :where() count through each argument's own subject.
  assert.deepEqual(hooks(':where([data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':is([data-ui="badge"] .mine) { color: red }'), [])
  assert.deepEqual(hooks(':is(.mine, .x > [data-ui="tag"]) { color: red }'), ['tag:1'])
  assert.deepEqual(hooks(':is(:not([data-ui="badge"])) { color: red }'), [])
  // The element itself must match the `of` list of :nth-child() and :nth-last-child().
  assert.deepEqual(hooks(':nth-child(1 of [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('.x > :nth-last-child(2n of .y, [data-ui="tag"]) { color: red }'), ['tag:1'])
  assert.deepEqual(hooks('[data-ui="section-body"] :nth-child(1 of .mine) { color: red }'), [])
  // Rules inside @starting-style style the element too.
  assert.deepEqual(hooks('@starting-style {\n  [data-ui="badge"] { opacity: 0 }\n}'), ['badge:2'])
  assert.deepEqual(hooks('.x [data-ui="badge"] {\n  @starting-style { opacity: 0 }\n}'), ['badge:1'])
})

test('hook restyles: the conditions of one compound all hold at once', () => {
  // A bare [data-ui] narrowed to an application hook selects only that hook.
  assert.deepEqual(hooks('[data-ui][data-ui="app-widget"] { color: red }', ['badge', 'tag']), [])
  assert.deepEqual(hooks('[data-ui][data-ui="badge"] { color: red }', ['badge', 'tag']), ['badge:1'])
  assert.deepEqual(hooks('[data-ui^="ba"][data-ui$="dge"] { color: red }', ['badge', 'bar', 'edge']), [
    'badge:1',
  ])
  assert.deepEqual(hooks('[data-ui="badge"]:is([data-ui="tag"]) { color: red }', ['badge', 'tag']), [])
  // An :is() alternative without a hook does not narrow the compound it sits in.
  assert.deepEqual(hooks('[data-ui="badge"]:is(.a, [data-ui="tag"]) { color: red }', ['badge', 'tag']), [
    'badge:1',
  ])
  assert.deepEqual(hooks('[data-ui="badge"]:where(.a) { color: red }', ['badge', 'tag']), ['badge:1'])
})

test('hook restyles: @scope roots count through :scope, & and bare declarations', () => {
  assert.deepEqual(hooks('@scope ([data-ui="badge"]) {\n  :scope { color: red }\n}'), ['badge:2'])
  assert.deepEqual(hooks('@scope ([data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('@scope ([data-ui="badge"]) { & > * { color: red } }'), ['badge:1'])
  assert.deepEqual(hooks('.x {\n  @scope ([data-ui="tag"]) { :scope { color: red } }\n}'), ['tag:2'])
  assert.deepEqual(hooks('@scope (.card) { [data-ui="badge"] { color: red } }'), ['badge:1'])
  // Descendants of the root, the limit, and a nested rule's own subject are other elements.
  assert.deepEqual(hooks('@scope ([data-ui="badge"]) { .mine { color: red } }'), [])
  assert.deepEqual(hooks('@scope ([data-ui="badge"]) { :scope .mine { color: red } }'), [])
  assert.deepEqual(hooks('@scope ([data-ui="badge"]) { .a { :scope > & { color: red } } }'), [])
  assert.deepEqual(hooks('@scope (.card) to ([data-ui="badge"]) { :scope { color: red } }'), [])
})

test('hook restyles: the @scope root is read from the prelude, never from a comment or the limit', () => {
  assert.deepEqual(hooks('@scope /* ( */ ([data-ui="badge"]) { :scope { color: red } }'), ['badge:1'])
  assert.deepEqual(hooks('@scope/* x */([data-ui="badge"]) to (.y) { color: red }'), ['badge:1'])
  // Without a root, a hook named only in `to (...)` is the limit, not what is styled.
  assert.deepEqual(hooks('@scope to ([data-ui="badge"]) { :scope { color: red } }'), [])
  assert.deepEqual(hooks('@scope to ([data-ui="badge"]) { color: red }'), [])
})

test('hook restyles: :not() removes only the hooks it rules out for certain', () => {
  assert.deepEqual(hooks('[data-ui^="ba"]:not([data-ui="badge"]) { color: red }', ['badge', 'bar']), [
    'bar:1',
  ])
  assert.deepEqual(hooks('[data-ui="badge"]:not([data-ui]) { color: red }'), [])
  assert.deepEqual(hooks('[data-ui="badge"]:not(.a, [data-ui="badge"]) { color: red }'), [])
  assert.deepEqual(hooks('[data-ui="badge"]:not(*[data-ui="BADGE" i]) { color: red }'), [])
  assert.deepEqual(hooks('[data-ui="badge"]:not([data-ui="b\\61 dge"]) { color: red }'), [])
  // A class, an ancestor or another hook in :not() may leave the hook selected.
  assert.deepEqual(hooks('[data-ui="badge"]:not(.disabled) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"]:not([data-ui="badge"].on) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"]:not(.x [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"]:not([data-ui] [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"]:not([data-ui="tag"]) { color: red }'), ['badge:1'])
})

test('hook restyles: brackets, commas and combinators inside strings or escapes are not syntax', () => {
  assert.deepEqual(hooks(':is([aria-label=")"], [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':is([aria-label="("], [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':is(.a\\)\\(, [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':nth-child(1 of [title=" of "], [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[title="x > y"] [data-ui="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[aria-label="/* x */"] [data-ui="badge"] { color: red }'), ['badge:1'])
  // The same structure with plain text behaves the same, and a hook spelled inside a string is text.
  assert.deepEqual(hooks(':is([aria-label="Close"], [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':is([aria-label=",)"], .x) { color: red }'), [])
  assert.deepEqual(hooks(':is([aria-label="a, [data-ui=badge]"]) { color: red }'), [])
  assert.deepEqual(hooks('[data-ui="badge"] [title="a + b"] { color: red }'), [])
  assert.deepEqual(hooks('[data-ui="badge"]:not([title=")"], [data-ui="badge"]) { color: red }'), [])
})

test('hook restyles: characters beyond the Basic Multilingual Plane keep offsets and lines', () => {
  // An emoji is two UTF-16 code units; masking it as one would shift every later offset.
  assert.deepEqual(hooks('/* theme */ [data-ui="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('/* 🎨 */ [data-ui="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('/* 🎨🎨🎨 */\n\n[data-ui="badge"] { color: red }'), ['badge:3'])
  // A rule's line is where its prelude starts, the same with or without the emoji.
  assert.deepEqual(hooks('/* a\nb */ .x,\n[data-ui="badge"] { color: red }'), ['badge:2'])
  assert.deepEqual(hooks('/* 🎨\n🎨 */ .x,\n[data-ui="badge"] { color: red }'), ['badge:2'])
  assert.deepEqual(hooks('[title="🎨"] [data-ui="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':is([aria-label="🎨)"], [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('.a\\🎨 [data-ui="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"]::before { content: "🎨"; color: red }'), ['badge:1'])
  // The selector and line a report names are the ones written after the emoji.
  const [restyle] = designSystemHookRestyles('/* 🎨 */\n.x [data-ui="badge"] { color: red }', HOOKS)
  assert.deepEqual([restyle?.selector, restyle?.line], ['.x [data-ui="badge"]', 2])
  // An emoji inside a string is text: a hook spelled there is not a hook.
  assert.deepEqual(hooks('[title="🎨 [data-ui=badge]"] { color: red }'), [])
})

test('hook restyles: a comment between simple selectors is not a descendant combinator', () => {
  // Without whitespace a comment only separates tokens: the badge stays the subject.
  assert.deepEqual(hooks('[data-ui="badge"]/**/.t1 { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"]/* 🎨 */.t1 { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"]/* a *//* b */:hover { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"].a/**/.t1 { color: red }'), ['badge:1'])
  // A comment after `.` or `:` drops out of the token stream too, so these are `.t1` and `:hover`.
  assert.deepEqual(hooks('[data-ui="badge"]./**/t1 { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('.t1 [data-ui="badge"]:/**/hover { color: red }'), ['badge:1'])
  // Whitespace on either side of the comment is a combinator, and the subject is `.t1`.
  assert.deepEqual(hooks('[data-ui="badge"] /**/.t1 { color: red }'), [])
  assert.deepEqual(hooks('[data-ui="badge"]/**/ .t1 { color: red }'), [])
  assert.deepEqual(hooks('[data-ui="badge"]\n/* 🎨 */\n.t1 { color: red }'), [])
  // A comment opening the rule, inside a function or before `of` is not syntax either.
  assert.deepEqual(hooks('/* 🎨 */[data-ui="badge"]/**/.t1 { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':is(/**/[data-ui="badge"]/**/.t1/**/) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':is([data-ui="badge"] /**/.t1) { color: red }'), [])
  assert.deepEqual(hooks(':nth-child(2n/**/of/**/[data-ui="badge"]) { color: red }'), ['badge:1'])
  // `/**/` inside an attribute string is text and joins nothing.
  assert.deepEqual(hooks('[title="a/**/b"][data-ui="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge/**/"] { color: red }'), [])
  // The selector a report names drops the comment; the line is still the prelude's.
  const [restyle] = designSystemHookRestyles(
    '/* 🎨\n🎨 */\n[data-ui="badge"]/* 🎨 */.t1 { color: red }',
    HOOKS,
  )
  assert.deepEqual([restyle?.selector, restyle?.line], ['[data-ui="badge"].t1', 3])
})

test('hook ratchet: a comment joining a hook and a class in an application stylesheet fails', () => {
  const file = 'packages/ketsuite/src/modules/backend/design/auth.css'
  const source = readFileSync(file, 'utf8')
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as HookBaseline
  assert.ok(!baseline[file]?.includes('badge'), `${file} must not list badge for this check to mean anything`)
  const line = source.split('\n').length + (source.endsWith('\n') ? 0 : 1)
  const ratchet = (rule: string) =>
    hookRestyleRatchet([{ file, source: `${source}${source.endsWith('\n') ? '' : '\n'}${rule}\n` }], HOOKS, {
      [file]: baseline[file] ?? [],
    }).added.map(({ hook, line: at }) => `${hook}:${at}`)
  assert.deepEqual(ratchet('[data-ui="badge"]/* 🎨 */.t1 { color: red }'), [`badge:${line}`])
  assert.deepEqual(ratchet('[data-ui="badge"] /* 🎨 */.t1 { color: red }'), [])
})

test('hook ratchet: a new pair after an emoji comment in an application stylesheet fails', () => {
  const file = 'packages/ketsuite/src/modules/backend/design/auth.css'
  const source = readFileSync(file, 'utf8')
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as HookBaseline
  assert.ok(!baseline[file]?.includes('badge'), `${file} must not list badge for this check to mean anything`)
  const line = source.split('\n').length + (source.endsWith('\n') ? 0 : 1)
  for (const comment of ['/* theme */', '/* 🎨 */']) {
    const sheet = {
      file,
      source: `${source}${source.endsWith('\n') ? '' : '\n'}${comment} [data-ui="badge"] { color: red }\n`,
    }
    const report = hookRestyleRatchet([sheet], HOOKS, { [file]: baseline[file] ?? [] })
    assert.deepEqual(
      report.added.map(({ hook, line: at }) => `${hook}:${at}`),
      [`badge:${line}`],
      comment,
    )
  }
})

test('hook restyles: at-rule and pseudo-class names compare case-insensitively', () => {
  assert.deepEqual(hooks('@MEDIA all { [data-ui="badge"] { color: red } }'), ['badge:1'])
  assert.deepEqual(hooks('@Supports (display: grid) { [data-ui="badge"] { color: red } }'), ['badge:1'])
  assert.deepEqual(hooks('@SCOPE ([data-ui="badge"]) { :SCOPE { color: red } }'), ['badge:1'])
  assert.deepEqual(hooks(':IS([data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"]:NOT([data-ui]) { color: red }'), [])
  // A block that holds no style rules stays skipped whatever its case.
  assert.deepEqual(hooks('@FONT-FACE { [data-ui="badge"] { color: red } }'), [])
})

test('hook restyles: CSS escapes are decoded before comparing hooks', () => {
  assert.deepEqual(hooks('[data-ui="b\\61 dge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="b\\000061dge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui=b\\61 dge] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-\\75 i="badge"] { color: red }'), ['badge:1'])
  // An escape that decodes to another value, or a quote kept inside the value, does not match.
  assert.deepEqual(hooks('[data-ui="b\\62 dge"] { color: red }'), [])
  assert.deepEqual(hooks('[data-ui="badge\\"]"] { color: red }'), [])
  assert.deepEqual(hooks('[data-\\75 x="badge"] { color: red }'), [])
})

test('hook restyles: a namespace prefix selects the HTML attribute only when it allows no namespace', () => {
  assert.deepEqual(hooks('[|data-ui="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[*|data-ui="badge"] { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[*|data-ui|="badge"] { color: red }', ['badge', 'card']), ['badge:1'])
  assert.deepEqual(hooks('[|data-ui] { color: red }', ['badge', 'card']), ['badge:1', 'card:1'])
  assert.deepEqual(hooks('[data-ui="badge"]:not([*|data-ui="badge"]) { color: red }'), [])
  // A named namespace never holds an HTML attribute, so these select no hook.
  assert.deepEqual(
    hooks('@namespace svg url(http://www.w3.org/2000/svg); [svg|data-ui="badge"] { color: red }'),
    [],
  )
  assert.deepEqual(hooks('[data-ui="badge"]:not([svg|data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui|="badge"] { color: red }', ['badge', 'card']), ['badge:1'])
})

test('hook restyles: escaped pseudo-class, keyword and at-rule names read as written out', () => {
  assert.deepEqual(hooks(':\\69 s([data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':\\69s([data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':\\77 here([data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('.list > :\\69 s([data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':nth-child(2n of [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks(':\\6e th-child(2n \\6f f [data-ui="badge"]) { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"]:\\6e ot([data-ui]) { color: red }'), [])
  assert.deepEqual(hooks('.row:\\68 as([data-ui="badge"]) { color: red }'), [])
  assert.deepEqual(hooks('@\\6d edia all { [data-ui="badge"] { color: red } }'), ['badge:1'])
  assert.deepEqual(hooks('@\\73 cope ([data-ui="badge"]) { :\\73 cope { color: red } }'), ['badge:1'])
  // An `&` in a string or an escape is not the nesting selector, so the rule
  // still styles the parent's descendants.
  assert.deepEqual(hooks('[data-ui="badge"] { *:not([title="&"]) { color: red } }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"] { *:not(.x\\&) { color: red } }'), ['badge:1'])
  // An escape that decodes to another name stays that other pseudo-class.
  assert.deepEqual(hooks(':\\69 x([data-ui="badge"]) { color: red }'), [])
  assert.deepEqual(hooks(':\\68 over([data-ui="badge"]) { color: red }'), [])
  assert.deepEqual(hooks('@\\66 ont-face { [data-ui="badge"] { color: red } }'), [])
})

test('hook restyles: a sibling combinator reaches another element', () => {
  assert.deepEqual(hooks('[data-ui="badge"] + :not([data-ui]) { color: red }'), [])
  assert.deepEqual(hooks('[data-ui="badge"] ~ * { color: red }'), [])
  assert.deepEqual(hooks('.x [data-ui="badge"] + .mine { color: red }'), [])
  // A sibling that is a hook is itself the subject; universal siblings share the hook's parent.
  assert.deepEqual(hooks('[data-ui="badge"] + [data-ui="tag"] { color: red }'), ['tag:1'])
  assert.deepEqual(hooks('[data-ui="badge"] > * + * { color: red }'), ['badge:1'])
  assert.deepEqual(hooks('[data-ui="badge"] > :first-child ~ * { color: red }'), ['badge:1'])
})

test('hook restyles: the application’s own elements and tokens are not counted', () => {
  // The subject is the app's element, merely placed inside or beside a component.
  assert.deepEqual(hooks('[data-ui="section-body"] .product-list { padding: 4px }'), [])
  assert.deepEqual(hooks('.row:has([data-ui="badge"]) { gap: 4px }'), [])
  assert.deepEqual(hooks('.divider:not([data-ui="badge"]) { margin: 0 }'), [])
  // A hook the design system does not render belongs to the application.
  assert.deepEqual(hooks('[data-ui="mail-indicator-icon"] { color: red }'), [])
  // Setting a token the component reads is theming, and an empty rule declares nothing.
  assert.deepEqual(hooks('[data-ui="surface"] { --admin-gap: 4px }'), [])
  assert.deepEqual(hooks('[data-ui="surface"] { }'), [])
  // Comments and strings never count as selectors.
  assert.deepEqual(
    hooks('/* [data-ui="surface"] { color: red } */ .x::before { content: "[data-ui=\\"tag\\"]" }'),
    [],
  )
})

test('hook ratchet: a new pair and a stale entry both fail, naming file, selector and fix', () => {
  const sheets = [
    {
      file: 'a.css',
      source: '[data-ui="surface"] { color: red }\n.x [data-ui="badge"] { color: red }',
    },
    { file: 'b.css', source: '.mine { color: red }' },
  ]
  const baseline: HookBaseline = { 'a.css': ['surface'], 'b.css': ['tag'] }
  const report = hookRestyleRatchet(sheets, HOOKS, baseline)
  assert.deepEqual(report.current, { 'a.css': ['badge', 'surface'] })
  assert.deepEqual(report.added, [
    { file: 'a.css', hook: 'badge', line: 2, selector: '.x [data-ui="badge"]' },
  ])
  assert.deepEqual(report.stale, [{ file: 'b.css', hook: 'tag' }])
  const message = formatHookRatchet(report, 'baseline.json')
  assert.match(message, /a\.css:2 {2}\[data-ui="badge"\] {2}\.x \[data-ui="badge"\]/)
  assert.match(message, /Change the component in packages\/faifo-design/)
  assert.match(message, /baseline\.json lists restyles that are gone/)
  assert.match(message, /b\.css {2}tag/)
  const held = hookRestyleRatchet(sheets, HOOKS, { 'a.css': ['badge', 'surface'] })
  assert.equal(formatHookRatchet(held, 'baseline.json'), '')
})

test('hook baseline: an entry the target branch does not list fails, naming it', () => {
  const base: HookBaseline = { 'a.css': ['surface'] }
  assert.deepEqual(hookBaselineGrowth({ 'a.css': ['surface'] }, base), [])
  assert.deepEqual(hookBaselineGrowth({}, base), [])
  const grown = hookBaselineGrowth({ 'a.css': ['badge', 'surface'], 'b.css': ['tag'] }, base)
  assert.deepEqual(grown, [
    { file: 'a.css', hook: 'badge' },
    { file: 'b.css', hook: 'tag' },
  ])
  const message = formatHookBaselineGrowth(grown, 'baseline.json', 'origin/develop')
  assert.match(message, /baseline\.json lists restyles that origin\/develop does not/)
  assert.match(message, /a\.css {2}badge/)
  assert.match(message, /packages\/faifo-design/)
  assert.equal(formatHookBaselineGrowth([], 'baseline.json', 'origin/develop'), '')
})

test('stylesheets outside the design system only restyle its elements where the baseline allows', () => {
  // Tracked stylesheets only: the build writes generated CSS into ignored source
  // directories, and the ratchet must read the same files before and after a build.
  const files = execFileSync('git', ['ls-files', '-z', '--', 'packages/**/*.css'], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => file && !OUT_OF_SCOPE.test(file))
    .sort()
  assert.ok(files.length > 0, 'the scan found no stylesheet; the glob or the working directory moved')
  assert.ok(
    files.every((file) => !/^packages\/(design-system|flow-ui|flow-client)\//u.test(file)),
    'out-of-scope packages leaked into the scan',
  )
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as HookBaseline
  for (const [file, listed] of Object.entries(baseline))
    assert.deepEqual(
      listed,
      [...new Set(listed)].sort(),
      `${BASELINE}: ${file} must list unique hooks in order`,
    )
  const report = hookRestyleRatchet(
    files.map((file) => ({ file, source: readFileSync(file, 'utf8') })),
    HOOKS,
    baseline,
  )
  assert.equal(formatHookRatchet(report, BASELINE), '')
})

test('the hook baseline only shrinks against the target branch', (t) => {
  if (!BASE_REF) {
    t.skip('HOOK_BASELINE_BASE_REF is not set; CI sets it to the pull request target branch')
    return
  }
  const git = (args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe' })
  const exists = (args: string[]) => {
    try {
      git(args)
      return true
    } catch {
      return false
    }
  }
  // The merge base is what this change started from: an entry it does not list was
  // added by this change, whatever the target branch did since.
  const mergeBase = git(['merge-base', 'HEAD', BASE_REF]).trim()
  let reference = mergeBase
  let label = `the merge base with ${BASE_REF}`
  if (!exists(['cat-file', '-e', `${mergeBase}:./${BASELINE}`])) {
    assert.ok(
      exists(['merge-base', '--is-ancestor', BOOTSTRAP_COMMIT, 'HEAD']) &&
        exists(['cat-file', '-e', `${BOOTSTRAP_COMMIT}:./${BASELINE}`]),
      `${BASE_REF} has no ${BASELINE} and the bootstrap commit ${BOOTSTRAP_COMMIT} with its baseline is not ` +
        'in this history, so the baseline has nothing to shrink against. Fetch full history, or restore the commit.',
    )
    reference = BOOTSTRAP_COMMIT
    label = `the bootstrap baseline at ${BOOTSTRAP_COMMIT.slice(0, 9)}`
  }
  const base = JSON.parse(git(['show', `${reference}:./${BASELINE}`])) as HookBaseline
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as HookBaseline
  assert.equal(formatHookBaselineGrowth(hookBaselineGrowth(baseline, base), BASELINE, label), '')
})
