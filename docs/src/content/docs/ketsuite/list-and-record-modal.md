---
title: List pages and record modals
description: The KetSuite standard for a collection screen and the modal that edits its records, with the product tags group as the reference.
---

A short catalogue record (a tag, a unit, a category) is read as a **list** and edited in a **record
modal** opened over it. This page is the standard for that pair. The product tags group
(`modules/product_backend/screens/tags/`) is the reference; units (`screens/units/`) follows it: copy its layout, not its words. For a
record that is a workspace and opens on its own page, see
[Record pages on KetJS Form, Store and Mirror](/ketsuite/record-modal/#record-pages-on-ketjs-form-store-and-mirror).
For a dashboard, an overview or a report that counts and compares, see
[Dashboards and analytical lists](/ketsuite/dashboards-and-analytical-lists/).
The modal runtime itself (URL, commands, drafts, labels) is described in
[Record modals](/ketsuite/record-modal/); the list frame in [Design system](/ketsuite/design-system/).

## One directory per group, one concern per file

```
# File: modules/<module>_backend/screens/<group>/
paths.ts       the addresses, the record kind and the read function name; isomorphic
types.ts       row, query, answer, island props and modal data; isomorphic, no runtime
query.ts       the list's URL → query and query → URL (`tagQuery`, `tagHref`); isomorphic
words.ts       the message keys of both languages, and the modal's runtime labels
help.tsx       the screen's guide (VI and EN) and its drawer; required for every screen
usage.ts       the shared read of the group's data (rows plus what counts them)
read.ts        the paged list read: filter, count, sort, slice; one answer shape
context.ts     the modal's one read: record or defaults, permissions, messages
form.ts        the form schema (`defineFormSchema`) shared by the modal and the server rule
routes.ts      the route table only: permission check, then the shell
shell.tsx      the server document: ListPage with three island slots, the help drawer
list.tsx       the client list: store, controls, results, footer islands
islands.ts     the island declarations that bind list.tsx exports to the shell
modal.tsx      the client bundle entry of the modal: the RecordDefinition
```

- A group whose save is a route of its own rather than a domain function (units: it turns the form
  into `uom.saveUnit` and the refusals into the viewer's words) adds `command.ts` for that route;
  the `save` command names the route and the same `form:` schema, and the route applies it again.
  Rules the domain shares with other modules (the unit rows and their usage in `units.ts`, read by
  the catalogue search) stay in the domain layer; only what the screen alone uses moves.
- A group lives in one directory under `screens/`. Move the old files and fix every importer; leave
  no re-export shim at the old path. Functions stay in `functions/<group>.ts` and import the
  handlers from here.
- `tools/build-backend-client.mjs` bundles `list.tsx` and `modal.tsx`. Nothing server-only
  (`ctx`, `node:*`, the database) may be imported from them or from a file they import:
  `paths.ts`, `types.ts`, `query.ts`, `form.ts` and `words.ts` stay isomorphic.
- A helper used by one group lives in that group's directory. A helper that is not about the group
  (formatting a number or an amount) lives in the shared layer.

## The list

- The screen is one `ListPage` (`variant="operational"`): the title and create action in the header,
  and three islands that share one store: **controls** (`ListChrome` search and status facets),
  **results** (`FaifoTable` with its loading, error, offline, denied and empty states) and
  **footer** (the pager). The server renders the frame and the loading state from the URL; data is
  read on the client.
- The URL is the only list state: `q`, `status`, `sort`, `dir`, `page`, `pageSize`, plus the
  inherited `lang`, `company` and `branch`. `record`, `dialog` and `create` belong to the modal and
  never enter the list query. `query.ts` is the one place that decides which keys stay.
- One paged read (`<module>.search<Group>`, `pageSize` ≤ 100) answers `{ query, rows, total, page,
  pages, counts, isEmpty }`. `query` is the input after the function applied it; `isEmpty` tells
  "nothing yet" from "no match", so the empty state differs (`EmptyState` through the table labels).
  The route checks the read permission with `ctx.allows` and answers 403 before rendering.
  The function's `output` must declare `previous` and `next` (`text?`) when the answer carries them: an
  undeclared field is dropped from the response and the pager loses its links.
- A list with filter groups beyond status (the attributes list) keeps them as comma separated URL keys,
  OR within a group and AND between groups, and shows each as a multi-select `Menu` in `filterMenus`.
- Sorting is on the column headings only (`sortHref`, `sortDirection`); there is no separate sort
  control. Filtering applies as the reader types or picks a facet.
- Rows link to the modal with `recordModalHref(href, { kind, id })`; the create action uses
  `recordModalCreateHref`. Create is offered only when the viewer may save.
- A counted number goes through `formatNumber(lang, value)`, an amount through `formatMoney`. No
  view builds an `Intl.NumberFormat`, and the language is a prop, not a read of the browser.
- State is per island, never per module: the store is created by the first island of a `key` and
  released when the last one unmounts. No module-level mutable variable holds a query or an answer
  (the registry of live bundles is the only module-level map, keyed and reference counted).
- After a save in the modal, the list reads again because the runtime fires the cancelable
  `faifo:records-changed` event; the list calls `preventDefault()` so the shell does not fetch the
  fragment a second time.

## The record modal

- `modal.tsx` exports a `RecordDefinition` for `createRecordModal`: `kind`, `size`, `context`
  (`<module>.<group>Context`, no id means create), `title`, `body`, `actions`, `dialogs` and
  `commands`. Views are render-pure: no fetch, no history, no document query.
- A closed form (a few fields, one save) declares its schema once in `form.ts` with
  `defineFormSchema`. The modal's `save` command names it (`form: tagForm`), so a refused value
  is marked on its field before any call. The server function applies the same rule again,
  because a request does not have to come from the modal; a change to one rule is a change to both,
  and the test for the group checks that they agree.
- The schema validates the command's whole input object and drops a key it does not list, so it
  names every key the `save` command sends (`id`, the revision, the foreign keys), not only the
  fields the reader types. A field the viewer may not edit is left out of the input; the schema
  lets it be absent and refuses it blank (a schema-level `validate` over the raw input). The
  product categories group (`screens/categories/form.ts`) is the example with a name rule
  (length, no `/`) and optional account fields.
- The modal posts to the domain function (`product.saveTag`), never to a form route of its own.
  Lifecycle commands (archive, restore) carry the record revision and ask first with a
  `confirmation` dialog; they bypass the form schema.
- Permissions come from the context (`permissions: { edit, lifecycle }`). A viewer without
  edit sees `DescriptionList` facts and no control; an archived record is read-only.
- Every message is in `vi` and `en` in `words.ts`; the modal's runtime labels it needs before the
  context read answers sit beside them.
- Help: the group's guide is a `HelpDrawer`, in the shell for the list and again inside the modal
  (its own id), opened by `AppSwitcherHelp`.

## A large list: filters, bulk edit and export

The product catalogue (`modules/product_backend/screens/list/`) is a list that also filters,
saves searches, edits many rows and exports. It keeps the layout above and splits what the
small list does not have into one concern per file or directory:

```
# File: modules/product_backend/screens/list/
paths.ts        the address, the island key and the ids the islands share with the shell
types.ts        row, group, answer and island props
shape.ts        the list's search shape, the read's effects and its output schema
query.ts        URL helpers shared by server and client (view, page, export and saved-search links)
read.ts         the paged read: filter, group, sort, count, slice
match.ts        the typed search (names, descriptions, codes, barcodes)
decorate.ts     one page of templates as rows (references, image, price, margin)
pricing.ts      selling prices and margin, and who may see costs
favorites.ts    the reader's saved searches as this list applies them
store.ts        the client store: query, answer, selection, history, retries
controls.tsx    results.tsx   footer.tsx   the three islands over one store
table.tsx   cards.tsx   states.tsx   thumbnail.tsx   the rows, the cards, empty/failed/range, the picture
search-bar.ts   the search bar for an applied query
islands.ts      the island declarations
collection.tsx  the server route: redirects, bar configuration, island props, the shell
shell.tsx       the server document
filters/        saved filters: state, read, menu, words, help and the modal
bulk/           archive, delete and edit many: the bar, the confirmation, the submit, words, help and the modal
export.ts       the CSV export of the current query
```

- `filters/` and `bulk/` each own their words, help and record modal; `list.tsx` exports only
  the three islands and holds the registry of live stores.
- The store is plain data and functions: the three islands receive it, they do not reach for
  module variables. The views take the state they draw from as an argument.

## Tests to write with a group

1. The modal definition renders its form with the refused draft, the field error and the
   revision notice; lifecycle commands do not take the name input.
2. The form schema accepts the boundary value and refuses the empty and the too long one, and the
   `save` command declares it.
3. The list query keeps the filters, bounds the page and drops `record` and `dialog`.
4. An HTTP test on the real deployment: the paged read, the context read with and without
   permission, the save refusals and the archive and restore round trip.

Reference tests: `test/product-tags-ui.test.tsx`, `test/product-tags-ui-http.test.ts`,
`test/product-tags-http.test.ts`.
