import type { CatalogueSource } from './source.ts'

export const permissions = {
  posture: 'permission-bearing',
  // `work` runs the shop floor (a worker starts, pauses and finishes operations) without
  // planning orders; `operate` plans and runs them.
  // `cost` reads what an order costs, apart from running it: workers do not see prices.
  // `sale-record` lets sales read the production orders and record use for the floor on the orders
  // of its own sales; `sale-record-all` widens recording to every order of a sale with a
  // salesperson (M11, Q20). BOMs, operations, costs and lot tracing stay with `view`/`cost`.
  bundles: ['approve', 'configure', 'cost', 'operate', 'sale-record', 'sale-record-all', 'view', 'work'],
  functions: {
    approveBom: ['approve', 'approve', 'manufacturing.configuration-audit'],
    archiveBom: ['configure', 'configure', 'manufacturing.configuration-audit'],
    cancelProduction: ['approve', 'approve', 'manufacturing.domain-policy'],
    consumeProduction: ['operate', ['operate', 'sale-record']],
    // Markers that decide whose orders a recorder reaches; calling them does nothing.
    recordsForFloor: ['read', 'operate'],
    recordsForAnySale: ['read', 'sale-record-all'],
    recordingOptions: ['read', ['view', 'sale-record']],
    listConsumptionReports: ['read', ['view', 'sale-record']],
    recordOutput: ['operate', 'operate'],
    returnComponents: ['operate', 'operate'],
    scrapProduction: ['operate', 'operate'],
    completeProduction: ['approve', 'approve', 'manufacturing.domain-policy'],
    confirmProduction: ['approve', 'approve', 'manufacturing.domain-policy'],
    archiveWorkCenter: ['configure', 'configure', 'manufacturing.configuration-audit'],
    assignWorkOrder: ['operate', 'operate'],
    getWorkOrder: ['read', 'view'],
    listOperatorSkills: ['read', 'view'],
    // The products a sale drafts an order for without a BOM (M11), behind the settings gear.
    listMakeToOrder: ['read', 'view'],
    // A sale's orders on its page (M11): whoever opens them from there reads them there.
    listSaleProductions: ['read', ['view', 'sale-record']],
    saveMakeToOrder: ['configure', 'configure', 'manufacturing.configuration-audit'],
    listWorkOrders: ['read', 'view'],
    saveOperatorSkill: ['configure', 'configure', 'manufacturing.configuration-audit'],
    saveOperatorSkills: ['configure', 'configure', 'manufacturing.configuration-audit'],
    // The people a skill may be recorded for, read by whoever sets skills up.
    listOperatorCandidates: ['read', 'configure'],
    finishWorkOrder: ['operate', 'work'],
    getBom: ['read', 'view'],
    getConsumption: ['read', ['view', 'sale-record']],
    getProductionCost: ['sensitive', 'cost', 'manufacturing.sensitive-data'],
    consumptionVariance: ['read', 'view'],
    checkQuality: ['approve', 'approve', 'manufacturing.domain-policy'],
    listQualityChecks: ['read', 'view'],
    listQualityTemplates: ['read', 'view'],
    getQualityTemplate: ['read', 'view'],
    saveQualityTemplate: ['configure', 'configure', 'manufacturing.configuration-audit'],
    traceLot: ['read', 'view'],
    saveCostSetting: ['configure', 'configure', 'manufacturing.configuration-audit'],
    getProduction: ['read', ['view', 'sale-record']],
    getWorkCenter: ['read', 'view'],
    listBoms: ['read', 'view'],
    // Sales reads the list of orders too (Q20), to find the ones it records for.
    listProductions: ['read', ['view', 'sale-record']],
    listWorkCenters: ['read', 'view'],
    productionQueue: ['read', ['view', 'sale-record']],
    newBomVersion: ['configure', 'configure', 'manufacturing.configuration-audit'],
    pauseWorkOrder: ['operate', 'work'],
    rejectBom: ['approve', 'approve', 'manufacturing.configuration-audit'],
    restoreWorkCenter: ['configure', 'configure', 'manufacturing.configuration-audit'],
    saveBom: ['configure', 'configure', 'manufacturing.configuration-audit'],
    saveProduction: ['operate', 'operate'],
    saveWorkCenter: ['configure', 'configure', 'manufacturing.configuration-audit'],
    startProduction: ['operate', 'operate'],
    startWorkOrder: ['operate', 'work'],
    takeWorkOrder: ['operate', 'work'],
    submitBom: ['configure', 'configure', 'manufacturing.configuration-audit'],
  },
  exemptions: {},
} satisfies CatalogueSource
