---
title: Record modals
description: The KetSuite contract for opening a collection's records in a client-side modal island.
---

The design system decides *where* a record opens: on its own page when it is a workspace (several
tabs, money or line items, an activity log, a URL people share), in a `ModalSheet` over its collection
when it is short and read in the flow of a queue, and in a non-modal `Peek` docked beside a dense spatial
view only as a first step towards its page (see "Opening a record from a collection" and "Peek beside a
spatial view" in `faifo-design`). This page
is *how* a KetSuite module builds either one on the same client runtime, so a care task, a sales case
and a partner behave identically once their presentation is chosen.

A record that opens on its page uses the same definition, rendered by the same client runtime in its
page presentation (see [Record pages](#record-pages)). Administration profiles — a user, a role, an
access policy — have their own page shape on that runtime with route-provided context. See
[Administration profiles](#record-pages-for-administration-profiles) below.

## URL

One shape for every module:

```
# File: URL shape of every KetSuite record modal
/admin/<collection>?<list state>&record=<kind>:<id>&tab=<tab>
```

- `kind` is `<module>.<name>` (for example `customer_care.followup`) and never contains a colon; the
  id may.
- Build links with `recordModalHref(url, { kind, id, tab })`. It keeps the collection's own query, so
  filters, sort and page survive opening and closing.
- `record` and `tab` are reserved for the record modal. A collection that has its own tabs (for example
  configuration sections) names them with another parameter, such as `section`; otherwise opening or
  closing a record would overwrite the collection's tab.
- The server always renders the collection with a **closed** host. A deep link opens the record after
  hydration; server and first client render stay identical.

## Server side

1. Rows and cards link with `recordModalHref`; create actions with `recordModalCreateHref`.
2. The module declares one island per record kind with `defineRecordModalIsland({ kind, client, export })`
   and places it through `backend:runtime`. Its props are empty. `backendPage` renders that joint
   once with every full backend document, beside the shell and outside the slots fragment navigation
   swaps, so a screen's frame never carries it: a screen that assembles its own frame still leaves the
   modals mounted for the screens reached from it.
3. The module exposes one permission-checked read, `<module>.<kind>.modalContext({ id })`, returning
   `{ data, messages }`. `data` is everything the views need in one round trip, including the viewer's
   `permissions`; `messages` are the translated strings the views and the runtime use, including the
   `recordModal.*` labels below.
4. Writes are the module's existing domain functions. The modal adds no form routes; the server stays
   authoritative for permissions and validation.

## Client side

`createRecordModal(definition)` returns the island factory the module exports.

The definition is a `RecordDefinition<Data>`. It describes the record, not how it is shown: the same
definition is presented as a modal (`createRecordModal`), a page (`createRecordPage`, see
[Record pages](#record-pages)) or a panel inside another page (`createRecordPanel`). Its views take a
`RecordContext<Data>`; its parts are typed `RecordTab`, `RecordDialog`, `RecordCommand` and
`RecordCommandStep`. The form that carries the record's fields is `RecordFieldForm` (the design
system's `RecordForm` is the plain form); the runtime's default words are `RECORD_LABELS`, read
through `resolveRecordLabel` and `resolveRecordIssue`.

Before 04/12/2026 these were named `RecordModal…` (`RecordModalDefinition`, `RecordModalForm`,
`RECORD_MODAL_LABELS`), from when the runtime only opened modals. The files moved with them: the
runtime is `ui/client/record-runtime.tsx` (was `record-modal.tsx`), its form markup
`ui/client/record-form.tsx` (was `record-modal-form.tsx`), the server side of its islands
`ui/record-islands.tsx` (was `ui/record-modal.tsx`), and the entry for private browser code
`@ketvietlab/ketsuite/record-client` (was `record-modal-client`). Names that are about the modal
itself keep theirs: `createRecordModal`, `recordModalHref`, and `defineRecordModalIsland` beside
`defineRecordPageIsland`. The label keys stay `recordModal.*`: they are the contract between a
context's `messages`, the client bundles and the mock atlas.

```tsx
// File: modules/customer_care/assets/followup-modal-view.tsx
export const followupModal = createRecordModal<FollowupContext>({
  kind: 'customer_care.followup',
  size: 'large',
  context: { fn: 'customer_care.followup.modalContext' },
  title: (c) => c.data.task.title,
  header: (c) => <CustomerStrip context={c} />,
  tabs: [
    { id: 'call', label: (c) => c.t('customer_care.modal.call'), view: CallTab },
    { id: 'result', label: (c) => c.t('customer_care.modal.result'), visible: (c) => c.data.permissions.work, view: ResultTab },
  ],
  dialogs: { reassign: { title: (c) => c.t('customer_care.action.reassign'), view: ReassignDialog } },
  commands: {
    complete: { fn: 'customer_care.followup.complete', input: completeInput, after: 'close' },
    claim: { fn: 'customer_care.followup.claim', input: versioned, after: 'reload' },
  },
})
```

The runtime owns, for every module:

| Concern | Behaviour |
| --- | --- |
| Opening | A click on a link naming this kind opens it (`pushState`); a link to the open record switches tab (`replaceState`). `record=<kind>:new` opens the create form (see below). |
| History | Back and forward over modal entries open or close the modal only. The navigation layer asks through the cancelable `ket:popstate` event and does not re-fetch the page. |
| Accessibility | `ModalSheet mode="client"`: close controls are buttons, focus moves in and is trapped, Escape closes the top layer, the rest of the page is inert, focus returns to the opener. |
| Height | A definition with more than one tab renders `ModalSheet height="fixed"`, and the runtime owns that height: it measures each tab it renders and holds the tallest as a min-height, so the dialog opens at the size of its content and never shrinks as the reader moves between tabs — and a record whose tabs are all short never gets a dialog the height of the screen. The floor belongs to the record and starts again with the next one. `TabbedView` keeps the bar fixed and only its `TabPanel` scrolls; the panel adds no horizontal padding. A single view and dialog layers size to their content. |
| States | Loading, load failure with retry, not found, and refused. A read the server refuses (403) is titled `recordModal.deniedTitle` in a warning notice that says `recordModal.denied` unless the server sent its own words, with no retry: reading again would only be refused again. The modal and both page modes use the same title. A record that is not there (404, or a read that answered without one: deleted, or a stale link) is titled `recordModal.missingTitle` in a warning notice that says `recordModal.notFound`, again with no retry (a module whose labels predate `recordModal.missingTitle` titles it with its own `recordModal.loadFailed`, so the title stays in its reader's language); a page offers `recordModal.back`, which leaves for its collection as closing the page does. |
| Cache | Each island keeps the last 30 contexts it read (including the create form's). Reopening one renders it at once and reads it again quietly behind it. A successful command drops the record it changed, and `faifo:records-changed` for the kind drops the named ids (all when none are named). A definition sets `cache: false` when its context must never be shown before a fresh read. |
| Follow | A record page reads its record again when `faifo:records-changed` names it; a modal keeps the context it opened with, so a draft is never replaced. A record that changes without the reader (a background job's status) sets `follow: true`: its open modal reads again on that event too, unless a command is running or the reader typed into it. The job's own island dispatches the event when the job finishes. |
| Commands | A form inside the modal names its command with a `__command` field (or a submit button with `name="__command"`). The runtime maps `FormData` through `command.input`, calls `/_ket/fn` with an idempotency key, and applies `after`: `close`, `reload`, `refresh`, `stay`, `{ tab }` or `{ dialog }`. Every call except a preview carries that key, so the function behind a command, and behind each of its `also` steps, declares `idempotent: true`: KetJS refuses a key on any other function (`E_NOT_IDEMPOTENT`) and the save fails before it writes. `test/record-command-idempotency.test.tsx` holds every KetSuite record command to this. A step's `when(context, form)` also reads the submitted form, so a step whose field was left unchanged (a cost typed as it was) is skipped rather than called. The runtime owns a form when its nearest island host is its own island — a `ket-island` element or a `div[data-ket-island]` (`RECORD_ISLAND_HOST`); a form inside a nested island on either host is left to that island. |
| Form schema | A command whose input is a closed set of fields names its KetJS form schema as `form` (see [A command's form schema](#a-commands-form-schema)). The runtime checks the input `command.input` built against it before the command is called: a refused input is not sent and each issue lands on its field through `context.fieldError(name)`, worded by `backend.validation.*`; an accepted input is sent with the schema's own fields as it normalized them. A key the schema does not declare (`id`, `expectedRevisionId`, `items`, `locale`…) is the command's own and is sent unchanged: the schema is the contract of the form's fields, not a filter of the command's input. The server handler checks the same schema again. |
| Asking first | A command's `confirm(context)` returns a question, or `null` to run at once. The runtime asks it in the shared small `ConfirmDialog` before anything is uploaded or called, never in the browser's `confirm()`: the title and the confirm button repeat the label of the button that submitted (`recordModal.confirm` when it has none), the message is the question, and the cancel button reads `recordModal.back`. The confirm button is destructive only when that submitter was. Cancel has focus when the dialog opens; Escape, the backdrop and Cancel decline, and a decline returns focus to the submitter with the record and its draft untouched. While the question is open the layers under it are inert, another close or command does nothing, and an answer applies only if the same record is still open and nothing is running. |
| Previews | A command marked `preview: true` asks what would happen instead of making it happen. Its function writes nothing, so the record is not re-read, the collection is not told and what was typed stays on screen. The answer reaches the view as `context.outcome<T>('<command>')`, beside the form that asked for it, and is cleared as soon as anything moves — another record, tab or dialog, an input/change in its own form, a refusal, or the write itself. Editing preserves drafts and invalidates a pending preview response too. Completed write outcomes remain visible. This is how a change with consequences is confirmed: one form, two submit buttons, and the commit offered only once the consequence has been read. |
| Answers | `context.outcome` also carries what a command with `after: 'stay'` returned, which is how something the server can say only once — a one-time credential — reaches the reader. Every other `after` replaces the layer, and the answer goes with it. |
| Refusals | Issues with a `field` are read back by the view through `context.fieldError(name)`; the rest render as a danger notice at the top of the layer. Domain issues can provide `messageKey`; the runtime preserves it and resolves it before falling back to `code`. When the page translates the issue's `messageKey`, or a `message` that is itself a key (`sale.error.quantityPositive`), that wording wins over the `message`: a domain sends its developer message for API clients and the key for the form. Otherwise the `message` shows as sent. A key/code that neither `messages` nor `labels` translate reads as `recordModal.saveFailed`, never as the code itself. Text/select values survive through `context.draft(name, fallback)` and checkbox/radio state through `context.draftChecked(name, value, fallback)`. A child workflow can explicitly seed a field from the captured parent with `context.recordDraft?.(name, fallback)`; child drafts remain isolated until its command succeeds. If that command consumes parent fields, declare `clearRecordDrafts: [name]` on the command; only those drafts clear after successful completion, while refusal/cancel preserves them. Opening a dialog captures every field of the record form as it stands, so a dialog that saves a value the record form also shows (a variant's own price on its row) must name that field too, or the row keeps the captured value and a later record save sends it back. When the field depends on the dialog's subject, declare a function of the submitted context: `` clearRecordDrafts: (c) => [`price.${rowOf(c).key}`] ``. |
| Feedback | An untabbed record's header, its notice (saved or refused) and its body are one `Stack` with fixed positions, as are a record dialog's notice and view: the notice keeps the layout gap from what follows, and an empty slot renders nothing, so a notice appearing never rebuilds the form under it. A dialog opens without the last command's notice, whether a button or a link (`?dialog=`) opens it. A context may name a command's answer through `messages` (`recordModal.savedTitle`, `recordModal.saved`) when the record has one command whose outcome a generic "Saved" would misname (cancelling an import). |
| Moved since read | A command sets `refreshOnRefusal: true` when a refusal may mean the record, or something it depends on, changed after it was read (a revision stamp, an availability slice). After the refusal the runtime reads the context again quietly, without a loading state: typed text, select, checkbox and radio drafts and the refusal's guidance stay, while hidden fields — never drafts — take the new stamps, so the retry is checked against what the reader now sees. |
| Ancillary dialog mutation | A command with `after: 'refresh'` can set optional `retainDialogDraft: true` to keep current dialog values, checkboxes, baselines and view state while reading the updated context. Use it for a fresh shipping quote within an unfinished booking form. It never resubmits the main command, and it shows no saved notice: nothing the reader entered was saved. The default remains false: successful commands consume the dialog input as before. |
| Success | A command that leaves the modal open says so where a refusal would have appeared: a positive notice at the top of the layer (`recordModal.savedTitle` / `recordModal.saved`). It clears on the next submit and when another record opens. A command that closes the modal says it by closing. A command whose view shows what it returned (a password shown once, the address a link went to) sets `showsOutcome: true`: that view is its answer, and the generic notice is left out. |
| Unsaved input | Switching tabs preserves text, select, checkbox and radio drafts without prompting. Closing asks only for the top layer being discarded, in the same `ConfirmDialog` as a command's question: `recordModal.unsaved` as its title, `recordModal.unsavedDetail` as its message, `recordModal.keepEditing` (focused) and a destructive `recordModal.discard`. Keeping returns focus to the control that asked to close; discarding closes only the dialog or record it was asked about. A link inside the record that leaves it — another page of the site, or the same page with another query, such as "Back to list" in a page header or a row of another collection — asks the same question first when something was typed or a file chosen, then follows the link as it was clicked (`data-ket-reload` kept). A jump within the page, a download, a link to another site and a link the record answers itself (its tabs, dialogs and records) do not ask. A jump within the page (the same address but for its fragment, such as `#pay-qr`) is left to the browser, which scrolls to its target; the record does not read it as a link to itself. Localized number fields (`NumberField`/`MoneyField` with `locale`) keep their draft as the plain decimal, so "1.800.000" on screen is unchanged against `1800000` from the record. |
| Dialogs | An element with `data-record-dialog="<name>"` opens a dialog layer of the same record; `data-record-param-*` attributes become its params. Closing it returns to the record without reloading. A link to the open record whose address names `dialog=<name>` (an overflow `ActionMenu` command) opens that dialog the same way: one history entry Back closes, focus inside the dialog, then back on the link — or on the menu's summary when the link sat in a disclosure that has closed since. `recordDialogHref(context, dialog, id?)` writes that link, with `dialogId=<id>` naming the item; the runtime reads the id from the link pressed, not from the address it is leaving. When a row's editor is a dialog, give the table `rowHref: (row) => recordDialogHref(c, 'editLine', row.id)` (only for a reader who may edit) instead of an edit button in a column: the whole row opens it. |
| Uploads | A command's `upload` names file fields; each file is stored through `/files` with the metadata the command gives, and the attachment ids reach `input` as its third argument. A `data-record-submit` file input submits on choice, and a `data-record-dropzone` form takes a dropped file. A file input that waits for its form's button keeps the choice in view state: `state('file:<name>')` is an object URL of a chosen image (empty for any other file) and `state('file:<name>:name')` its file name. Pass them to `DropZone` as `preview` and `status`, so the picture shows before it is sent. The runtime revokes the URL when the choice changes and when it is disposed. |
| Upload cards | A `data-record-dropzone` form that sends a picture holds the file and its state in the layer's view state (`upload:<form id>` with `:name`, `:src`, `:error`): `uploading` while it goes, `error` when `/files` or the command refuses (the form shows no page notice for it). A picture-grid view reads it with `c.state` and adds one `DropZone` item with `status` `uploading` or `error`. `faifo:record-upload-retry` sends the held file again, `faifo:record-upload-dismiss` drops the card; success clears it once the record is read again. See the product page's picture grids. |
| View state | `context.state(key)` reads what a `data-record-state` control set: a button or link with `data-record-value` on click, an input or select on change. It resets when another record opens. A design-system `Menu` whose choices act at once (the attributes a product can still take) builds its items with `recordStateMenuItem({ id, label, state, value })`: the item names the state in its `name` (`__state.<key>`), and the runtime keeps the drafts, closes the menu and leaves focus on the menu's button before the view renders again. |
| Another record over a page | A link on a record page that names another kind's record (`record=<kind>:<id>` on the page's own address, for example an attribute from its product) opens that kind's modal over the page. The page does not answer the link as its own and does not ask about what was typed, because nothing is left; the modal's island opens it. A page whose context reads such records declares `refreshOn: ['<kind>']`: when `faifo:records-changed` names one of those kinds, the open record reads its context again quietly (drafts, tab, view state and an open dialog stay) and answers the event, so the shell does not fetch the page again. It answers while one of its commands runs too, and reads once that command ends. When the modal closes, focus returns to the link that opened it; a link that sat in a `Menu` which has closed since ("New attribute…") cannot take focus, so the menu's own button does. Two records on one document must not share form or control ids. |
| Islands | `recordIsland(name, props)` places an island inside a view; the runtime asks the page's island manager to start it (`ket:islands-attach`) and to dispose it when its host leaves (`ket:islands-detach`). A joint filled with islands renders in a record modal this way. |
| Collection | After a successful command the runtime dispatches `faifo:records-changed` (cancelable); the backend shell re-fetches the content slot as a fragment. The modal lives outside that slot and is untouched. A collection that is a client island reads itself again and calls `preventDefault()` on the event: the shell then leaves the slot alone. It decides after every listener has run, so an island that listens after the shell is still heard. Re-fetching anyway would be a second, stale read: a modal that closes announces before it leaves the address bar, so the fetch would put the record back in the URL and open it again. |

Views are render-pure. They read the context and return design-system markup (`RecordForm`, `Field`,
`DataTable`, `Notice`…); they never fetch, never touch history and never query the document. The runtime
builds `TabbedView` and `TabPanel`; a module supplies the tab's label and view and must not create its own
tab-body wrapper, padding, or scrolling contract.

After a refused submit, keyboard focus moves to the first enabled invalid control. An invalid
checkbox/radio or composed relation group owns the error; its first enabled child receives focus
rather than the non-focusable group wrapper. Typed drafts remain in place.

`RecordFieldForm` accepts a `body` after its standard fields for composed controls such as an ordered
value editor. Standard ERP fields use public `Field layout="inline"` at desktop and mobile widths;
composed field groups keep that same public contract. The Field owns its label/control grid and chevron.
Pass `dirty` when a structural edit changes the draft without leaving a changed visible
input. The runtime combines that flag with native field checks when deciding whether closing needs a
discard confirmation. A public `ReorderList` emits its ordered IDs through a native hidden input change;
the record runtime captures all current fields before applying that view state.

`recordStateSelectControl` is the control of a select whose choice changes what the rest of the form offers. Pass it as a public `Field`'s `control` with the field's `id`, `invalid` and `describedBy`: the control points `aria-describedby` at the help and error the Field draws (`<id>-help`, `<id>-error`), only those shown, so a reader hears why the choice is refused.

A command may supply `issueField(path, submittedForm, context)` to map server validation paths to stable
native control names. Ordered editors map indexed paths using the submitted order snapshot, so an error
stays with its row if the reader later changes the order. Matched native names display inline once;
unmatched and general failures remain in the layer notice.

## Tabs other modules add

A module that owns a record cannot know the tabs a module composed later wants on it. Such a record takes
`extensionTabs(context)` beside its declared `tabs`: they follow the declared ones, pass the same `visible`
filter and render through the same `TabbedView`. A definition that takes extension tabs keeps the fixed
height, because it may gain a tab at any time.

The record's context function supplies them from a joint. A client modal cannot render a joint, so only island
fills cross: the context lists each fill's island, and the view places it with `recordIsland`. The product
template modal reads `product_backend:template.recordTabs` — a module fills it with one island placement, the
island renders the panel with `{ templateId, locale }`, the tab is labelled by the module's
`<module>.productTemplateTab` message and addressed as `tab=<module>`.

A fill is one template for every viewer, so one whose island would only show a refusal names what it needs
in its condition: `{% if may.<module>.<function> %}{% island "…" %}{% endif %}`. A server page renders such a
joint with `jointFor(ctx, url, req, joint, props)` from `backend/screen.ts`, which adds a `may` prop answering
each named function for the viewer (the joint declares `may: 'json?'`); a context function passes its
permission check to `recordIslandsFor` (and `recordTabsFor` for product tabs), which leave out a fill naming a
function the viewer may not call.
Both read the names with `ui/fill-needs.ts`. The shell's `backend:sidebar.foot` works the same way, so the
inbox and activity counts are placed only for whoever may read them; so do the conversation and activities
beside a product (`product_backend:*.collaboration`) and a quotation (`sale_backend:order.collaboration`).

## Creating a record

A collection's create action opens the **same** record modal as its rows, with no record yet. There is
no create page and no separate create modal.

```
# File: URL shape of a create action
/admin/<collection>?<list state>&record=<kind>:new&tab=<tab>
```

- Build the link with `recordModalCreateHref(url, { kind, tab })`. `new` (`RECORD_NEW_ID`) is reserved:
  a kind whose ids could literally be `new` must not use this contract.
- The runtime calls the context read **without an id** (`{}`) and sets `context.creating = true`.
  `<module>.<kind>.modalContext` then returns the empty record's defaults, the choices its form needs
  and the viewer's `permissions` (a viewer who may not create gets a refusal, not an empty form).
  A definition that needs another input shape uses `context.input(id, creating)`.
- Views branch on `context.creating`: hide tabs that need an existing record (members, history…),
  title the modal for creation, and name the create command in the form.
- The create command is the module's existing save function. Give it `after: 'open'`: on success the
  runtime reads the new id (`created(value)`, else the value's `id`), replaces the `:new` history
  entry with the created record and opens it on `openTab` (or the first tab). Without an id it closes.
  `faifo:records-changed` carries the created id, so the collection behind refreshes.
- A child that only exists once the record does (a team's members, a programme's milestones) is added
  after the switch, inside the created record's modal.

## Runtime labels

The runtime shows these labels before a record's context has loaded, so a module passes them in the
page's language through `labels` (an object or a function returning one). The context's `messages`
override them once loaded, the last record's messages carry over while the next one loads, and the
runtime keeps English defaults (`RECORD_LABELS`) so a reader never sees a key. Contexts should
still ship the same keys in `messages`:

| Key | Use |
| --- | --- |
| `recordModal.close` | Close control label |
| `recordModal.loading` | Loading state and provisional title |
| `recordModal.loadFailed` | The record could not be read |
| `recordModal.notFound` | The record is gone or not visible |
| `recordModal.retry` | Retry after a load failure |
| `recordModal.save` | A module's save button, when it has no label of its own |
| `recordModal.errorTitle` | Title of the refusal notice |
| `recordModal.saveFailed` | A command failed without issues, or with a code nothing translates |
| `recordModal.savedTitle` | Title of the notice a succeeded command leaves |
| `recordModal.saved` | A command succeeded and the modal stayed open |
| `recordModal.unsaved` | Title of the question before discarding typed input |
| `recordModal.unsavedDetail` | Message of that question |
| `recordModal.discard` | Confirms discarding typed input |
| `recordModal.keepEditing` | Declines discarding and keeps the layer open |
| `recordModal.confirm` | Title and confirm label of a command's question when its button has no label |
| `recordModal.back` | Declines a command's question |
| `recordModal.deniedTitle` | Title of a read the server refused |
| `recordModal.denied` | A refused read, when the server sent no words of its own |
| `recordModal.uploadFailed` | A file could not be stored |

## Building the island

Author the definition in TSX and bundle it with esbuild into the module's asset root. Keep
`@faifoapp/ketjs-view` external (it is served at `/_ket/view/`) and bundle
`faifo-design` and `@ketvietlab/ketsuite/ui` in, so the island shares the page's single
renderer and renders the same markup the design-system CSS expects.


### Inline photo cells

Use `RecordFieldForm` with `dropzone: true`, an upload command, and a public `DropZone` in `body`.
Selecting a file and dropping a file both submit that form through the record runtime. The runtime
owns uploads, errors, busy state, and the subsequent context refresh. Keep each cell a separate form;
placing the photo matrix inside a note or completion form creates invalid nested forms. File controls
need no module-specific event handler or private design-system attributes.


### Pending actions and inline editors

`recordModalHref(url, { kind, id, tab, dialog })` optionally names an entry dialog with the
`recordDialog` query parameter. The runtime reads the record first and opens only a dialog declared
by that record definition. Opening the dialog performs no mutation: its command still validates
permissions, current version, and fields. This is appropriate for kanban drop confirmation. A normal
record link clears the entry dialog; closing clears it with the record cursor. Do not implement a
second overlay or write on drop.

`RecordStateTrigger({ name, value, children })` wraps a public button to select a record-local view
state, such as the active milestone note editor. The runtime retains form drafts before changing
state. Give editors for different records distinct field names so switching editors never reuses the
wrong draft. For an inline Cancel action, pass `resetFields: [name]` to discard only that
editor's draft while preserving other fields and tabs. State triggers do not save a record.

For a paged checkbox chooser, `context.draftCheckedValues?.(name)` returns the captured
checked values of that field in the current layer, including unmounted pages. Submit
hidden inputs only for selections outside the visible page, once per value; continue
using `draftChecked(name, value, fallback)` for visible boxes. The optional API preserves
compatibility with older contexts and never selects unseen rows. `resetFields: [name]`
and successful command `clearRecordDrafts: [name]` clear all checkbox/radio values of
that exact field, keeping similarly named fields and parent/child layers independent.
The server must still validate every selected record and enforce permissions.

A design-system `RelationSelect` that creates a record in its own dialog (a new attribute value
from a tag picker, say) bubbles `faifo:relation-created` before its choice reaches the form. The
runtime then reads the record again quietly, so the view's own data names the new record (the
variants it makes, its label beside other fields) while drafts, the tab, view state and an open
dialog stay. The picker's change still feeds view state under the field's `name`. The record's
read must therefore include what pickers can create; it is not a second save of the record.
That read draws the record (and the picker's island) anew, so the runtime gives the focus back
to the control inside the record that last took it, by id, when the focus fell to the body; focus
the reader has moved elsewhere stays.

Desktop `fixedHeight` is carried by `--faifo-modal-fixed-height`; it never overrides the mobile full-screen height. Avoid inline `height: … !important` on a ModalSheet.

## Record pages

Product templates, for example, open on their own page: `/admin/product/templates/{id}`, and
`/admin/product/templates/new` for the create action. The record is still rendered client side. General and Attributes & variants are peer Surface cards,
shown together without page tabs; each form keeps its own save action.

```
# File: URL shape of a record page
/admin/<collection>/<id>?tab=<tab>
/admin/<collection>/new
```

- The module declares the island with `defineRecordPageIsland({ kind, client, export })` and its client
  exports `createRecordPage(definition, { path: (id) => '/admin/<collection>/' + id })`. The definition
  is the one a modal would use: context read, tabs, commands, dialogs and drafts are unchanged.
- The page route renders the shell without a top bar or title and places the island through a joint
  with `{ id, tab, title, loading, back, width }`. The island's server view is `recordPageLoading(props)`:
  a `RecordPage` holding a `LoadingState`. The first client render is the same markup, so hydration
  adopts it, then the runtime reads the context and renders the record. The route answers 404 for an
  unknown id before rendering anything.
- `context.presentation` is `'page'`. Views use it to place controls: a page's actions sit in its header,
  so a menu opens downward, and its close trigger reads as the way back to the collection.
- `pageActions` supplies the page header commands (falling back to `actions` for existing definitions).
  `pageAside` and `pageAsideLabel` place supporting record facts in the native `RecordPage` rail.
  `pageAsideWhenStacked` chooses where that rail sits in reading and keyboard order, and on narrow
  screens: `before` (the runtime's default, kept for existing pages) leads with a rail of things to act
  on — a queue's next step, an approval — and `after` lets reference facts (totals, the counterparty,
  history) follow the fields. `recordPageFrame` takes the same choice as `asideWhenStacked`. These
  options apply to both page modes and do not alter modal presentation. Long workspaces use titled `Surface` blocks rather than tabs.
- Quotations and sales orders open on their page too: `/admin/sales/quotations/{id}` (draft, sent and
  cancelled), `/admin/sales/orders/{id}`, and `/admin/sales/quotations/new`. Their lists, the sales overview
  and Create Quotation link there with `returnTo`, so Back returns to the list as it was. A joint whose fill
  is HTML — the print buttons, the order's loyalty link — cannot cross into a client page either: the context
  names those links (`reports` from `ctx.reportsOf`, `loyalty` when the deployment routes
  `/admin/loyalty/orders/{channel}/{id}` and the viewer may evaluate the order) and the view renders them in
  `pageActions`. An open quotation's or order's lines are a FaifoGrid saved at once, including a quotation with
  delivery or invoice history ([quotation line grid](./sale-line-grid.md)). Confirm, cancel and reset move the page to the order's or
  quotation's address.
- A write form has one primary submit. When temporary persistence is needed, give it an explicit
  secondary “Save draft” action beside the primary, backed by actual draft semantics. A workspace
  must not repeat the same editable/save surface in its body and in its action dialog.
- Draft capture treats a compound DateTimePicker as its single named wall-time value. The unnamed
  date/time helpers cannot create competing drafts. Opening a populated dialog is clean; changing
  only its date or time still participates in the discard guard and survives validation rendering.
- Client page dialog/tab changes preserve the route's validated `back` as `returnTo`, so closing a
  short action dialog and refreshing the page keeps the original collection filters and row anchor.
- Closing (the close trigger, or a command with `after: 'close'`) navigates to `back` through the shell's
  own link handling. Switching tabs replaces the address in place; back and forward belong to the shell.
- A command with `after: 'open'` on the create page replaces `new` in the address with the created id.
- Nothing outside the page turns inert, and Escape and Tab are trapped only while a nested dialog is
  open.
- Anchored returns use the framework's `[data-ket-reload]` path when the installed fragment navigator
  discards URL hashes from response URLs. The shipping consumer opts its row/back links into this
  native navigation; list filters still update in place. Close/delete returns also preserve a row hash.
- An in-page anchor inside the page (`href="#<field id>"`, a rail item leading to its field) is moved to by
  the runtime: it scrolls the element to the centre and focuses it, with no history entry. Followed
  natively, the fragment change fires `popstate`, which the KetJS 0.5.1 navigator answers by refetching
  the route, so the scroll resets and every island remounts. Such anchors are never treated as a record to
  open.
- A successful command announces `faifo:records-changed` with `page: true`. The page reads its own
  context again, so the shell does not re-fetch the route behind it.
- Links from the modal era (`?record=<kind>:<id>`) on the collection redirect to the page.

## Record pages on KetJS Form, Store and Mirror

The product variant page (`modules/product_backend/screens/variant/`) is the reference for a record
page written on the KetJS view primitives. A new page, or a page being split out of a large file,
follows it; the product template page (`screens/template/`) follows the same layout for a page whose
save is not a closed form.

A short catalogue record that opens as a modal over its list follows
[List pages and record modals](/ketsuite/list-and-record-modal/); the product tags group
(`screens/tags/`) is its reference.

### One directory per record, one concern per file

```
# File: modules/<module>_backend/screens/<record>/
routes.ts      route table and adapters only: no JSX, no markup, no business rule
context.ts     the context read: record, choices, permissions, placed islands, messages
shell.tsx      the server document: Screen, the page island in its loading state, HelpDrawer
               (pages of one module whose island is the whole page share one: product_backend/screens/page-shell.tsx)
help.ts        the screen's guide, VI and EN (required for every screen)
page.tsx       the client bundle entry: the RecordDefinition and createRecordPage
form.ts        the form schema and the FormData → input mapping, shared by page.tsx and routes.ts
types.ts       the context's data type, shared by context.ts and the views
paths.ts       the page's addresses, shared by server and client
words.ts       the message keys the context ships
<name>.tsx     views: one card, grid or dialog each, render-pure
```

- `page.tsx` is what `tools/build-backend-client.mjs` bundles; nothing server-only may be imported
  from it or from a view. `form.ts`, `types.ts` and `paths.ts` are isomorphic and import no runtime.
- `tools/build-backend-client.mjs` builds every admin entry in one graph with the KetJS client
  compiler. What entries share (Faifo Design, the icons drawn, Markdown) is written once to
  `ket-chunk-<hash>.mjs` in the backend module's `client/` assets, served immutable from
  `/_ket/chunk/`. Add a new entry to that script's list; do not write another esbuild script, or the
  entry carries its own copy of everything it imports.
- A record modal island (`defineRecordModalIsland`) loads at idle: its bundle arrives after paint
  or at the first interaction, so it must open the record from the URL when it mounts, as the
  record runtime does, and never assume it was running when the link was followed.
- A file holds one concern and stays readable in one sitting. Split by what a reader looks for
  (a card, the commands, the dialogs), not by line count; do not leave a re-export shim at the old
  path: move the importers.
- A helper used by one screen lives in that screen's `shared.ts`. A helper that is not about the
  screen (formatting a number or an amount, parsing a typed number, a locale tag) belongs to the
  shared layer: `ui/money-format.ts` (`formatMoney`), `ui/number-format.ts` (`formatNumber`), the
  design system's `formatLocaleNumber` and `parseLocaleNumber` for a number the reader types. No
  view constructs `Intl.NumberFormat` (see [Backend development](/ketsuite/backend-development/);
  `test/money-format.test.ts` enforces it), and two files of one screen never carry their own copy
  of the same helper.
- A client page cannot render a joint. The context names the islands other modules fill into the
  page's joints, already decided for the viewer, and the view places them:

```ts
// File: modules/product_backend/screens/variant/context.ts
const placed = async (joint: string) => {
  const may = await mayFor(manifest.fills, joint, (fn) => ctx.allows(fn, url, req))
  return recordIslandsFor({ manifest }, joint, (fn) => {
    const [module = '', name = ''] = fn.split('.')
    return may[module]?.[name] === true
  })
}
```

```tsx
// File: modules/product_backend/screens/variant/page.tsx
pageAside: ({ data }) =>
  data.collaboration.map((entry) =>
    recordIsland(entry.island, { resModel: 'product.Product', resId: data.record.id, lang: data.lang }),
  ),
```

  Never ship rendered joint HTML inside the context and parse it in the browser.

### Page state: Store and Mirror

A route-context page hands the runtime its state with one line:

```ts
// File: modules/product_backend/screens/variant/page.tsx
pageRuntime: () => createRecordPageRuntime({ kind: 'product.variant' }),
```

`createRecordPageRuntime` (`ui/client/record-page-runtime.ts`) is the only implementation; a module
does not write its own. The record runtime calls `pageRuntime` once per mounted island and keeps
everything it always owned: history, drafts, dialogs, commands, refusals. The page runtime owns the
two things that are state:

| State | Held in | Contract |
| --- | --- | --- |
| View state of the page and of its open dialog (`context.state`) | a KetJS Store (`defineStore`), one instance per mounted island | Two pages of the same kind share nothing; a disposed page takes no more writes. |
| The context the server answered | a KetJS Mirror reading, keyed by `[kind, request href]` | The key carries every company, branch and locale parameter of the read. Every `read` asks the server again (a command may have changed the record) while unchanged parts of the answer keep their identity. A superseded read aborts its request; a refusal stays the refusal the route answered; a malformed answer rejects. |

The Mirror is private to the page. Do not put a second cache beside it, do not read the context
with `fetch` from a view, and do not keep view state in module-level variables: a module-level
value outlives the island and leaks between records. Client state that several islands of one page
must share is a Store attached to the page's lifetime, not a global.

#### Every write renders the whole page

The record runtime draws the page in one view effect, so every write that changes a value it reads
renders the page again: on the product page with 50 variant lines that is about 5 ms in Node. KetJS
signals and the Store skip a write of the same value (`Object.is`), so the runtime only writes a
value that is new:

- **Empty is one value.** Cleared view state is `EMPTY_VIEW_STATE` and cleared issues are the
  runtime's one empty list; the Store starts from `EMPTY_VIEW_STATE`. Never clear with a fresh `{}` or
  `[]`: an empty value that is not the same object renders the page for nothing.
- **An unchanged answer is not a change.** When the Mirror answers with the context the page already
  holds (same identity), `adoptRecordContext` keeps the drafts and their baselines as they are.
  Baselines are settled only when the answer changed; settling with nothing to drop keeps the same
  draft state.
- **No card, no write.** Dropping an upload card that is not there leaves the view state as it is
  (`recordUploadViewState` answers the same object). Writes that go together (dropping the page's and
  the dialog's card, replacing a held file) are one `batch`, so they render once.

`test/record-runtime-renders.test.ts` counts the renders for each of these.

### A command's form schema

A form with a closed set of fields declares one schema, used on both sides:

```ts
// File: modules/product_backend/screens/variant/form.ts
const text = { type: 'text', empty: 'keep' } as const
const decimal = { type: 'decimal', empty: 'keep' } as const

export const variantForm = defineFormSchema<VariantFormValues>({
  fields: { defaultCode: text, barcode: text, weight: decimal, volume: decimal,
    standardPrice: decimal, uomId: text, uomBarcode: text },
})

/** The fields the form posted; one it did not render stays out of the input. */
export const variantFormInput = (form: FormData): Record<string, unknown> => …
```

```ts
// File: modules/product_backend/screens/variant/page.tsx
commands: {
  save: { route: variantPath(templateId, id), form: variantForm, input: variantFormInput, after: 'refresh' },
},
```

```ts
// File: modules/product_backend/screens/variant/routes.ts
const refusal = formRefusal(_)
const form = refusal.check(variantForm, await readForm(req))
if (!form)
  return json({ ok: false, message, errors: formRefusalIssues(refusal, variantForm) }, { status: 422 })
```

- The browser refuses what the route would refuse, without a request, on the same field and in the
  same words. The context ships those words with `formIssueMessages(manifest, lang)`; the page adds
  no validation text of its own.
- The route always checks again: a request does not have to come from the page. A domain refusal
  after the schema passed is answered in the same `{ ok: false, errors }` shape.
- A field the viewer was not shown must stay out of the input (`variantFormInput` sends only what
  the form posted), so a save never writes a default over a value the reader could not see.
- Do not declare `form` for a command whose input is filtered by permission or extended by other
  modules (the product template's `product.saveRecord`): its function validates what it is sent,
  and a schema that can never fail is not validation. Do not wrap a command's payload in a
  one-shot `createForm(...).submit()` to "use Form": the schema on the command is the contract.

Focused tests: `test/record-page-runtime.test.ts` (Store and Mirror), `test/record-command-form.test.ts`
(schema on a command), `test/product-navigation-http.test.ts` (the route's second check).

## Record forms embedded in an SSR page

Use `createRecordPanel(definition)(props)` when a record form belongs inside an existing
page or route tab. Its server view is `recordPanelLoading(props)`. The first client
render adopts that frame; the ready panel reuses record commands, validation, drafts,
permissions and dialogs without rendering another RecordPage, title or navigation.
The enclosing page owns its SSR tabs and content width. `pageActions` supplies the
panel's action row; a submit button targets the single `RecordFieldForm` by form ID.
`pageAside` becomes supporting content below the form. Persistent tab hosts may hide
the panel when another tab is selected, preserving the form draft until it is saved
or the enclosing page is left. Parent route tabs are never intercepted as record tabs.

## Record pages for administration profiles

A profile the reader studies, links to and returns to lives at `/admin/<things>/{id}` as a
`RecordPage` (56rem, no tabs). It reuses the record runtime, so dialogs, commands, drafts and
refusals behave exactly as in the modal.

1. Declare the island with `defineRecordPageIsland({ kind, client, export })`. Its props are
   `{ id, title, loadingLabel, trail?, trailLabel?, envelope? }`, keyed by `id`.
2. The detail route calls the module's `modalContext` itself and passes the result as `envelope`,
   with the collection's `returnTo` as the last trail link. The server writes `recordPageShell`,
   the client adopts the same markup and then shows the record without another request.
3. The client exports `createRecordPage(definition)`: the modal definition without `header` and
   `tabs`, with `body` for the blocks — one titled `Surface` each, returned as siblings so the page
   owns the gap between them — and `pageActions` for the header's commands. A block's groups are
   `Section`s in `Stack({ divided: true })`; block title and group titles are both 14/20/600, the
   hairline before each group carrying the tier.
4. Rows link to the page with the collection's state in `returnTo`. Creating stays a modal over the
   collection; its command `navigate`s to the new page. `?record=<kind>:<id>` redirects to the page.
5. The way back keeps the reader's place. `returnTo` names the row (`rowAnchorHref(listUrl, id)`,
   `#row=<id>`), and the page follows only a `returnTo` that points at its own collection. The
   collection calls `rememberRowAnchor(link)` on a plain row click, `takeRowAnchor()` on arrival,
   passes the id as `FaifoTable`'s `currentRow`, and calls `restoreRowAnchor(rows, anchor)` once its
   rows render: Back puts the row where it stood, the page's way back centres it, focus goes to
   its link, and a row no longer in the results is announced rather than guessed at.
6. A step on the record (change the stay, move room, cancel) is a dialog nested in the page and
   owned by its address (`dialog=<step>`), not a page of its own. A step with several decisions
   reviews its result in a second step dialog before it saves; asking before a hard-to-undo
   change is a `ConfirmDialog`. A step the record's state does not allow opens nothing and the
   page says why. A rejected submit returns to the same dialog with the reader's values and
   `aria-invalid` on the field, and the runtime focuses that field. The page header drops its
   commands below the title once the page is narrower than 48rem.

`close`, `reload`, `open` and tab afters only close the top dialog; the page itself never closes,
and `faifo:records-changed` for its id reloads it in place. A rename saved in the page shows on the
trail's last step (the record's own, unlinked step) and, where the server titled the tab with the
record, on the tab, as it does on the heading.

### A deployment's own person page

A deployment whose people sign in through its own adapter (an external identity provider) serves the
person's page itself, so its commands and context reach the account, never through a modal over the
list. KetSuite's `user_backend` exports `userPageRoute({ joint, context?, beside? })`: the same page,
trail and `returnTo` as `/admin/users/{id}`, filling the deployment's own joint with its record-page
island, reading the envelope from `context` (default `user.userModalContext`) and placing `beside`
(the screen guide) next to it. The deployment serves it at `/admin/users/{id}/profile`, and
`/admin/users/{id}` redirects there, query kept, whenever a live route serves that path; every link to
a person (rows, `?record=user.user:<id>`) lands on the one page. Its client builds the page with
`createRecordPage({ ...userPageDefinition, kind, context, commands })` from
`@ketvietlab/ketsuite/user-modal-client`; `userPageActions(c, lead)` keeps a page-owned control (the
`screen-help` button, the page's way to the guide on a phone) in the same action group as the
commands, so they wrap as one. Where people work is its own dialog: the default company and branch are
`RelationSelect` pickers whose `triggerId` is the field id.

### CSR accounting consumers

`AppTopbar.search.mode="link"` leads directly to a search workspace and emits no
native dialog/template/noscript subtree; `dialog` remains the default. `ListPage`
accepts `busy` and `dimmed`: an island owns delay, stale reads and disposal; the
pattern owns `aria-busy` and `--faifo-opacity-pending`. `Peek.closeControl` accepts a
public client trigger while keeping the summary non-modal. `ConfirmDialog` accepts
`mode="client"`; its cancel command is handled by the client modal owner.

Client-read record pages own `tab`, `dialog` and `dialogId` in browser history and
retain their list trail. Record commands retain an idempotency intent across an
uncertain response; changed input receives another intent, and success clears it.
`recordChanged` exposes captured parent edits to a child decision; a posting
confirmation must require saving those edits first. Runtime effects remain in the
island. Static SSR shell props never carry business data, rights or field options.
Peer Sections inside one Surface or modal use `Stack({ divided: true })`; its
existing token hairline is mandatory, including in CSR presenters.

Record runtime exposes `draftScope` (`record` / `dialog`) to namespace input IDs by owning layer. Route dialog metadata is present on both layers and must not determine control IDs. A refused submit focuses the first invalid control after rendering the retained draft.

Hospitality catalogue commands bind replay fingerprints to the actor, primary company and selected branches. A key from another execution scope is rejected; a successful retry within the same scope returns the original result without claiming another record or parent version.

Route-backed record contexts forward the keys explicitly declared in `context.query`, together with tenant/branch/language scope. Property parents, building defaults and item pagination therefore reach the context reader; undeclared collection filters and modal query fields are excluded.

`@ketvietlab/ketsuite/record-client` also exports `RecordFieldForm` and `recordStateSelectControl` for private browser consumers. Use this entry to keep server-only Suite dependencies out of client bundles.

Client RecordPage dialog, tab and post-command URLs preserve execution scope (including repeated company/branch values) and route context keys declared in `context.query`. They omit unrelated collection filters. The same preservation applies when a dialog closes or a command reloads its record.


Server-rendered record pages may pass `RecordPageIslandProps.dialog` from their destination URL. The runtime opens only a declared step after adoption, including shell fragment navigation where the address may commit after hydration. Read the value in the route; do not infer the destination step from the previous browser address. The step retains its normal permission checks, draft handling and refusal behavior.


Successful commands with `after: 'refresh'` keep their consumed drafts until the refreshed context is
ready. Context adoption and draft consumption run in one render batch, then the retained native form
resets against the new defaults. This prevents a saved cost from reverting visually to its previous
value while derived totals already show the new value. Refusals retain typed input; commands that
retain a dialog draft and inline commands that consume only named fields keep those contracts.


### Live facts derived from native drafts

`RecordDefinition.observeDrafts` opts named native inputs into change-driven
draft reconciliation. Use it for derived facts, such as Sales notices depending on
unsaved line product IDs. A view reads drafts; a domain reader supplies protected
facts. Do not post browser warning/cost text as business authority.

For `recordIsland('backend.ket-grid', ...)`, `config.carry` does not change island
identity. If updated props reflect the exact value already owned by its native
`fg-value` input, the record runtime retains the grid, focus and undo stack. A
parent reset with different carry remounts it; changed rows, permissions, busy
state or any other configuration still create a fresh host. Other islands keep
full-props identity. This is draft reflection, not a general exemption from props
reconciliation.


### Record runtime status surfaces

Saved/error summaries, refused/failed reads and loading content use a working
Surface in the shared runtime. Only the record header may sit directly on the
page canvas. Inside a modal the Surface follows the shared flattening contract;
consumers must not add a compensating wrapper. Keep the stable body slots so a
status change preserves unsaved field/grid input and focus.

## Leaving for related work

Use `RecordNavigationLink` from `ui/client/record-form` for a Back action or a link
from a client-owned record to related work. It renders the design-system link action and
lets the record runtime ask before discarding changes. Declining keeps the mounted fields;
a delayed answer cannot navigate away from a different record. Accepted links use the shell's
native navigation and preserve row-return fragments. Set `returnToRecord` on a related-work
link to return to the current page or modal URL, including collection filters and its row anchor.
Set `inline` where the link sits in running text or a facts strip (a record page's header strip
leading back to the product a bill of materials makes): it renders the design system's `Link`
instead of a link action, with the same discard question and `returnTo`.
Ordinary links outside the record, and
server route-context forms, retain their existing owners.


### Native SSR form departures

Full-page `RecordForm.unsavedPrompt` and URL-owned route dialogs use the public small,
centred `ConfirmDialog` for in-app departures. Keep editing and Escape restore focus;
Discard resumes only the original draft and destination. The native page guard verifies
form values, connection, location and lifetime again after the asynchronous reply.
Repeated departures do not create stacked questions or authorize a later action. A
save-before-navigation question explicitly says Save and continue, retains the intended
native submitter and does not pretend to discard. Reload/close retains the browser's
platform unload guard. Relation controls on an SSR form use server joints; `recordIsland`
placeholders are reserved for views mounted by the record runtime.

Adopting a newly created record ID preserves the original collection opener. When a background refresh replaces that element, closing resolves its current native link before returning focus; the detached create-submit button is never treated as the opener.
