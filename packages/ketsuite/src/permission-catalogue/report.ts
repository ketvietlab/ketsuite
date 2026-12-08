import type { CatalogueSource } from './source.ts'

// Printing does not need a bundle of its own: `/reports/{report}/{id}` first calls
// the report's source (`sale.getQuotationReport`, held by `sale.report`), which
// enforces the reader's grant and active company, then reads the template and the
// PDF cache through these functions as the trusted render route.
export const permissions = {
  posture: 'permission-bearing',
  bundles: ['configure', 'view'],
  functions: {
    getTemplate: ['read', 'view'],
    listDefinitions: ['read', 'view'],
    listVersions: ['read', 'view'],
    manageTemplates: ['configure', 'configure', 'report.template-policy'],
    publish: ['configure', 'configure', 'report.template-policy'],
    rollback: ['configure', 'configure', 'report.template-policy'],
    saveDraft: ['configure', 'configure', 'report.template-policy'],
  },
  exemptions: {
    getCache: ['internal-route', 'report.trusted-render-route-or-worker'],
    storeCache: ['internal-route', 'report.trusted-render-route-or-worker'],
  },
} satisfies CatalogueSource
