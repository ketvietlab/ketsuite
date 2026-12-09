import { type Manifest, SESSION_COOKIE } from '@ketvietlab/ketjs'
import { type ChannelAuth, type ChannelProfile, demands, resolves } from './core.ts'

/**
 * Each profile presents its credential differently, and a document naming the
 * wrong one produces a generated client that cannot authenticate at all. A
 * customer arrives with a bearer token or the storefront cookie; staff uses the
 * framework session cookie in browsers and a deployment-resolved opaque Bearer
 * session in native clients.
 */
const SCHEMES: Record<ChannelProfile, Record<string, unknown>> = {
  customer: {
    bearer: { type: 'http', scheme: 'bearer' },
    customerCookie: { type: 'apiKey', in: 'cookie', name: 'ket_customer_session' },
  },
  staff: {
    staffBearer: { type: 'http', scheme: 'bearer' },
    staffCookie: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE },
    staffGateway: { type: 'apiKey', in: 'header', name: 'x-ket-gateway-assertion' },
  },
  pos: {
    posBearer: { type: 'http', scheme: 'bearer' },
    operatorBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
  },
  integration: {},
}

/**
 * Schemes the facade never offers on its own.
 *
 * `operatorBearer` is the upstream identity an enrollment handler verifies for
 * itself, so it belongs to the routes that name it in `credentials` and to no
 * other. Naming the exceptions rather than re-listing every profile's schemes
 * keeps `SCHEMES` the only place a scheme is declared: a new one added there is
 * offered, instead of being silently dropped from every route's security.
 */
const HANDLER_VERIFIED: Record<ChannelProfile, readonly string[]> = {
  customer: [],
  staff: [],
  pos: ['operatorBearer'],
  integration: [],
}

const offeredSchemes = (profile: ChannelProfile): string[] =>
  Object.keys(SCHEMES[profile]).filter((name) => !HANDLER_VERIFIED[profile].includes(name))

const securityFor = (profile: ChannelProfile, auth: ChannelAuth, credentials?: string[]): unknown[] => {
  if (credentials?.length) {
    for (const name of credentials)
      if (!(name in SCHEMES[profile]))
        throw new Error(`channel profile "${profile}" does not define credential scheme "${name}"`)
    return credentials.map((name) => ({ [name]: [] }))
  }
  if (!resolves(auth)) return []
  const offered = offeredSchemes(profile).map((name) => ({ [name]: [] }))
  return demands(auth) ? offered : [{}, ...offered]
}

const operationPath = (path: string, profile: ChannelProfile): string =>
  path.slice(`/api/${profile}/v1`.length) || '/'

/**
 * A response is JSON unless its schema names a binary body: `{ type: 'string',
 * format: 'binary', contentMediaType }` is served as that media type, the way an
 * image route answers with the file itself.
 */
const contentOf = (schema: unknown): Record<string, { schema: unknown }> => {
  const held = schema as { type?: unknown; format?: unknown; contentMediaType?: unknown } | null
  return held?.type === 'string' && held.format === 'binary' && typeof held.contentMediaType === 'string'
    ? { [held.contentMediaType]: { schema: { type: 'string', format: 'binary' } } }
    : { 'application/json': { schema } }
}

export const openApiDocument = (manifest: Manifest, profile: ChannelProfile) => {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const [path, entry] of Object.entries(manifest.routes)) {
    const contract = entry.contract
    if (contract?.profile !== profile) continue
    const parameters = [
      ...Object.entries(
        (contract.request?.params?.properties as Record<string, unknown> | undefined) ?? {},
      ).map(([name, schema]) => ({ name, in: 'path', required: true, schema })),
      ...Object.entries(
        (contract.request?.query?.properties as Record<string, unknown> | undefined) ?? {},
      ).map(([name, schema]) => ({
        name,
        in: 'query',
        required: ((contract.request?.query?.required as string[] | undefined) ?? []).includes(name),
        schema,
      })),
      ...Object.entries(
        (contract.request?.headers?.properties as Record<string, unknown> | undefined) ?? {},
      ).map(([name, schema]) => ({
        name,
        in: 'header',
        required: ((contract.request?.headers?.required as string[] | undefined) ?? []).includes(name),
        schema,
      })),
    ]
    paths[operationPath(path, profile)] = {
      [contract.method.toLowerCase()]: {
        operationId: contract.operationId,
        ...(contract.summary ? { summary: contract.summary } : {}),
        security: securityFor(profile, (contract.auth ?? 'public') as ChannelAuth, contract.credentials),
        ...(parameters.length ? { parameters } : {}),
        ...(contract.request?.body
          ? {
              requestBody: {
                required: true,
                content: {
                  [contract.request.bodyMediaType ?? 'application/json']: { schema: contract.request.body },
                },
                ...(contract.request.maxBodyBytes
                  ? { 'x-max-body-bytes': contract.request.maxBodyBytes }
                  : {}),
              },
            }
          : {}),
        responses: Object.fromEntries(
          Object.entries(contract.responses).map(([status, schema]) => [
            status,
            {
              description: status.startsWith('2') ? 'Success' : 'Error',
              content: contentOf(schema),
            },
          ]),
        ),
        'x-ket-capability': contract.capability ?? null,
        'x-ket-auth': contract.auth ?? 'public',
        'x-ket-idempotent': contract.idempotent === true,
      },
    }
  }
  return {
    openapi: '3.1.0',
    info: { title: `KetSuite ${profile} API`, version: '1.0.0' },
    servers: [{ url: `/api/${profile}/v1` }],
    paths,
    components: { securitySchemes: SCHEMES[profile] },
  }
}
