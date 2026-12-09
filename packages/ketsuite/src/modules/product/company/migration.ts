/** Offline migration tooling; none of these helpers changes application scope or writes tenant data. */
export {
  catalogueIdentityResolver,
  companyCatalogueModels,
  planCatalogueCompanyIdentities,
} from './identities.ts'
export type {
  CatalogueCompanyIdentity,
  CatalogueIdentityPlan,
  CatalogueReference,
} from './identities.ts'
export { inspectCatalogueCompanyIdentities } from './preflight.ts'
export { companyCatalogueModules, sharedCatalogueModules } from './catalogue.ts'
export { splitCatalogueByCompany } from './split.ts'
export type { CatalogueSplitReport } from './split.ts'
export {
  assertNoQueuedCatalogueJobs,
  catalogueIdDetector,
  preserveCatalogueEvidence,
  settleCatalogueCompanyProjection,
  projectCatalogueCompanyRows,
} from './projection.ts'
export type {
  CatalogueCompanyProjection,
  CatalogueOwnerPolicy,
  CatalogueProjectedRow,
  CatalogueProjectionReview,
  CatalogueQueuedJob,
} from './projection.ts'
