// The modal's one read: the team (or the defaults for a new one), the people to choose from,
// what the viewer may do, and the messages the modal needs.

import { randomUUID } from 'node:crypto'
import { json, text } from '@ketvietlab/ketjs'
import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { TEAM_LIST_FN, TEAM_SAVE_FN } from './paths.ts'
import { teamTarget } from './read.ts'
import type { TeamModalData } from './types.ts'

const str = (value: unknown) => String(value ?? '')

export const teamContext =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const creating = params.id === 'new'
    const edit = await ctx.allows(TEAM_SAVE_FN, url, req)
    if (!(await ctx.allows(TEAM_LIST_FN, url, req)) || (creating && !edit))
      return text('Forbidden', { status: 403 })
    const current = creating
      ? undefined
      : ((await ctx.call(TEAM_LIST_FN, { ids: [params.id] }, url, req)) as Row[])[0]
    if (!creating && !current) return text('Not found', { status: 404 })
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const active = current?.active !== false
    const people =
      edit && active
        ? ((((await ctx.call('sale.getTeamChoices', {}, url, req)) as Row).salespeople as Row[]) ?? [])
        : []
    const memberIds = ((current?.memberIds as string[] | undefined) ?? []).map(String)
    const memberNames = (current?.memberNames as string[] | undefined) ?? []
    // A member or leader who left the company stays named in the team until someone changes it.
    const kept = [
      ...(current?.leaderId ? [{ id: str(current.leaderId), name: str(current.leaderName) }] : []),
      ...memberIds.map((id, index) => ({ id, name: str(memberNames[index]) })),
    ].filter((row) => !people.some((person) => person.id === row.id))
    const data: TeamModalData = {
      lang,
      record: {
        id: current ? str(current.id) : randomUUID(),
        name: str(current?.name),
        leaderId: str(current?.leaderId),
        memberIds,
        monthlyTarget: current ? str(current.monthlyTarget) : '',
        active,
        revisionId: str(current?.revisionId),
      },
      display: {
        leaderName: str(current?.leaderName) || '—',
        memberNames: memberNames.filter(Boolean).join(', ') || '—',
        monthlyTarget: current ? teamTarget(ctx.translate(lang))(current) : '—',
      },
      choices: {
        salespeople: [
          ...people.map((row) => ({ id: str(row.id), name: str(row.name) })),
          ...kept.filter((row, index) => kept.findIndex((other) => other.id === row.id) === index),
        ],
      },
      permissions: { edit: active && edit, lifecycle: await ctx.allows('sale.setTeamActive', url, req) },
    }
    const manifest = await ctx.live(req)
    return json({
      data,
      messages: Object.fromEntries(
        Object.entries(manifest.messages?.[lang] ?? {}).filter(
          ([key]) =>
            key.startsWith('sale_backend.team.') ||
            key.startsWith('sale.error.team.') ||
            key.startsWith('backend.relation.') ||
            key.startsWith('recordModal.') ||
            key.startsWith('backend.validation.'),
        ),
      ),
    })
  }
