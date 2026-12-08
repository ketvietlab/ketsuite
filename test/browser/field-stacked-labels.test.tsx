import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { renderToString } from '@ketvietlab/ketjs-view'
import { Button } from '#faifo-design/primitives/actions/index.js'
import { Field } from '#faifo-design/primitives/field/index.js'
import { Grid } from '#faifo-design/layouts/layout/index.js'
import { FormGrid } from '#faifo-design/patterns/record-form/index.js'
import {
  Checkbox,
  CheckboxGroup,
  MoneyField,
  NumberField,
  RadioGroup,
  Select,
  Switch,
  TextArea,
  TextField,
} from '#faifo-design/forms/scalar-fields/index.js'
import { DatePicker, DateTimePicker } from '#faifo-design/forms/date-time/index.js'
import { Combobox } from '#faifo-design/forms/combobox/index.js'
import { relationSelectDemoConfig } from '#faifo-design/interactions/relation-select/demo.js'
import { createRelationSelectView } from '#faifo-design/interactions/relation-select/index.js'

// The browser lane (browser.yml), not the HTTP and unit gate: this drives a headless Chrome at 1440px.
// Faifo Design visual contract L7: every field stacks its label above its control at every width,
// with help and error under the control on the label's start edge; a lone checkbox or switch keeps its
// label beside the control. The catalogue specimens show the same states.
const browser =
  process.env.KET_BROWSER_BIN ??
  (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : '/usr/bin/google-chrome')

const options = [
  { value: 'hn', label: 'Hà Nội' },
  { value: 'hcm', label: 'Hồ Chí Minh' },
]

const stackedFields = [
  <TextField id="name" name="name" label="Customer name" help="As printed on the invoice" />,
  <NumberField id="qty" name="qty" label="Quantity" locale="vi" width="sm" />,
  <MoneyField id="price" name="price" label="Unit price" locale="vi" width="sm" error="Enter a price" />,
  <Select id="branch" name="branch" label="Branch" options={options} width="md" />,
  <TextArea id="note" name="note" label="Note" />,
  <DatePicker id="due" name="due" label="Due date" value="2026-11-25" today="2026-11-20" />,
  <DateTimePicker id="meet" name="meet" label="Meeting" value="2026-11-25T09:30" />,
  <Combobox
    id="owner"
    name="owner"
    label="Owner"
    query=""
    open={false}
    openHref="?open=owner"
    closeHref="?"
    options={options}
  />,
  <Field
    id="relation"
    name="relation"
    label="Warehouse"
    control={createRelationSelectView({ id: 'relation', config: relationSelectDemoConfig }).view()}
  />,
  <CheckboxGroup id="channels" name="channels" label="Channels" options={options} />,
  <RadioGroup id="tier" name="tier" label="Tier" options={options} optionsOrientation="vertical" />,
  <Field id="code" name="code" label="Coupon" action={<Button label="Apply" />} />,
]

test('browser: every field puts its label above its control at 1440px', {
  // On a developer's machine without Chrome this skips; in CI a missing browser must fail.
  skip: process.env.CI ? false : !existsSync(browser),
}, () => {
  const directory = mkdtempSync(join(tmpdir(), 'ket-stacked-labels-'))
  try {
    const css = pathToFileURL(resolve('node_modules/faifo-design/dist/styles.css')).href
    const markup = renderToString(
      <div data-faifo-design>
        <main style="padding: 24px">
          <section id="wide">
            <FormGrid items={stackedFields} />
          </section>
          <section id="grid">
            <Grid columns={2} items={[stackedFields[0], stackedFields[5]]} />
          </section>
          <section id="medium" style="inline-size: 50rem">
            <FormGrid items={[stackedFields[0], stackedFields[3]]} />
          </section>
          <section id="kept">
            <FormGrid
              items={[
                <Checkbox id="agree" name="agree" label="Send the invoice by email" />,
                <Switch id="active" name="active" label="Active" />,
                <TextField id="search" name="search" label="Search" labelHidden />,
              ]}
            />
          </section>
        </main>
      </div>,
    )
    const source = `<!doctype html><html lang="en"><head><link rel="stylesheet" href="${css}"></head><body>${markup}<script>
window.addEventListener('load', () => {
  const errors = [];
  const check = (condition, message) => { if (!condition) errors.push(message); };
  const box = (element) => element.getBoundingClientRect();
  const parts = (field) => [...field.children].filter((child) => getComputedStyle(child).position !== 'absolute');
  const control = (field) => parts(field).find((child) => !['field-label', 'field-help', 'field-error'].includes(child.dataset.ui));
  for (const field of document.querySelectorAll('#wide [data-ui="field"], #grid [data-ui="field"], #medium [data-ui="field"]')) {
    const name = field.querySelector('[data-ui="field-label"]').textContent.trim();
    const label = box(field.querySelector('[data-ui="field-label"]'));
    const own = control(field);
    check(Boolean(own), name + ': no control');
    if (!own) continue;
    const entry = box(own);
    const typed = own.matches('input, select, textarea') ? own : own.querySelector('input:not([type="checkbox"], [type="radio"], [type="hidden"]), select, textarea');
    if (typed) {
      const size = (element) => parseFloat(getComputedStyle(element).fontSize);
      const labelSize = size(field.querySelector('[data-ui="field-label"]'));
      check(Math.abs(size(typed) - labelSize - 1) <= 0.05, name + ': label ' + labelSize + 'px is not 1px under the input ' + size(typed) + 'px');
    }
    check(entry.top >= label.bottom - 0.5, name + ': control not below its label (' + entry.top + ' < ' + label.bottom + ')');
    check(Math.abs(entry.left - label.left) <= 1, name + ': control not on the label start edge (' + entry.left + ' vs ' + label.left + ')');
    check(field.getBoundingClientRect().width - entry.width > -1, name + ': control wider than its field');
    for (const message of field.querySelectorAll(':scope > [data-ui="field-help"], :scope > [data-ui="field-error"]')) {
      const line = box(message);
      check(line.top >= entry.bottom - 0.5, name + ': ' + message.dataset.ui + ' not under the control');
      check(Math.abs(line.left - label.left) <= 1, name + ': ' + message.dataset.ui + ' not on the label start edge');
    }
  }
  const width = (id) => box(document.getElementById(id).closest('[data-ui="field"]').querySelector(':scope > [data-ui="field-input"], :scope > input, :scope > select')).width;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  check(Math.abs(width('qty') - 11 * rem) <= 1, 'width sm: ' + width('qty'));
  check(Math.abs(width('branch') - 18 * rem) <= 1, 'width md: ' + width('branch'));
  const row = document.getElementById('code').closest('[data-ui="field-row"]');
  const [input, button] = [row.children[0], row.children[1]].map(box);
  check(Math.abs(input.top - button.top) <= 0.5 && Math.abs(input.height - button.height) <= 0.5, 'action: entry and command share one row and height');
  const tops = (selector) => [...document.querySelectorAll(selector + ' [data-ui="form-grid"] > *, ' + selector + ' [data-ui="grid"] > *')].map((item) => Math.round(box(item).top));
  check(tops('#wide').length > 2 && new Set(tops('#wide').slice(0, 2)).size === 1, 'FormGrid at 1440 lost its two columns');
  check(tops('#medium').length === 2 && new Set(tops('#medium')).size === 1, 'a 50rem FormGrid of stacked fields still collapses to one column');
  const agree = document.getElementById('agree');
  const agreeLabel = box(agree.closest('[data-ui="field"]').querySelector('[data-ui="field-label"]'));
  check(agreeLabel.left > box(agree).right && agreeLabel.top < box(agree).bottom, 'checkbox: label not beside the box');
  const active = document.getElementById('active').closest('[data-ui="field"]');
  const switchLabel = box(active.querySelector('[data-ui="field-label"]'));
  const track = box(active.querySelector('[data-ui="switch-control"]'));
  check(track.left > switchLabel.right && track.top < switchLabel.bottom, 'switch: label not beside the switch');
  const search = document.getElementById('search');
  check(Math.abs(box(search).top - box(search.closest('[data-ui="field"]')).top) <= 0.5, 'hidden label: control does not start the field');
  document.body.append(Object.assign(document.createElement('pre'), { id: 'result', textContent: JSON.stringify(errors) }));
});
</script></body></html>`
    const file = join(directory, 'fixture.html')
    writeFileSync(file, source)
    const result = spawnSync(
      browser,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--window-size=1440,1200',
        '--allow-file-access-from-files',
        '--disable-background-networking',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${join(directory, 'profile')}`,
        '--virtual-time-budget=3000',
        '--dump-dom',
        `file://${file}`,
      ],
      { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.match(
      result.stdout,
      /<pre id="result">\[\]<\/pre>/,
      result.stdout.match(/<pre id="result">[\s\S]*?<\/pre>/)?.[0] ?? result.stdout.slice(-3000),
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
