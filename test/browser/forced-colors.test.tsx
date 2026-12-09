import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// The browser lane (browser.yml), not the HTTP and unit gate. Faifo Design forced-colours contract,
// measured on the real catalogue (`npm run design:system`) after its islands hydrate: under
// `forced-colors: active` the browser drops shadows and tinted fills, so every core control keeps its
// edge, keyboard focus and selected/current/pressed/disabled/invalid state as an outline or border in
// a system colour. Focus on a control that already shows a state stays distinct from both. A FaifoGrid
// cell that was edited, or edited and invalid, differs from a plain cell without colour. Normal light
// and dark rendering of the same pages is unchanged by the forced-colours rules.
const browser =
  process.env.KET_BROWSER_BIN ??
  (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : '/usr/bin/google-chrome')
const catalogueServer = resolve('.build/apps/design-system/serve.js')

type Json = Record<string, unknown>

/** In-page helpers shared by every probe. */
const helpers = `
  const css = (element, pseudo) => getComputedStyle(element, pseudo || null);
  const one = (selector) => { const element = document.querySelector(selector); if (!element) throw new Error('missing ' + selector); return element; };
  const outline = (element, pseudo) => { const s = css(element, pseudo); return s.outlineStyle === 'none' ? 'none' : s.outlineStyle + ' ' + s.outlineWidth + ' ' + s.outlineColor + ' ' + s.outlineOffset; };
  const edge = (element) => { const s = css(element); return s.borderInlineStartStyle + ' ' + s.borderInlineStartWidth + ' ' + s.borderInlineStartColor; };
  const system = (name, property) => { const probe = document.createElement('i'); const root = document.querySelector('[data-faifo-design]'); probe.style.outlineStyle = 'solid'; probe.style.borderStyle = 'solid'; probe.style[property] = name; root.append(probe); const value = css(probe)[property]; probe.remove(); return value; };
`

/** Each page of the catalogue, the island that must have hydrated, and what to read there. */
const pages: Record<string, { path: string; ready: string; probe: string }> = {
  actions: {
    path: '/components/actions',
    ready: '#button [data-ui="action"]',
    probe: `({
      button: outline(one('[data-ui="action"][data-variant="secondary"][data-size="default"]:not(:disabled, [aria-pressed], [data-loading])')),
      primary: outline(one('[data-ui="action"][data-variant="primary"]')),
      iconButton: outline(one('button[data-ui="action"][data-icon-only="true"]')),
      linkButton: outline(one('a[data-ui="action"][data-variant="tertiary"]:not([data-icon-only])')),
      pressed: outline(one('[data-ui="action"][aria-pressed="true"]')),
      disabled: outline(one('[data-ui="action"]:disabled:not([data-loading])')) + ' / ' + css(one('[data-ui="action"]:disabled:not([data-loading])')).color,
    })`,
  },
  fields: {
    path: '/components/fields',
    ready: '#field',
    probe: `({
      invalid: outline(one('#database-key')),
    })`,
  },
  controls: {
    path: '/components/form-controls',
    ready: '#selection-controls',
    probe: `(() => {
      const field = (selector) => one(selector);
      const track = (id) => one('#' + id).closest('[data-ui="switch-control"]').querySelector('[data-ui="switch-track"]');
      const enabled = '[data-ui="field-control"]:not(:disabled, [aria-invalid="true"], [data-appearance="embedded"])';
      const dateBox = one('#invalid-date-entry').closest('[data-ui="date-field-control"]');
      const plainDate = [...document.querySelectorAll('[data-ui="date-field-control"]')].find((box) => !box.querySelector('[aria-invalid="true"]'));
      return {
        text: outline(field('input[type="text"]' + enabled)),
        select: outline(field('select' + enabled)),
        textarea: outline(field('textarea' + enabled)),
        disabledField: outline(field('[data-ui="field-control"]:disabled:not([type="checkbox"], [type="radio"], [data-appearance="embedded"])')),
        checkbox: css(one('#priority')).appearance,
        switchOn: css(track('notify')).backgroundColor + ' / ' + css(track('notify'), '::after').backgroundColor,
        switchDisabled: css(track('archived-lock')).borderTopColor + ' / ' + css(track('archived-lock'), '::after').backgroundColor,
        switchInvalid: outline(track('consent')),
        switchPlain: outline(track('selected-only')),
        dateBox: outline(plainDate),
        dateEntries: [...plainDate.querySelectorAll('[data-appearance="embedded"]')].map((entry) => outline(entry)).join(','),
        dateInvalid: outline(dateBox),
        dateInvalidEntries: [...dateBox.querySelectorAll('[data-appearance="embedded"]')].map((entry) => outline(entry)).join(','),
      };
    })()`,
  },
  navigation: {
    path: '/components/navigation',
    ready: '[data-ui="tabs"][data-pattern="tabs"]',
    probe: `({
      tabActive: outline(one('[data-ui="tabs"] [data-ui="tab"][data-active="true"]')),
      tabIdle: outline(one('[data-ui="tabs"] [data-ui="tab"]:not([data-active="true"])')),
      navActive: outline(one('[data-ui="nav-item"][aria-current="page"]')),
      navPlain: outline(one('[data-ui="nav-item"]:not([aria-current], [data-active="true"])')),
    })`,
  },
  structure: {
    path: '/components/application-structure',
    ready: '[data-ui="navigation-item"]',
    probe: `({
      appNavActive: outline(one('[data-ui="navigation-item"][data-active="true"]')),
      appNavPlain: outline(one('[data-ui="navigation-item"]:not([data-active="true"])')),
    })`,
  },
  interactions: {
    path: '/components/interactions',
    ready: '#faifo-table [data-ui="ft-row"]',
    probe: `(() => {
      const row = (state) => one('#faifo-table [data-ui="ft-row"]' + state);
      const plain = row(':not([data-selected="true"], [data-current="true"])');
      return {
        ktSelected: outline(row('[data-selected="true"]').firstElementChild),
        ktCurrent: edge(row('[data-current="true"]').firstElementChild),
        ktPlain: outline(plain.firstElementChild) + ' / ' + edge(plain.firstElementChild),
        menuPanel: outline(one('[data-ui="menu-panel"]')),
        modalSheet: outline(one('[data-ui="modal-sheet"]')),
        dialog: outline(one('[data-ui="dialog"]')),
        relation: outline(one('[data-ui="relation-trigger"]')),
      };
    })()`,
  },
  workspace: {
    path: '/components/record-workspace',
    ready: '#workspace-master-detail [data-ui="resource-list-item"][data-current="true"]',
    probe: `(() => {
      const item = one('#workspace-master-detail [data-ui="resource-list-item"][data-current="true"]');
      return { rlCurrent: outline(item), rlCurrentEdge: edge(item) };
    })()`,
  },
  operations: {
    path: '/components/data-operations',
    ready: '#faifo-grid [data-ui="fg-body"] [data-ui="fg-cell"][data-editable="true"]',
    probe: `(() => {
      const cell = (selector) => one('#faifo-grid [data-ui="fg-body"] ' + selector);
      return {
        rlSelected: outline(one('[data-ui="resource-list-item"][data-selected="true"]')),
        rlPlain: outline(one('[data-ui="resource-list-item"]:not([data-selected="true"], [data-current="true"])')),
        kgPlain: outline(cell('[data-ui="fg-cell"][data-kg-key="description"][data-type="text"]:not([data-dirty], [data-invalid])')),
        kgDirty: outline(cell('[data-ui="fg-cell"][data-dirty="true"]:not([data-invalid])')),
        kgDirtyMark: css(cell('[data-ui="fg-cell"][data-dirty="true"]:not([data-invalid])'), '::before').borderTopStyle,
        kgDirtyInvalid: outline(cell('[data-ui="fg-cell"][data-dirty="true"][data-invalid="true"]')),
        kgDirtyInvalidMark: css(cell('[data-ui="fg-cell"][data-dirty="true"][data-invalid="true"]'), '::before').borderTopStyle,
      };
    })()`,
  },
}

// Everything forced-colours rules could change if they leaked out of their media query.
const normalProbe = `(() => {
  const keys = ['outlineStyle', 'outlineWidth', 'outlineColor', 'outlineOffset', 'borderInlineStartStyle', 'borderInlineStartWidth', 'borderInlineStartColor', 'borderTopColor', 'backgroundColor', 'color', 'boxShadow', 'appearance'];
  const snapshot = {};
  let index = 0;
  for (const element of document.querySelectorAll('[data-faifo-design] [data-ui]')) {
    if (index++ > 4000) break;
    for (const pseudo of [null, '::before', '::after']) {
      const s = getComputedStyle(element, pseudo);
      snapshot[index + ':' + element.dataset.ui + (pseudo || '')] = keys.map((key) => s[key]).join('|');
    }
  }
  return snapshot;
})()`

/** Removes the forced-colours sheet, and any forced-colors media query elsewhere, from the live stylesheets. */
const dropForcedColorRules = `(() => {
  let removed = 0;
  const walk = (list) => {
    for (let index = list.cssRules.length - 1; index >= 0; index--) {
      const rule = list.cssRules[index];
      if (rule instanceof CSSMediaRule && /forced-colors/.test(rule.conditionText)) { list.deleteRule(index); removed++; }
      else if (rule instanceof CSSImportRule && rule.href.endsWith('/forced-colors.css')) { list.deleteRule(index); removed++; }
      else if (rule instanceof CSSImportRule) { if (rule.styleSheet) walk(rule.styleSheet); }
      else if (rule.cssRules) walk(rule);
    }
  };
  for (const sheet of document.styleSheets) { try { walk(sheet); } catch {} }
  return removed;
})()`

const freePort = () =>
  new Promise<number>((resolvePort, reject) => {
    const server = createServer()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close((error) => (error ? reject(error) : resolvePort(port)))
    })
  })

class Cdp {
  private id = 0
  private readonly pending = new Map<number, (message: Json) => void>()
  private readonly socket: WebSocket
  private constructor(socket: WebSocket) {
    this.socket = socket
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as Json
      const held = this.pending.get(Number(message.id))
      if (!held) return
      this.pending.delete(Number(message.id))
      held(message)
    })
  }

  static async connect(url: string): Promise<Cdp> {
    const socket = new WebSocket(url)
    await new Promise<void>((ready, reject) => {
      socket.addEventListener('open', () => ready(), { once: true })
      socket.addEventListener('error', () => reject(new Error('CDP websocket failed')), { once: true })
    })
    return new Cdp(socket)
  }

  async send(method: string, params: Json = {}): Promise<Json> {
    const id = ++this.id
    const message = await new Promise<Json>((answer) => {
      this.pending.set(id, answer)
      this.socket.send(JSON.stringify({ id, method, params }))
    })
    if (message.error) throw new Error(`${method}: ${JSON.stringify(message.error)}`)
    return (message.result as Json | undefined) ?? {}
  }

  async evaluate<Value>(expression: string): Promise<Value> {
    const response = await this.send('Runtime.evaluate', {
      expression: `(() => { ${helpers}; return ${expression}; })()`,
      returnByValue: true,
      awaitPromise: true,
    })
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails))
    return (response.result as Json).value as Value
  }

  async key(key: 'Enter' | 'Tab' | 'Escape'): Promise<void> {
    const code = key === 'Enter' ? 13 : key === 'Escape' ? 27 : 9
    for (const type of ['keyDown', 'keyUp'])
      await this.send('Input.dispatchKeyEvent', {
        type,
        key,
        code: key,
        windowsVirtualKeyCode: code,
        ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}),
      })
  }

  close(): void {
    this.socket.close()
  }
}

const waitFor = async (check: () => Promise<boolean>, message: () => string) => {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (await check().catch(() => false)) return
    await delay(50)
  }
  throw new Error(message())
}

const stop = async (child: ChildProcess) => {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise((done) => child.once('exit', done))
  child.kill('SIGKILL')
  await Promise.race([exited, delay(5000)])
}

test('browser: catalogue controls keep edges, focus and states in forced colours', {
  // On a developer's machine without Chrome this skips; in CI a missing browser must fail.
  skip: process.env.CI ? false : !existsSync(browser),
}, async () => {
  assert.ok(existsSync(catalogueServer), `build the catalogue first: ${catalogueServer}`)
  const directory = mkdtempSync(join(tmpdir(), 'ket-forced-colors-'))
  const [appPort, debugPort] = [await freePort(), await freePort()]
  let diagnostics = ''
  const keep = (chunk: Buffer) => {
    diagnostics = `${diagnostics}${chunk.toString('utf8')}`.slice(-8192)
  }
  const app = spawn(process.execPath, [catalogueServer], {
    env: { ...process.env, PORT: String(appPort) },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  app.stderr?.on('data', keep)
  const chrome = spawn(
    browser,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1440,1200',
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${join(directory, 'profile')}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )
  chrome.stderr?.on('data', keep)
  let cdp: Cdp | null = null
  try {
    const origin = `http://127.0.0.1:${appPort}`
    await waitFor(
      async () => (await fetch(`${origin}/components/actions`)).ok,
      () => `catalogue failed to start: ${diagnostics}`,
    )
    await waitFor(
      async () => (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok,
      () => `Chrome failed to start: ${diagnostics}`,
    )
    const target = (await (
      await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })
    ).json()) as Json
    const client = await Cdp.connect(String(target.webSocketDebuggerUrl))
    cdp = client
    await client.send('Page.enable')
    await client.send('Runtime.enable')
    await client.send('Emulation.setFocusEmulationEnabled', { enabled: true })

    const open = async (name: keyof typeof pages, theme: string, forced: boolean) => {
      const page = pages[name]
      await client.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'forced-colors', value: forced ? 'active' : 'none' }],
      })
      await client.send('Page.navigate', { url: `${origin}${page.path}?theme=${theme}` })
      await waitFor(
        async () =>
          (await client.evaluate<boolean>(
            `document.readyState === 'complete' && Boolean(document.querySelector(${JSON.stringify(page.ready)}))`,
          )) === true,
        () => `${page.path} did not load or hydrate`,
      )
      assert.equal(await client.evaluate<boolean>(`matchMedia('(forced-colors: active)').matches`), forced)
      // A real key press makes the programmatic focus below keyboard focus.
      await client.key('Tab')
    }

    /** Keyboard focus on an element; returns the outline of what draws the ring. */
    const focus = (selector: string, drawn = selector) =>
      client.evaluate<string>(`(() => {
        const element = one(${JSON.stringify(selector)});
        element.focus({ focusVisible: true });
        return (document.activeElement === element ? '' : 'not-focused ') + outline(one(${JSON.stringify(drawn)}));
      })()`)

    /** Edits a FaifoGrid cell with the keyboard, as a person would. */
    const editCell = async (selector: string, value: string) => {
      await client.evaluate(`one(${JSON.stringify(`#faifo-grid [data-ui="fg-body"] ${selector}`)}).focus()`)
      await client.key('Enter')
      await waitFor(
        async () =>
          (await client.evaluate<string>(`document.activeElement?.dataset.ui ?? ''`)) === 'fg-editor',
        () => `no editor opened for ${selector}`,
      )
      await client.evaluate(`document.activeElement.select()`)
      await client.send('Input.insertText', { text: value })
      await client.key('Enter')
    }

    // Normal light and dark: the forced-colours rules change nothing on these pages.
    for (const theme of ['light', 'dark']) {
      for (const name of Object.keys(pages) as (keyof typeof pages)[]) {
        await open(name, theme, false)
        const before = await client.evaluate<Record<string, string>>(normalProbe)
        const removed = await client.evaluate<number>(dropForcedColorRules)
        assert.ok(removed >= 1, `${theme} ${name}: no forced-colours rules were loaded`)
        const after = await client.evaluate<Record<string, string>>(normalProbe)
        assert.ok(Object.keys(before).length > 60, `${theme} ${name}: normal probe saw too few elements`)
        assert.deepEqual(before, after, `${theme} ${name}: forced-colours rules leaked into normal rendering`)
      }
    }

    // Forced colours.
    const errors: string[] = []
    const expect = (name: string, actual: string, pattern: RegExp) => {
      if (!pattern.test(actual)) errors.push(`${name}: ${actual} !~ ${pattern}`)
    }
    const literal = (value: string) => value.replace(/[()]/g, '\\$&')
    await open('actions', 'light', true)
    const color = await client.evaluate<Record<string, string>>(
      `(() => { const out = {}; for (const name of ['Highlight', 'ButtonText', 'CanvasText', 'GrayText']) for (const property of ['outlineColor', 'borderTopColor', 'backgroundColor', 'color']) out[name + ':' + property] = system(name, property); return out; })()`,
    )
    const line = (style: string, width: number, name: string, offset?: number) =>
      new RegExp(
        `^${style} ${width}px ${literal(color[`${name}:outlineColor`])} ${offset === undefined ? '-?\\d+px' : `${offset}px`}$`,
      )
    const edgeOf = (name: string) => line('solid', 1, name)
    const stateRing = line('solid', 2, 'Highlight', -2)
    const focusRing = new RegExp(`^solid 2px ${literal(color['Highlight:outlineColor'])} (0|2)px$`)
    const stateFocusRing = line('double', 4, 'Highlight', 2)
    const invalidMark = line('double', 3, 'CanvasText')

    const actions = await client.evaluate<Record<string, string>>(pages.actions.probe)
    expect('button edge', actions.button, edgeOf('ButtonText'))
    expect('primary button edge', actions.primary, edgeOf('ButtonText'))
    expect('icon button edge', actions.iconButton, edgeOf('ButtonText'))
    expect('link button edge', actions.linkButton, edgeOf('ButtonText'))
    expect('pressed button', actions.pressed, stateRing)
    expect(
      'disabled button',
      actions.disabled,
      new RegExp(
        `^solid 1px ${literal(color['GrayText:outlineColor'])} -?\\d+px / ${literal(color['GrayText:color'])}$`,
      ),
    )
    expect('button focus', await focus('[data-ui="action"][data-variant="primary"]'), focusRing)
    expect('icon button focus', await focus('button[data-ui="action"][data-icon-only="true"]'), focusRing)
    expect(
      'link button focus',
      await focus('a[data-ui="action"][data-variant="tertiary"]:not([data-icon-only])'),
      focusRing,
    )
    expect('pressed button focus', await focus('[data-ui="action"][aria-pressed="true"]'), stateFocusRing)

    await open('fields', 'light', true)
    const fields = await client.evaluate<Record<string, string>>(pages.fields.probe)
    expect('invalid field', fields.invalid, invalidMark)
    expect('invalid field focus', await focus('#database-key'), stateFocusRing)

    await open('controls', 'light', true)
    const controls = await client.evaluate<Record<string, string>>(pages.controls.probe)
    expect('text field edge', controls.text, edgeOf('ButtonText'))
    expect('select edge', controls.select, edgeOf('ButtonText'))
    expect('textarea edge', controls.textarea, edgeOf('ButtonText'))
    expect('disabled field', controls.disabledField, edgeOf('GrayText'))
    expect('checkbox stays native', controls.checkbox, /^auto$/)
    expect('switch on', controls.switchOn, new RegExp(`^${literal(color['Highlight:backgroundColor'])} / `))
    expect(
      'switch disabled',
      controls.switchDisabled,
      new RegExp(
        `^${literal(color['GrayText:borderTopColor'])} / ${literal(color['GrayText:backgroundColor'])}$`,
      ),
    )
    expect('invalid switch track', controls.switchInvalid, line('double', 3, 'CanvasText', 1))
    expect('plain switch track', controls.switchPlain, /^none$/)
    expect('date field box', controls.dateBox, edgeOf('ButtonText'))
    expect('date field entries inside the box', controls.dateEntries, /^none(,none)*$/)
    expect('invalid date field box', controls.dateInvalid, invalidMark)
    expect('invalid date field entries', controls.dateInvalidEntries, /^none(,none)*$/)
    const enabled = ':not(:disabled, [aria-invalid="true"], [data-appearance="embedded"])'
    expect(
      'text field focus',
      await focus(`input[type="text"][data-ui="field-control"]${enabled}`),
      focusRing,
    )
    expect('select focus', await focus(`select[data-ui="field-control"]${enabled}`), focusRing)
    expect('textarea focus', await focus(`textarea[data-ui="field-control"]${enabled}`), focusRing)
    expect('checkbox focus', await focus('#priority'), focusRing)
    expect('radio focus', await focus('input[type="radio"]'), focusRing)
    // Checkbox and radio stay native, so the browser draws checked and disabled in the palette. The
    // computed style cannot show the mark, so the probe compares screenshots of the controls
    // themselves: checked against unchecked, disabled against enabled.
    const choice = {
      boxChecked: 'input[name="channels[]"][value="email"]',
      boxUnchecked: 'input[name="channels[]"][value="sms"]',
      boxDisabled: 'input[name="channels[]"][value="zalo"]',
      radioChecked: 'input[name="delivery"][value="standard"]',
      radioUnchecked: 'input[name="delivery"][value="express"]',
      radioDisabled: 'input[name="delivery"][value="pickup"]',
    }
    const choiceState = await client.evaluate<Record<string, string>>(`(() => {
      document.activeElement?.blur();
      const out = {};
      for (const [key, selector] of Object.entries(${JSON.stringify(choice)})) {
        const input = one(selector);
        const label = input.closest('[data-ui="field-option"]');
        out[key] = [css(input).appearance, input.checked ? 'checked' : 'unchecked', input.disabled ? 'disabled' : 'enabled', css(label.lastElementChild).color].join(' ');
      }
      return out;
    })()`)
    const gray = literal(color['GrayText:color'])
    expect('checked checkbox', choiceState.boxChecked, /^auto checked enabled /)
    expect('unchecked checkbox', choiceState.boxUnchecked, /^auto unchecked enabled /)
    expect('disabled checkbox', choiceState.boxDisabled, new RegExp(`^auto checked disabled ${gray}$`))
    expect('checked radio', choiceState.radioChecked, /^auto checked enabled /)
    expect('unchecked radio', choiceState.radioUnchecked, /^auto unchecked enabled /)
    expect('disabled radio', choiceState.radioDisabled, new RegExp(`^auto unchecked disabled ${gray}$`))
    for (const key of ['boxChecked', 'boxUnchecked', 'radioChecked', 'radioUnchecked'])
      expect(`enabled ${key} label`, choiceState[key], new RegExp(`^(?!.* ${gray}$)`))
    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
    const shot = async (selector: string) => {
      const box = await client.evaluate<{ x: number; y: number; width: number; height: number }>(`(() => {
        const input = one(${JSON.stringify(selector)});
        input.scrollIntoView({ block: 'center' });
        const rect = input.getBoundingClientRect();
        return { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width, height: rect.height };
      })()`)
      const capture = await client.send('Page.captureScreenshot', {
        format: 'png',
        clip: { ...box, scale: 1 },
      })
      return String(capture.data)
    }
    const pixels: Record<string, string> = {}
    for (const [key, selector] of Object.entries(choice)) pixels[key] = await shot(selector)
    const differ = (name: string, a: string, b: string) => {
      if (pixels[a] === pixels[b]) errors.push(`${name}: ${a} and ${b} render the same pixels`)
    }
    differ('checkbox checked mark', 'boxChecked', 'boxUnchecked')
    differ('checkbox disabled look', 'boxDisabled', 'boxChecked')
    differ('radio checked mark', 'radioChecked', 'radioUnchecked')
    differ('radio disabled look', 'radioDisabled', 'radioUnchecked')

    const track = (id: string) => `#${id} + [data-ui="switch-track"]`
    expect('switch focus', await focus('#notify', track('notify')), line('solid', 2, 'Highlight', 2))
    expect('invalid switch focus', await focus('#consent', track('consent')), stateFocusRing)
    const plainDateEntry =
      '[data-ui="date-field-control"]:not(:has([aria-invalid="true"])) input[data-appearance="embedded"]:not([type="hidden"])'
    await client.key('Escape')
    expect(
      'date field focus',
      await client.evaluate<string>(
        `(() => { const entry = one(${JSON.stringify(plainDateEntry)}); entry.focus({ focusVisible: true }); return outline(entry.closest('[data-ui="date-field-control"]')) + ' / ' + outline(entry); })()`,
      ),
      new RegExp(`^solid 2px ${literal(color['Highlight:outlineColor'])} 0px / none$`),
    )

    // The invalid date sits in a closed disclosure: open it, then click into the entry, as a person would.
    await open('controls', 'light', true)
    const point = await client.evaluate<{ x: number; y: number }>(
      `(() => { const entry = one('#invalid-date-entry'); const disclosure = entry.closest('details'); if (disclosure) disclosure.open = true; entry.scrollIntoView({ block: 'center' }); const r = entry.getBoundingClientRect(); return { x: r.left + 12, y: r.top + r.height / 2 }; })()`,
    )
    for (const type of ['mousePressed', 'mouseReleased'])
      await client.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 })
    expect(
      'invalid date field focus',
      await client.evaluate<string>(
        `(() => { const box = one('#invalid-date-entry').closest('[data-ui="date-field-control"]'); return (box.matches(':focus-within') ? '' : 'unfocused ' + (document.activeElement?.id || document.activeElement?.tagName) + ' ') + outline(box); })()`,
      ),
      stateFocusRing,
    )

    await open('navigation', 'light', true)
    const navigation = await client.evaluate<Record<string, string>>(pages.navigation.probe)
    expect('active tab', navigation.tabActive, stateRing)
    expect('idle tab', navigation.tabIdle, /^none$/)
    expect('active navigation entry', navigation.navActive, stateRing)
    expect('plain navigation entry', navigation.navPlain, /^none$/)
    expect(
      'idle tab focus',
      await focus('[data-ui="tabs"] [data-ui="tab"]:not([data-active="true"])'),
      focusRing,
    )
    expect(
      'active tab focus',
      await focus('[data-ui="tabs"] [data-ui="tab"][data-active="true"]'),
      stateFocusRing,
    )
    expect(
      'active navigation focus',
      await focus('[data-ui="nav-item"][aria-current="page"]'),
      stateFocusRing,
    )

    await open('structure', 'light', true)
    const structure = await client.evaluate<Record<string, string>>(pages.structure.probe)
    expect('active application navigation item', structure.appNavActive, stateRing)
    expect('plain application navigation item', structure.appNavPlain, /^none$/)
    expect(
      'active application navigation focus',
      await focus('[data-ui="navigation-item"][data-active="true"]'),
      stateFocusRing,
    )

    await open('interactions', 'light', true)
    const interactions = await client.evaluate<Record<string, string>>(pages.interactions.probe)
    expect('selected table row', interactions.ktSelected, stateRing)
    expect(
      'current table row',
      interactions.ktCurrent,
      new RegExp(`^solid 4px ${literal(color['Highlight:borderTopColor'])}$`),
    )
    expect('plain table row', interactions.ktPlain, /^none \/ none 0px /)
    expect('menu panel edge', interactions.menuPanel, edgeOf('CanvasText'))
    expect('modal sheet edge', interactions.modalSheet, edgeOf('CanvasText'))
    expect('dialog edge', interactions.dialog, edgeOf('CanvasText'))
    expect('relation picker edge', interactions.relation, edgeOf('ButtonText'))
    expect('relation picker focus', await focus('[data-ui="relation-trigger"]'), focusRing)
    // The pointer rests on one menu item while keyboard focus is on another: they must differ.
    const menuPoint = await client.evaluate<{ x: number; y: number }>(`(() => {
      const panel = one('[data-ui="menu-panel"]');
      panel.closest('details')?.setAttribute('open', '');
      panel.removeAttribute('hidden');
      const items = panel.querySelectorAll('[data-ui="menu-item"]:not([aria-disabled="true"], :disabled)');
      if (items.length < 2) throw new Error('the menu specimen needs two enabled items');
      items[0].scrollIntoView({ block: 'center' });
      const box = items[0].getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`)
    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: menuPoint.x, y: menuPoint.y })
    const menu = await client.evaluate<Record<string, string>>(`(() => {
      const panel = one('[data-ui="menu-panel"]');
      const [hovered, focused] = panel.querySelectorAll('[data-ui="menu-item"]:not([aria-disabled="true"], :disabled)');
      focused.focus({ focusVisible: true });
      const hover = hovered.matches(':hover') ? outline(hovered) : 'not-hovered';
      const focus = (document.activeElement === focused ? '' : 'not-focused ') + outline(focused);
      hovered.focus({ focusVisible: true });
      const both = (hovered.matches(':hover') ? '' : 'not-hovered ') + outline(hovered);
      return { hover, focus, both };
    })()`)
    expect('menu item hover', menu.hover, line('dashed', 1, 'Highlight', -1))
    expect('menu item focus', menu.focus, stateRing)
    expect('menu item hover and focus', menu.both, stateRing)
    // A checked item draws its mark in the item's own colour, never the surface; an unchecked one
    // keeps an empty slot. A disabled item, its description and its mark grey out.
    const choices = await client.evaluate<Record<string, string>>(`(() => {
      const canvas = system('Canvas', 'color');
      const mark = (item) => {
        const icon = item.querySelector('[data-ui="menu-item-check"] svg');
        if (!icon) return 'no-mark ' + css(item).color;
        const box = icon.getBoundingClientRect();
        const fill = css(icon).fill;
        return [
          box.width > 0 && box.height > 0 && css(icon).visibility === 'visible' ? 'drawn' : 'hidden',
          fill === css(item).color ? 'item-colour' : 'fill ' + fill,
          fill === canvas ? 'on-canvas' : 'off-canvas',
          css(item).color,
        ].join(' ');
      };
      const item = (state) => one('#record-menu-panel [data-ui="menu-item"]' + state);
      const disabled = item('[aria-disabled="true"][aria-checked="true"]');
      return {
        checked: mark(item('[aria-checked="true"]:not([aria-disabled="true"])')),
        unchecked: mark(item('[aria-checked="false"]:not([aria-disabled="true"])')),
        disabled: mark(disabled),
        disabledDescription: css(disabled.querySelector('small')).color,
        enabled: css(item(':not([aria-disabled="true"])')).color,
      };
    })()`)
    const grayText = literal(color['GrayText:color'])
    expect(
      'checked menu item mark',
      choices.checked,
      new RegExp(`^drawn item-colour off-canvas (?!${grayText}$)`),
    )
    expect('unchecked menu item mark', choices.unchecked, new RegExp(`^no-mark (?!${grayText}$)`))
    expect('disabled menu item', choices.disabled, new RegExp(`^drawn item-colour off-canvas ${grayText}$`))
    expect('disabled menu item description', choices.disabledDescription, new RegExp(`^${grayText}$`))
    expect('enabled menu item', choices.enabled, new RegExp(`^(?!${grayText}$)`))
    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })

    // A stacked FaifoTable puts the current-row bar on the whole row below the breakpoint, and on the
    // first cell (as a table) above it; never on both. The specimen with a current row scrolls, so
    // the probe gives its table the stack hint the stylesheet keys on.
    const stacked = `(() => {
      const row = one('#faifo-table [data-ui="ft-row"][data-current="true"]');
      row.closest('[data-ui="faifo-table"]').setAttribute('data-responsive', 'stack');
      return { row: edge(row), cell: edge(row.firstElementChild) };
    })()`
    const wide = await client.evaluate<Record<string, string>>(stacked)
    expect('stacked current row, wide', wide.row, /^none 0px /)
    expect(
      'stacked current row first cell, wide',
      wide.cell,
      new RegExp(`^solid 4px ${literal(color['Highlight:borderTopColor'])}$`),
    )
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await waitFor(
      async () => (await client.evaluate<boolean>(`matchMedia('(max-width: 47.9375rem)').matches`)) === true,
      () => 'the narrow viewport did not apply',
    )
    const narrow = await client.evaluate<Record<string, string>>(stacked)
    await client.send('Emulation.clearDeviceMetricsOverride')
    expect(
      'stacked current row, narrow',
      narrow.row,
      new RegExp(`^solid 4px ${literal(color['Highlight:borderTopColor'])}$`),
    )
    expect('stacked current row first cell, narrow', narrow.cell, /^none 0px /)

    await open('workspace', 'light', true)
    const workspace = await client.evaluate<Record<string, string>>(pages.workspace.probe)
    expect('current resource item', workspace.rlCurrent, stateRing)
    expect(
      'current resource item edge',
      workspace.rlCurrentEdge,
      new RegExp(`^solid 4px ${literal(color['Highlight:borderTopColor'])}$`),
    )

    await open('operations', 'light', true)
    const resource = await client.evaluate<Record<string, string>>(
      `({ selected: outline(one('[data-ui="resource-list-item"][data-selected="true"]')), plain: outline(one('[data-ui="resource-list-item"]:not([data-selected="true"], [data-current="true"])')) })`,
    )
    expect('selected resource item', resource.selected, stateRing)
    expect('plain resource item', resource.plain, /^none$/)
    // An open editor, then one valid edit and one invalid edit, typed into the grid.
    await client.evaluate(
      `one('#faifo-grid [data-ui="fg-body"] [data-ui="fg-cell"][data-kg-key="price"][data-editable="true"]').focus()`,
    )
    await client.key('Enter')
    await waitFor(
      async () => (await client.evaluate<string>(`document.activeElement?.dataset.ui ?? ''`)) === 'fg-editor',
      () => 'no FaifoGrid editor opened',
    )
    expect(
      'open grid editor',
      await client.evaluate<string>(`css(document.activeElement).borderTopColor`),
      new RegExp(`^${literal(color['Highlight:borderTopColor'])}$`),
    )
    await client.evaluate(`document.activeElement.select()`)
    await client.send('Input.insertText', { text: '20' })
    await client.key('Enter')
    await editCell('[data-ui="fg-cell"][data-kg-key="quantity"][data-editable="true"]', '-5')
    await waitFor(
      async () =>
        client.evaluate<boolean>(
          `Boolean(document.querySelector('#faifo-grid [data-ui="fg-cell"][data-dirty="true"]:not([data-invalid])') && document.querySelector('#faifo-grid [data-ui="fg-cell"][data-dirty="true"][data-invalid="true"]'))`,
        ),
      () => 'the grid did not mark an edited and an edited invalid cell',
    )
    const grid = await client.evaluate<Record<string, string>>(pages.operations.probe)
    expect('plain grid cell', grid.kgPlain, /^none$/)
    expect('edited grid cell', grid.kgDirty, line('dashed', 1, 'CanvasText', -3))
    expect('edited grid cell mark', grid.kgDirtyMark, /^solid$/)
    expect('edited invalid grid cell', grid.kgDirtyInvalid, line('double', 3, 'CanvasText', -3))
    expect('edited invalid grid cell mark', grid.kgDirtyInvalidMark, /^solid$/)
    // The active cell is marked by a border drawn while the grid has focus.
    const active = await client.evaluate<string>(`(() => {
      const cell = one('#faifo-grid [data-ui="fg-body"] [data-ui="fg-cell"][data-active="true"]');
      const s = css(cell, '::after');
      return (cell.closest('[data-ui="fg-viewport"]').matches(':focus-within') ? '' : 'unfocused ') + s.borderTopStyle + ' ' + s.borderTopColor;
    })()`)
    expect('active grid cell', active, new RegExp(`^solid ${literal(color['Highlight:borderTopColor'])}$`))

    assert.deepEqual(errors, [])
  } finally {
    cdp?.close()
    await stop(chrome)
    await stop(app)
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
