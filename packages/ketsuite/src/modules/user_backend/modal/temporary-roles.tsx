import { Badge, Button, DescriptionList, Disclosure, Notice, Section, Stack, Text } from 'faifo-design'
import type { FieldProps } from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { RecordFieldForm, recordStateSelectControl } from '../../../ui/client/record-form.tsx'
import type { RecordCommand, RecordContext } from '../../../ui/client/record-runtime.tsx'
import type { UserModalData } from './user-modal-view.tsx'

type Context = RecordContext<UserModalData>
const label = (c: Context, key: string): string => c.t(`user_backend.temporary.${key}`)
const value = (form: FormData, name: string) => String(form.get(name) ?? '').trim()
const date = (c: Context, input: string): string => {
  const at = new Date(input)
  return Number.isFinite(at.getTime())
    ? new Intl.DateTimeFormat(c.data.lang === 'en' ? 'en-GB' : 'vi-VN', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(at)
    : '—'
}
const localInput = (iso: string, extraHours = 0) => {
  const at = new Date(Date.parse(iso) + extraHours * 3_600_000)
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const input = (c: Context, props: Omit<FieldProps, 'id'>): FieldProps => ({
  ...props,
  locale: c.data.lang,
  id: `user-temporary-${props.name}`,
  value: c.draft(props.name, String(props.value ?? '')),
  error: c.fieldError(props.name),
})
const untilIso = (form: FormData, name: string): string => {
  const at = new Date(value(form, name))
  return Number.isFinite(at.getTime()) ? at.toISOString() : value(form, name)
}
const hidden = (c: Context, suffix: string, version?: number) => ({
  [`temporaryKey-${suffix}`]: c.draft(`temporaryKey-${suffix}`, `${c.data.temporaryCommandKey}:${suffix}`),
  [`temporaryRevision-${suffix}`]: c.draft(`temporaryRevision-${suffix}`, String(c.data.revision)),
  ...(version == null
    ? {}
    : { [`temporaryVersion-${suffix}`]: c.draft(`temporaryVersion-${suffix}`, String(version)) }),
})
const stamp = (form: FormData, suffix = value(form, 'temporaryLease') || 'create') => ({
  idempotencyKey: value(form, `temporaryKey-${suffix}`),
  expectedAuthorizationRevision: Number(value(form, `temporaryRevision-${suffix}`)),
})
const scopeLabel = (c: Context, row: Record<string, unknown>): string => {
  if (row.scopeKind === 'tenant') return c.t('user_backend.scope.choice.tenant')
  const company = c.data.companies.find((item) => String(item.id) === String(row.companyId))
  const branch = c.data.branches.find((item) => String(item.id) === String(row.branchId))
  if (!company || (row.scopeKind === 'branch' && !branch)) return label(c, 'unavailableScope')
  return row.scopeKind === 'branch'
    ? `${String(company.name)} · ${String(branch!.name)}`
    : String(company.name)
}

const grantForm = (c: Context): JSXChild => {
  const scope = c.state('temporaryScope', 'branch')
  const companies = c.data.companies.filter((row) => c.data.memberships.companies.includes(String(row.id)))
  const companyId = c.state(
    'temporaryCompany',
    String(c.data.record.defaultCompanyId ?? companies[0]?.id ?? ''),
  )
  const select = (
    name: string,
    title: string,
    selected: string,
    options: { value: string; label: string }[],
  ) =>
    input(c, {
      name,
      label: title,
      type: 'select',
      required: true,
      value: selected,
      control: recordStateSelectControl({
        id: `user-temporary-${name}`,
        name,
        state: name,
        value: selected,
        options,
        required: true,
      }),
    })
  return RecordFieldForm({
    kind: c.kind,
    command: 'grantTemporary',
    hidden: {
      ...hidden(c, 'create'),
      temporaryId: c.draft('temporaryId', `temporary:${c.data.temporaryCommandKey}`),
    },
    fields: [
      input(c, {
        name: 'temporaryRole',
        label: label(c, 'role'),
        type: 'select',
        required: true,
        value: c.data.roles.find((row) => c.data.actor?.superuser || row.tier !== 'security')?.id ?? '',
        options: c.data.roles
          .filter((row) => c.data.actor?.superuser || row.tier !== 'security')
          .map((row) => ({ value: String(row.id), label: String(row.name) })),
      }),
      select(
        'temporaryScope',
        label(c, 'scope'),
        scope,
        c.data.scopeKinds.map((kind) => ({ value: kind, label: c.t(`user_backend.scope.choice.${kind}`) })),
      ),
      ...(scope === 'tenant'
        ? []
        : [
            select(
              'temporaryCompany',
              label(c, 'company'),
              companyId,
              companies.map((row) => ({ value: String(row.id), label: String(row.name) })),
            ),
          ]),
      ...(scope === 'branch'
        ? [
            input(c, {
              name: 'temporaryBranch',
              label: label(c, 'branch'),
              type: 'select',
              required: true,
              options: c.data.branches
                .filter(
                  (row) =>
                    String(row.companyId) === companyId &&
                    c.data.memberships.branches.includes(String(row.id)),
                )
                .map((row) => ({ value: String(row.id), label: String(row.name) })),
            }),
          ]
        : []),
      input(c, {
        name: 'temporaryUntil',
        label: label(c, 'until'),
        type: 'datetime-local',
        required: true,
        value: localInput(c.data.temporaryAt!, 8),
        help: label(c, 'timeHelp'),
      }),
      input(c, { name: 'temporaryReason', label: label(c, 'reason'), required: true, span: 'full' }),
    ],
    actions: [Button({ label: label(c, 'grant'), type: 'submit', variant: 'primary', disabled: c.busy })],
  })
}

export const temporaryRolesTab = (c: Context): JSXChild =>
  Stack({
    gap: 'default',
    items: [
      Notice({ tone: 'info', title: label(c, 'title'), message: label(c, 'hint') }),
      ...(c.data.temporaryTruncated
        ? [Notice({ tone: 'warning', title: label(c, 'truncated'), message: label(c, 'truncatedHint') })]
        : []),
      ...(c.data.permissions.temporaryGrant &&
      !c.data.actor?.self &&
      c.data.record.active &&
      c.data.temporaryAt
        ? [Section({ title: label(c, 'grant'), body: grantForm(c) })]
        : []),
      ...((c.data.temporaryAssignments ?? []).length
        ? (c.data.temporaryAssignments ?? []).map((row) => {
            const role = c.data.roles.find((item) => String(item.id) === String(row.roleId))
            const live = ['active', 'expiring', 'scheduled'].includes(String(row.state))
            const untilName = `temporaryUntil-${String(row.id)}`
            const reasonName = `temporaryReason-${String(row.id)}`
            return Section({
              title: String(role?.name ?? row.roleId),
              body: Stack({
                gap: 'default',
                items: [
                  Badge({
                    label: label(c, `state.${row.state}`),
                    tone:
                      row.state === 'expiring' ? 'warning' : row.state === 'active' ? 'positive' : 'neutral',
                  }),
                  DescriptionList({
                    items: [
                      { id: 'scope', label: label(c, 'scope'), value: scopeLabel(c, row) },
                      { id: 'from', label: label(c, 'from'), value: date(c, String(row.validFrom)) },
                      { id: 'until', label: label(c, 'until'), value: date(c, String(row.validUntil)) },
                    ],
                  }),
                  ...(row.state === 'expiring'
                    ? [
                        Notice({
                          tone: 'warning',
                          title: label(c, 'expiring'),
                          message: label(c, 'expiringHint'),
                        }),
                      ]
                    : []),
                  ...(live &&
                  !c.data.actor?.self &&
                  (c.data.permissions.temporaryExtend || c.data.permissions.temporaryRevoke)
                    ? [
                        Disclosure({
                          summary: label(c, 'manage'),
                          body: RecordFieldForm({
                            kind: c.kind,
                            hidden: {
                              ...hidden(c, String(row.id), Number(row.version)),
                              temporaryLease: String(row.id),
                            },
                            fields: [
                              ...(c.data.permissions.temporaryExtend
                                ? [
                                    input(c, {
                                      name: untilName,
                                      label: label(c, 'newUntil'),
                                      type: 'datetime-local',
                                      required: true,
                                      value: localInput(String(row.validUntil), 1),
                                      help: label(c, 'timeHelp'),
                                    }),
                                  ]
                                : []),
                              input(c, {
                                name: reasonName,
                                label: label(c, 'reason'),
                                required: true,
                                span: 'full',
                              }),
                            ],
                            actions: [
                              ...(c.data.permissions.temporaryExtend
                                ? [
                                    Button({
                                      label: label(c, 'extend'),
                                      type: 'submit',
                                      name: '__command',
                                      value: 'extendTemporary',
                                      disabled: c.busy,
                                    }),
                                  ]
                                : []),
                              ...(c.data.permissions.temporaryRevoke
                                ? [
                                    Button({
                                      label: label(c, 'revoke'),
                                      type: 'submit',
                                      name: '__command',
                                      value: 'revokeTemporary',
                                      variant: 'destructive',
                                      disabled: c.busy,
                                    }),
                                  ]
                                : []),
                            ],
                          }),
                        }),
                      ]
                    : []),
                ],
              }),
            })
          })
        : [Text({ children: label(c, 'empty'), tone: 'muted' })]),
    ],
  })

const issueField = (field: string, form: FormData): string =>
  ({
    roleId: 'temporaryRole',
    scopeKind: 'temporaryScope',
    companyId: 'temporaryCompany',
    branchId: 'temporaryBranch',
    reason: value(form, 'temporaryLease')
      ? `temporaryReason-${value(form, 'temporaryLease')}`
      : 'temporaryReason',
    validUntil: value(form, 'temporaryLease')
      ? `temporaryUntil-${value(form, 'temporaryLease')}`
      : 'temporaryUntil',
  })[field] ?? field

export const temporaryRoleCommands: Record<string, RecordCommand<UserModalData>> = {
  grantTemporary: {
    fn: 'user.grantTemporaryRole',
    input: (form, c) => ({
      ...stamp(form),
      id: value(form, 'temporaryId'),
      userId: c.id,
      roleId: value(form, 'temporaryRole'),
      scopeKind: value(form, 'temporaryScope'),
      companyId: value(form, 'temporaryCompany') || null,
      branchId: value(form, 'temporaryBranch') || null,
      validUntil: untilIso(form, 'temporaryUntil'),
      reason: value(form, 'temporaryReason'),
    }),
    issueField,
    after: 'reload',
  },
  extendTemporary: {
    fn: 'user.extendTemporaryRole',
    input: (form) => ({
      ...stamp(form),
      id: value(form, 'temporaryLease'),
      expectedVersion: Number(value(form, `temporaryVersion-${value(form, 'temporaryLease')}`)),
      validUntil: untilIso(form, `temporaryUntil-${value(form, 'temporaryLease')}`),
      reason: value(form, `temporaryReason-${value(form, 'temporaryLease')}`),
    }),
    issueField,
    after: 'reload',
  },
  revokeTemporary: {
    fn: 'user.revokeTemporaryRole',
    input: (form) => ({
      ...stamp(form),
      id: value(form, 'temporaryLease'),
      expectedVersion: Number(value(form, `temporaryVersion-${value(form, 'temporaryLease')}`)),
      reason: value(form, `temporaryReason-${value(form, 'temporaryLease')}`),
    }),
    confirm: (c) => label(c, 'revokeConfirm'),
    issueField,
    after: 'reload',
  },
}
