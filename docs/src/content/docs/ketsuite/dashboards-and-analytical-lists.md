---
title: Dashboards and analytical lists
description: The KetSuite standard for a dashboard, an overview or a report screen that counts and compares, with the sales overview and analysis as the reference.
---

A dashboard (the sales overview), a report that groups and compares (the sales analysis) and the
analytical list behind one product's sales share one standard. They are **read-only workspaces**:
a person looks, chooses a period or a grouping and follows a figure to the records it counts. They
are not collections (see [List pages and record modals](/ketsuite/list-and-record-modal/)) and not
records. The sales overview (`modules/sale_backend/screens/overview/`) is the reference; the sales
analysis (`screens/analysis/`) follows it. Copy their layout, not their words.

## One directory per screen, one concern per file

```
# File: modules/<module>_backend/screens/<screen>/
paths.ts       the addresses, the read route, the island name and the message prefixes; isomorphic
types.ts       the answer of the read and the island props; isomorphic, no runtime
words.ts       the message keys of both languages; the only place this screen's words live
read.ts        the server read: permissions, calls, hrefs and the messages, one answer for one address
routes.ts      the route table only: the page (permission check, then the shell) and the read
shell.tsx      the server document: WorkspacePage or ListPage frame, title, static actions, the island, the guide
view.tsx       the island: `screenIsland` with the screen's body, and the kinds that make it read again
body.tsx       the screen once its answer is in; calls the files below
<part>.tsx     one part each (counters, month, orders table, chart, groups table, controls)
help.tsx       the guide's drawer; help-content.ts holds the Markdown in both languages
islands.ts     the island declaration that binds view.tsx to its client bundle
register.ts    the group: menus, routes, islands and words
```

- Two or more screens that share periods, trends or links keep them in a sibling directory
  (`screens/period/`: `format.ts`, `trend.tsx`, `links.ts`, `read.ts`, shared words and the guide
  drawer). Nothing is imported from another screen's directory, and no file re-exports another.
- A screen lives in one directory under `screens/`. Move the old files and fix every importer; leave
  no shim at the old path.
- `tools/build-backend-client.mjs` bundles each `view.tsx` as `sale-<screen>.mjs`. Nothing
  server-only (`ctx`, `node:*`, `ui/index.ts` and its document layer) may be imported from `view.tsx`
  or from the files it reaches. Client views import the kit from `ui/client/kit.ts`, which re-exports
  the pieces of the server kit that run in a browser.

## What the server renders, what the island reads

- **The server renders the frame and the title**: the page pattern (`WorkspacePage` for a dashboard
  or report, `ListPage` for an analytical list), its static actions (a create link the viewer may
  use, a way back), the guide and the island in its loading state. It reads no figure.
- **The island reads the answer**: one `POST <path>/read` with `{ href }`, the screen's own address,
  answered `{ ok, value }`. The read takes its filters (period, grouping, measure, product) from
  `href`, and the company, branch and language from the request, as the page does. `403` means the
  viewer may not open the screen; the island then says so and offers no retry.
- **Permissions are checked in the read**, with `ctx.allows`, exactly as the page checks them; a part
  the viewer may not read (the month's figures, costs) is absent from the answer rather than empty.
- **The address is the only state.** A change of period, grouping or measure is a navigation of the
  shell: the island's `key` includes the address, so a new address mounts a fresh island that reads
  again. The island holds no query, no module-level variable and no cache; its store
  (`createScreenRead`) is created per island and disposed with it.
- **Links come with the answer.** The read builds every drill-down href (the orders a figure counts,
  a record's page with its `returnTo`), so the island writes none and never learns the list's filter
  encoding.
- **Words come with the answer.** The read sends the messages the island translates with
  (`messagesOf(ctx, req, lang, prefixes)`); the shell sends only the few the island needs before
  there is an answer (loading, failed, offline, denied, retry), taken from the shared
  `backend.collection.*` keys. `messageTranslator` fills `{name}` as the server does. A screen adds
  no key for its own loading or failure states.
- **The island reads again** when `faifo:records-changed` names a kind it counts (a prefix match),
  and calls `preventDefault()` so the shell does not also fetch the fragment. It also reads again
  when the retry button is pressed or the browser comes back online.

## Numbers, money and dates

- A counted number goes through `formatNumber(lang, value)`, an amount through
  `formatMoney(_, value, currency)` (`compact` only for a caption under a figure). No view builds an
  `Intl.NumberFormat`; a share or change (`percentText`) is the one listed exception.
- A metric that opens a list is a `Metric` with `href`: the whole card is the link. A figure that
  has no list to open has none. Amounts in metric cards read in full (see
  [Design system](/ketsuite/design-system/), "Exact values in adaptive metric cards").
- The language is a prop of the answer, never a read of the browser.

## Parts, states and the design system

- Parts use the design system's own components: `Metric` and `CardGrid` for figures, `Section` and
  `Surface` for groups, `DataTable` (`responsive: 'stack'` for a table people read, `'scroll'` for a
  compact queue), `BarChart` or `ColumnChart` for a series, `FilterBar` with hidden `Select`s for
  choices that read as a phrase, `Tabs` for a period. No screen styles a `data-ui` hook of the
  design system or writes its own card.
- Every part has an empty state through `emptyState(message, hint, { icon })`, never blank space:
  the queue, the table, the chart and the whole screen when nothing is counted.
- The island has four states beside the answer: loading (`loadingState`, with the band's height
  roughly the final one), failed and offline (a `Notice` with Retry), and denied (a warning without
  Retry). The answer replaces them without a second layout.
- Every screen has VI and EN Help; change the guide with the screen.

## Tests to write with a screen

1. The read, on a real deployment: the answer for an address, the figures the screen promises, the
   hrefs open exactly the records they count, and the read refuses (`403`) a viewer without the
   permission and omits parts the viewer may not read.
2. The shell: it carries the title, the guide, the static actions and the island with its address,
   and none of the figures.
3. The body: render it from a fixed answer in both languages (counts in the reader's marks, empty
   states, links).
4. The bundle builds for the browser (`node tools/build-backend-client.mjs`): a server import in
   the island's files fails it.

Reference tests: `test/sale-overview-screen.test.tsx`, `test/sale-analysis-http.test.ts`.
