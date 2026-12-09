---
title: Hospitality
description: Hospitality folios, product-backed guest charges, stock boundaries, and billing readiness.
---

# Hospitality

KetSuite Hospitality keeps reservations, stays, operational folios, and guest charges in the public
`hospitality_core` module. A folio is the operational source of truth for what a guest owes. Accounting
may invoice a closed folio, but it does not own or rewrite the underlying stay activity.

## Collection screens

Primary reservation, stay, folio, property, room, room-type, rate-plan, housekeeping-task,
amenity, policy, charge-rule, and billing lists use the shared FaifoTable collection boundary.
The app shell and its location band precede the title and Create action, then URL-backed filters,
tools, and the collection.
The same reactive `ListChrome` owns the result range and previous/next page controls above the
table. A primary list does not render a second pagination footer. Policy types, amenity scopes,
cleaning types and priorities use translated labels while preserving their API enum values.
Property and housekeeping filters retain their submitted values; text search on reference,
stay, folio, and billing lists searches the complete authorized collection using displayed
names and codes. Existing modal actions and decimal money formatting remain server-owned.

Setup forms, property structure tables, record details, and operational boards keep their
specialized composition. Their embedded tables are not primary collection tables.

## Room catalogue and holds

Room creation and configuration require a floor and its building in the same property and company.
API clients may omit the building when the floor identifies it; missing, mismatched or newly assigned
archived locations are refused before any room, inventory, property version or receipt is written.
The form requires both locations, enables Floor after Building, and clears Floor when Building changes.
Legacy rooms without a location must be assigned one on their next configuration save.

Room holds, release and moves serialize on the property's version with catalogue changes. A hold
must fit the selected physical room's adult/child capacity. Arrival, walk-in availability and room
pickers exclude undersized rooms; automatic arrival scans candidates in bounded batches. Children
use physical places. Adding an adult beyond the ordinary capacity requires a configured, explicitly
accepted extra-bed charge. Its purchased allowance is stored on the stay atomically with the guest
and charge; legacy missing allowances mean zero. Moves retain that allowance but cannot exceed the
destination's physical or room-type limits, including its extra-bed support. A room move never
purchases another bed implicitly. Held or occupied rooms cannot change
type, reduce capacity or be archived. Moving an idle room to another type must leave enough
physical inventory for the old type's sold/blocked nights; refusal rolls back the room, both
inventory updates, property version and command receipts. A successful replay returns the original
result without another version increment.

The room-type catalogue modal edits bedding, cancellation policy and up to 100 room amenities in
the same versioned transaction. Replacing the bed layout requires a valid type and 1–50 beds;
keeping an existing mixed layout leaves its bed rows unchanged. Omitted bedding/amenity inputs
from legacy callers also preserve those rows. Amenity replacements reject foreign-company,
wrong-scope, duplicate and newly selected inactive records. Existing inactive assignments remain
editable without losing their labels. Room display names allow at most 120 characters.

The amenity master editor stores optional internal notes and replaces up to 100 room-type
assignments visible in the selected company/branches. Choices and the collection summary
include the property name. Assignments outside that scope are neither returned nor removed.
Omitted notes/assignment inputs from older callers preserve their values; an empty note or
explicit empty assignment array clears only that supplied, authorized data. Changing the
amenity scope refuses existing incompatible assignments, including hidden ones; changing a
select must never implicitly delete hidden form fields. Remove and save assignments first.
New assignments require active amenity, room type and property. Existing inactive choices
keep their labels and can be removed. The optional notes column is a nullable additive
schema change; old rows need no invented backfill.

Amenity assignment writers lock property, room type, then amenities in deterministic order.
Room-type and direct assignment changes advance the affected amenity versions so an older
master draft cannot silently remove a concurrent selection. The master save, scoped link
replacement, content feed, versions and receipt share one transaction. Direct assignment
checks company and branch access before checking an existing link; an idempotent existing
assignment is not an authorization bypass. Its new optional `expectedTargetVersion` and
`expectedPropertyVersion` inputs can also reject a stale target draft.

Rate plans expose meal conditions (`RO`, `BB`, `HB`, `FB`, `AI`, or no configured package),
cancellation policy and availability for new bookings in the native editor and list. An
omitted meal condition from an older caller preserves its value; an explicit empty input
clears it. Pausing a plan does not alter a reservation's agreed price or cancellation snapshot.
The editor reads at most 20 recent `saveRatePlan` operational events for the same company,
property and rate. New events record a closed set of commercial before/after values in the
existing command transaction, with actor and property-local time. Reads omit unknown or
malformed legacy change fields. Older events without differences still show their action;
the UI does not reconstruct missing history. This module-local view does not settle the
separate proposed canonical audit/event schema or its retention policy.

Catalogue function descriptors live beside their named handlers in `functions/*.ts`; the
`functions/index.ts` registry rejects duplicate keys. The 29 pre-existing descriptors were compared
before adding the new catalogue inputs; all their original fields were preserved.

New cancellation-policy dialogs start with the template fee rule. Existing policies whose stored
fee rule is absent retain their configured hours/percentage interpretation; opening an editor
does not silently replace those agreed terms with a template.

## Cancellation policies and agreed text

Cancellation policies are company catalogue records. `active=false` removes a policy
from new selections without unlinking existing room-type/property/rate configuration.
Omitting `active` on an older caller preserves its stored value. Saves and their
`PolicyChange` action share the command receipt transaction, including refusal and
replay. The record projects the latest 20 actions for the same company/policy, with
actor names and time in the company's accounting timezone (UTC when unset). Only
closed changed-field names are logged, without another copy of guest term text.
This module history does not establish a canonical audit schema or retention policy.

New booking agreements capture `cancellationPolicyName` and
`cancellationPolicyDescription` together with type and fee conditions. Desk quotes
show this text and include it in the offer fingerprint. The booking workspace reads
the stored text after later catalogue edits. Both new fields are nullable for old
rows: migration preserves existing agreed conditions without backfilling today's
policy name/description as if the guest had agreed to it. The UI identifies that
legacy absence explicitly.

## Least-privilege permission bundles

Deployments can compose managed job roles from these focused `hospitality_core` bundles. The original
`view`, `operate`, `approve`, `configure`, and `sensitive` bundles remain available for compatibility;
the focused bundles grant the same exact function keys without widening an existing role.

| Bundle | Intended authority | Deliberately excluded |
|---|---|---|
| `reservation-input` | Quote, create, amend, and read reservations and availability | cancellation approval, stay operations, folios, guest documents |
| `housekeeping-attend` | Read cleaning work in the effective assignment scope, start it, and complete it | guest documents, reservations, folios, charges, room-status override |
| `housekeeping-supervise` | Create or cancel cleaning work, inspect room context, and set room status | folios, charges, guest documents |
| `night-audit` | Read operational stays and folios, preview/request night audit, and mark no-show | charge entry, payment, invoice, accounting posting |
| `revenue-operate` | Read inventory and reservations; maintain rates, restrictions, allotment, and cancellation policy | charge entry, folio payment, guest documents |
| `compliance-operate` | Read and progress stay-notice submissions | folios, charges, guest documents, reservation mutation |
| `property-reference` | Read property identity and timezone needed by a focused workflow | room, guest, folio, charge, and configuration mutation |

A housekeeping supervisor role normally composes both housekeeping bundles. Product deployments remain
responsible for mapping these bundles to managed roles and for adding private OTA permissions. Assignment
scope continues to use the shared tenant, company, and branch authorization model; a deployment-specific
property guard is a separate record-access concern. Temporary elevation must use the audited, owner-bound,
expiring break-glass path rather than adding a broad permanent bundle.

Native record reads and legacy function-list readers enforce the same active-company and selected-branch
boundary. Property-owned lists, summaries, inventory feeds and night-audit previews filter the database
before counts, pagination and relation preloads; omitting `propertyId` does not widen access. Stay guests
and identity documents resolve their owning stay before exposing any data. A branch-limited actor cannot
read or modify an unassigned identity document: without a stay there is no property authority to verify.
Company-wide callers retain their existing company-scoped document workflow. Reservation quotes also
check property access before returning rates or availability. These guards do not define a separate
actor-to-property assignment policy or grant additional function capabilities.

Night audit uses one public inline RecordForm for property and date in its working Surface.
Native GET keeps repeated company/branch scope. Arrival decisions and close commands own peer
Surfaces; an undecided readonly arrival never implies no-show. A refused decision retains only
that admitted row's choice and reports its field error before an explicit retry.
Next-shift warnings count notices needing information and, through the deployment's stock
adapter, requests awaiting an outcome. They never add a close blocker. The read returns
aggregates without document or price payloads; repair links require their own reader grants.
Unavailable property scope is denied, and native links never silently switch an explicitly
requested unavailable property to another one.
Inventory rule dialogs keep inline fields. Native Save and Cancel return to the exact matrix
cell, or the page change command, using public link IDs and native fragments; filters and scope
remain in the URL. This does not imply real OTA delivery or acceptance of a production pilot.

The native property form edits street lines, locality and postal code through the existing property
writer. Saving an older form without those fields preserves its stored address and structured country /
division references. Clearing an explicitly submitted address field clears only that field. Creation
keeps the form's record id and request key across validation and response-loss retries; a successful
replay returns the same property without a second row or revision. Form actions, cancellation links
and post-save redirects retain the selected company, branches and language.

Room and Room Type permalinks use the same native record definition as their catalogue modals when
the reader has the corresponding record-context permission. A shared scoped projection loads fields,
choices and capabilities without calling another route handler. Each page has one identity header,
a scope-preserving Back action, and save refreshes the same record with its current revision. Bedding,
amenities and cancellation policy use the same controls and preservation rules in both presentations.
The page body remains canvas: Room owns one titled working `Surface`, while Room Type owns
a titled `Surface` for each field group. The modal reuses those groups as divided `Section`s
inside its existing overlay. Related work and history are divided sections in the page's
existing reference rail, without a second frame or inset.
Existing custom roles without the newer record-context capability retain their compatibility page
with their original exact read/write capabilities. Room archive/restore uses the native record confirmation; compatibility confirmation URLs remain
available for old forms and refuse archive of an occupied room.

Both records show their latest 20 existing property-scoped configuration/lifecycle actions,
with the recorded actor and property-local time. Reads match company, property, entity and
closed action names; unknown payload fields are never projected. Legacy events without field
differences are shown as recorded actions, without fabricated before/after details. Room types
link to their property's content tab, and active rooms link to operations when the viewer has
the destination's required capabilities. Related links and Back use `RecordNavigationLink` so
leaving a draft asks first. The property workbench keeps a scoped header return link across its tabs,
including a return to a room type that opened content. This does not settle a canonical audit schema
or retention policy.

The legacy full-page Room and Room Type create/edit POST routes keep the same id, request key and attempted
version through refusals and response-loss retries. An outdated form cannot overwrite a newer revision;
refreshing it is required before saving a correction. Read-only callers see disabled fields without
save/archive commands, and create/edit/archive POST routes check the exact capability. Archive and
restore carry their own version and request identity. Catalogue Back links accept only known local
workspaces, preserve filters and a row anchor, and replace any returned tenant scope with the current
company and branches. Compatibility RecordForm controls consume the same responsive input typography
tokens as the design-system fields.

Standalone Building and Floor compatibility pages use one `RecordPage` identity. Their edit forms
carry both the location and parent-property revisions, retain the attempted draft and request key on
refusal, and preserve company/branch/language through submission and return links. Read-only readers
have disabled fields and no write commands. Child rows open the corresponding native record modal.
The shared native-form guard protects edits before navigation or a different command. A refused form
marks its retained values as an initial draft; declining navigation keeps the mounted controls.
Archive/restore first opens a `ConfirmDialog`; an active dependent floor or room disables archive,
and the domain writer independently refuses the same operation with no row or parent change.

The older collection forms for Building, Floor, Rate Plan, Amenity and Cancellation Policy also carry
a stable record id and request key. Replaying a committed form returns its original result without a
second row or revision. A duplicate-code refusal keeps the draft and identity so a correction can be
submitted. A cached form without its identity is refused and asks the reader to reopen it, rather than
creating a new identity on every POST. Collection creation and structure edit/lifecycle routes check
their exact write capability before reading or writing command data.

The room-type list shows the active physical-room count and whether at least three photos are
associated with that type. A new type has zero physical rooms and a **Missing photos** warning.
The property list shows its missing-content count using the same language, photo, policy and
check-in/out rules as the property workbench. Enrichment aggregates only children of the already
scoped page and returns counts, without image URLs or translated descriptions. Sale and OTA
readiness continue through the existing property lifecycle checks.

Collection dates received as `YYYY-MM-DD` remain calendar dates: they display without a made-up time
and cannot move to the previous/next day in another time zone. Timestamp fields still show their
property-local date and time. OTA arrival/departure dates use this same display contract.

## Charge contract

Every charge records an immutable business description, type, quantity, unit price, amount, and an
idempotent source key. Retrying the same id or source key with identical content returns the original
charge. Reusing either key with different content is rejected, including when two requests race.

Charges may also reference a catalogue `product.Product` and a compatible `uom.Unit`. The product and
its template must be active and saleable. This reference gives reporting, pricing, and integrations a
stable catalogue identity without making Hospitality responsible for stock.

| Charge | Product | Fulfilment | Owner |
|---|---|---|---|
| Room, spa, service, discount | Optional | `none` | Hospitality |
| Minibar or another stock-backed item | Required goods product | `external_stock` | Private deployment connector |

`external_stock` is a boundary marker. The public module refuses to post such a configured extra line
directly. A deployment connector must first obtain a durable stock result and then call `addCharge`
with the goods product, unit of measure, and the same idempotency identity. The public package neither
imports a private stock module nor stores private remote identifiers.

```mermaid
%% File: docs/src/content/docs/ketsuite/hospitality.md
flowchart LR
  U["Guest service request"] --> C["Private fulfilment connector"]
  C --> S["Stock authority"]
  S -->|durable success| C
  C -->|product + uom + source key| H["hospitality_core.Charge"]
  H --> F["Operational folio"]
  F -->|closed + ready| A["Accounting invoice"]
```

The folio screen intentionally omits minibar from manual charge choices. Allowing an operator to post
it there would bypass the stock acknowledgement and could make the guest folio disagree with stock.

## Billing readiness

The billing queue lists open as well as closed folios so an operator can see and repair every blocker.
Invoice submission remains unavailable until the folio is closed, contains charges, all charge types have an
accounting rule, a sales journal exists, and the payer is present. Each blocker links to the nearest
repair screen. The readiness payload contains operational identifiers only and does not expose guest
contact or identity data.

The native guest-bill page and invoice dialog also show the prerequisites and their scoped
next step. Configuration links require the corresponding configure/write permission; a reader
instead asks an authorized owner. A closed bill without charges is not an invitation to invent
a fee or reopen it: it explains that no invoice is due, with corrections left to the owner process.
Related-stay and reservation links preserve company/branch/language and still use server record guards.

## Inventory reconciliation

`getInventoryWorkbench` compares the displayed seven property-local nights and up to 25 active
room types with confirmed and checked-in Reservation commitments. Hourly reservations do not
consume the nightly ledger; legacy null room quantities count as one. The comparison uses database
aggregates, never guest or reservation lists. Each mismatched cell shows both counts and an operator
notice. A ledger version changed during the read yields **Recheck required**, not confirmed drift.

`reconcileInventory({ propertyId, from?, page?, includeInactive?, requestKey })` records a bounded,
replay-safe run, including inactive room types by default. The native **Reconcile and record** action
passes `includeInactive: false` to check the active room-type page visible in the matrix.
`getInventoryReconciliations({ propertyId })` returns the latest
20 run summaries without guest data. Both enforce company, branch and property access; the write
requires the revenue operation capability. Reusing a request key for different inputs is refused.
Neither command changes sold inventory, physical capacity, blocks or `totalManual`.

The hourly `scanInventoryReconciliation` worker fans out in batches of 50 properties. Company-scoped
`reconcileInventoryWindow` jobs cover every room-type page and the next 365 property-local dates,
continuing in seven-night windows. Each durable window saves an `OperationalChange` with action
`inventory-reconciliation`. A moving snapshot retries; a replay records the same result once.
Workers must be running for periodic checks. The live matrix still compares on every read.

```mermaid
%% File: packages/ketsuite/src/modules/hospitality_core/functions/inventory-reconciliation-jobs.ts
flowchart LR
  Trigger[Hourly scan or operator request] --> Scope[Company and property scope]
  Scope --> Window[25 room types and 7 nights]
  Window --> Compare[Reservation aggregates versus ledger]
  Compare --> Stable{Ledger versions stable?}
  Stable -->|No| Retry[Retry without publishing drift]
  Stable -->|Yes| Report[Persist counts and marked dates]
  Report --> Operator[Operator investigates before any correction]
```

## Data model boundary

- `ExtraLine` describes a requested or recurring service and carries optional product, UoM, charge
  type, and fulfilment kind.
- `Charge` is an immutable posted line. Voids preserve the original row as audit evidence and adjust
  the folio through a correction.
- `Folio` owns the operational total using compare-and-set updates in the same transaction as a new
  charge.
- Product remains tenant-wide catalogue master data. Stock tracking and stock moves remain outside
  the public Hospitality datastore and are coordinated by an explicit deployment connector.

This split also covers separate deployments: Hospitality can run without Stock, while an installation
that enables minibar must provide the connector and its reconciliation evidence.

### Service worklist and target selection

The service worklist searches descriptions, guest names, reservation/stay codes and external booking
references. A whole room code finds the guest currently checked into that room, including services
attached to the reservation. Moving the guest removes the old room from these results. Guest-name
matching is case-insensitive and preserves accents. SQL wildcard characters in a search are literal.

Related-key lookups are bounded at 500 matches per model and remain inside the requested company,
branch and property. Partners use the tenant-shared address book; matched ids only contribute through
scoped reservations/stays. A truncated lookup returns `partial: true`; the worklist warns that results
and counts may be incomplete and asks the operator to narrow the property or search. Only the visible
page receives guest/room/unit and charge-evidence enrichment.

Active/stopped, stock-backed, every-night and on-request views are database predicates. Charged means
at least one active charge for the same service and guest bill; voided charges do not qualify, and
multiple nightly charges count as one service. Needs preparation identifies active stock intentions.
Counts follow the search and ignore the selected view; overlapping views do not imply payment.
Related-state facets evaluate at most the newest 2,000 matching services, with deterministic ID ties.
Beyond that bound, `partial: true` warns that both results and counts are incomplete; narrow the
property, date window or search. Enrichment still reads only the visible page, without per-row reads.

`hospitalityServiceCollection` is the public collection composition contract. A deployment may use
`collectionSearchFunction` with an extended definition to add its stock evidence and declared read
effects, without putting private stock tables in the public core. A collection's optional `prepare`
hook returns a scoped window predicate, related-state predicates and the partial flag before counts
or pagination run. It must not use global mutable state. The Hospitality stock connector adds a
Check stock outcome view for uncertain sends, excludes those sends from Needs preparation, and
links to the existing request instead of offering another preparation. A fresh, editable stock
service links to its source preparation; access to each link is checked independently.
The create form's guest selector also accepts a current room code and labels a choice with guest,
room (when occupied) and booking/stay code. Saving the intention does not post charges or move stock.

### Native forms and operational guides

Hospitality uses the public FormGrid through RecordFieldForm. Long room-type forms group identity, occupancy, bedding/amenities and selling terms in named Sections. Arrival, walk-in and added-guest forms give each adult a named region while preserving canonical field names, raw refused values and one form owner. Repeated sections use three columns where their container permits; mobile fields stack. Added guests keep the next adult number from the current stay.

When an action refreshes its record, relation fields retain the newly saved selections. In particular,
starting an assigned housekeeping task keeps its room and assignee visible before opening the checklist.

Notices show the related stay code and **Stay room** (the stay's current/last room, not a historical
submission-room snapshot). Search matches guest, manual receipt, stay code and room code. Related
facts are projected only when their company/property matches; legacy cross-property references stay
blank and do not create search hits. Related search is bounded and reports an incomplete result when
its 1,000-reference window is exceeded. Document numbers remain masked.

Notice **Record submission and open next** / **Confirm and open next**, and housekeeping **Complete
and open next**, reuse their normal writer, revision, request identity and refusal behavior. Only a
successful write navigates. The queue reads the current paged collection and at most its next page
through the actor's permitted reader, preserving search, facets, sort, page size and execution scope.
The last result returns to its filtered list without wrapping; a single result has no next command.
Read-only viewers may only open another result. Opening a work checklist preserves the original
list return address and asks before discarding unsaved edits. Its completion still requires the four
checks and current assignee/supervisor access. These notice commands record manual evidence; they
do not transmit to a government service or fabricate an external receipt.
Every existing task, including read-only and completed work, offers **View task and checklist**
from its list record. Reading saved work does not require completion or assignment authority.

The housekeeping worklist shows assigned staff and the deadline in the property's timezone.
Search folds Vietnamese accents for staff/room names, also matching task codes, types and notes.
An assignee filter uses `unassigned` or `user:<id>`; changing property clears that narrowing.
Staff choices and names come only from tasks in the permitted company/branch/property, and never
include contact or credential fields. Missing staff information and unassigned work are distinct.
Checkout-cleaning facets overlap lifecycle facets. **Rooms needed first** places unfinished
checkout work first, then other work in progress, then pending work, and completed/cancelled work
last. **By room number** uses the actual related room code with numeric comparison; both keep an
ID tie-break and exact page boundaries. Invalid legacy room references have no related facts.
Collection admission also checks the owning property's company and branch before counts or paging;
a corrupt child row cannot borrow a foreign property with a matching branch ID. The runtime refuses
requests without company scope.

These two virtual orders use at most 2,000 task reference rows, favoring unfinished work before
recent history, and then fetch only the requested page of full rows. Counts run in the database
over that admitted window. A larger book reports **Book incomplete**; narrow the property/search
before treating its totals as complete. Staff choices cap at 1,000 distinct referenced staff.
Folded room search streams scoped keyset pages of 100 and caps matching references at 1,000, so
an early candidate window cannot silently hide a later exact room-name match. These are bounded
read-model snapshots, not a browser download of the entire task collection.

Screen-owned VI/EN Help includes compact top-down decision workflows. Mermaid uses the shared loader, semantic decision/outcome classes and accessible source fallback; guides do not supply themes or content CSS. Navigating to another screen replaces its guide through the existing content slot.


## Property profile and native draft ownership

The property form uses public `RecordForm.groups` inside its working `Surface`.
Legacy native edits that omit address controls validate against the scoped saved address and
preserve it. An explicitly blank required street, or a new property without one, is still refused;
stored fallback values never replace the raw posted draft.
Identity, address/contact and stay settings share one save, property CAS and receipt.
Reservations email and phone use the existing company-scoped `PropertyContact`
with type `reservation`; omitted fields preserve legacy facts, explicit null clears
that one contact field, and a refused or stale command writes neither profile nor contact.
The installed address catalogue supplies provinces and dependent wards through
bounded hospitality readers. Reading never installs a catalogue. A selected historical
address stays visible; the canonical Address validator owns current-catalog and country
rules. Missing catalogues disable new selections while preserving the saved ID.

Published property fees expose five informational types (parking, city tax, internet,
resort fee, other), exact company-currency amounts, basis, inclusion and publish state.
They do not post folio charges; extra beds remain service offerings. Native fee commands set `publishedFee` and reject extra beds, while legacy API callers can retain their historical extra-bed configuration. The published-fee workbench excludes those service rows. Older fee callers
that omit active state retain an existing inactive value.

Gallery multipart forms compose `NativeImageField` over public `ImageDropZone`.
Choosing or dropping one file updates an object-URL preview, without posting or losing
category/caption. The input remains in the parent native multipart form. Replaced and
unmounted previews revoke their object URLs. Server validation and scoped storage
ownership still control upload acceptance; an error requires selecting the local file again.

Native page and route-modal departures use the public centred `ConfirmDialog` with
VI/EN labels, focus return and Escape. A pending question owns its original form,
location and draft; stale or aborted replies cannot navigate a later screen. Other native
forms retain their submitter, and browser unload keeps the platform's unload prompt.

Native property routes validate their form shape with the adjacent `propertyProfileFormSchema` and shared `formRefusal`. Raw posted controls are retained separately from normalized command values, and shape/domain refusals mark the owning Field and relation trigger. Presentation state never enters `saveProperty` inputs. Profile saves append only changed field names to scoped history; workbench history omits raw event details.

The property branch picker reads at most 1,000 active branches through the existing company/branch scope; it needs no company-administration grant. New forms select an admitted explicit branch context, otherwise the admitted central branch or the sole admitted branch. They never silently choose the first of several noncentral branches or post an inaccessible central branch.

Property, room and room-type create routes render the canonical `RecordPage`, with their form and refusal feedback inside one working Surface. Older detail renderers keep their compatibility frame; the new forms do not add another page pattern.

The branch directory lookup belongs to Hospitality configure, with the current branch projected separately for readers. New reader function keys change managed-role digests: an authorized deployment must run `user.syncRoleTemplates` before opening traffic. Local verification uses isolated signed identities and never changes production roles.

## Native room catalogue

The room catalogue reads `searchRooms` with `roomCatalogue: true`. Its facets describe
the Room's usage (`active`/`inactive`), independently of its cleaning/occupancy status.
Existing callers that omit this optional input retain the original operational-state
facets. The mode belongs to the reader and is not a mutable URL filter. Collection
navigation and canonical server responses retain it without changing shared stores.

The same paged read returns scoped room-type/floor choices for the selected property,
physical capacity, building/floor labels and the current page's bed facts. Choices and
related search use bounded catalogues; an incomplete related set returns `partial`
and the existing visible narrowing hint. Bed summaries are omitted if their set is
incomplete. Legacy cross-property type/building/floor references do not expose labels
or beds from the other property. Usage counts apply to the complete filtered result,
before paging. Property changes clear dependent type/floor filters.

The list links to the selected property's structure with the collection return URL.
New-room modals inherit a requested type/floor only after scoped active lookups;
the floor's building must also be active. A URL never grants a reference permission.
Changing a parent still clears incompatible choices while retaining other drafts.

Catalogue pickers fold case and accents without changing stored labels or installing
database extensions. Searches stream scoped candidates in 100-row keyset pages,
returning at most the requested 1–100 matches in stable name/ID order. Digit anchors
narrow numbered-room searches; Unicode text is verified after reading. Filtering only
the first candidate page would lose later matches and is not the lookup contract.
These are internal web readers; the curated staff HTTP endpoint/schema set is unchanged.


### Authorized room guest context

The room board and its non-modal Peek remain guest-identity-free under the
`housekeeping-attend` and `housekeeping-supervise` bundles. A separate
`getRoomGuestContext` read in `hospitality_core.view` supplies only display name,
booking/stay code and dates to an authorized desk reader. It admits checked-in
occupants of that room and draft stays with a live held assignment and a canonical
confirmed reservation. Company, property and branch closure applies to every relation;
expired, cancelled, orphaned or cross-property holds supply no guest facts. Legacy
occupants can show their own stay facts without inventing a reservation link.

The reader inspects at most 20 current stays and 20 held references and reports
`partial` when either bound is exceeded. Names are batch-read; documents, contact
fields, folio amounts and notes are not projected. The route only calls this reader
when permitted. A canonical reservation link also requires workspace read access;
its move dialog requires `moveRoom`. A reader gets a view link without a write dialog.
Room holds link to their reservation for review/release. Both keep the board's
property, floor, query and selected Peek in a scope-normalized `returnTo`. Existing
room/stay command permissions, CAS, inventory and overlap checks are unchanged.

Legacy housekeeping reads follow the same privacy boundary: `getHousekeepingRoom`
projects only `currentStay.checkOut` for preparation, and `getCleaningTask.stay`
contains only the scoped `id` and `code`. Neither returns an entire Stay or Partner.
The operational room page obtains a guest name/link only through the separate
reader; permission to view housekeeping does not imply guest or financial access.
Housekeeping relations with a mismatched property are closed.

Operational-room block and failed-inspection dialogs use public inline Fields at
phone and desktop widths. Their public modal draft guard asks before changing
kind, closing or leaving edited input; refused values remain an initial draft. The
legacy status form uses public RecordForm inside one Surface and needs explicit
status-write permission. Assignment opens a preselected native record only with
its writer permission. Legacy POST and Back retain execution scope and source
query; no additional frame is placed around an already surfaced fallback form.
