// The job roles each public KetSuite product starts with.
//
// A role template is what makes a role assignable: assignment accepts only
// managed roles, and a managed role is a template applied to the tenant. An
// install that declared none had nothing to give anybody, so every product ships
// its jobs, and `ketsuite serve` applies them before it listens
// (`user.syncRoleTemplates`).
//
// These are the private Két Việt product templates with every bundle owned by a
// private module taken out, under the same keys and the same meaning, so a role
// called `commerce.pos-cashier` is one job wherever it is read. A private role
// that had nothing public left (delivery and e-invoice integration, sale-channel
// migration, platform operation) is not here.
//
// Bump a template's `version` whenever its bundles change; roles built from the
// previous version are brought up to date by the next sync.

import type { RoleTemplateDef } from '@ketvietlab/ketjs'

const role = (
  en: string,
  vi: string,
  summaryEn: string,
  summaryVi: string,
  bundles: string[],
  version = 1,
): RoleTemplateDef => ({
  // Commerce lookup grants and the quotation line-edit command changed this template.
  version: bundles.some((bundle) =>
    ['sale.quote-operate', 'purchase.operate', 'stock.operate'].includes(bundle),
  )
    ? Math.max(2, version + 1)
    : version,
  labels: { en, vi },
  summary: { en: summaryEn, vi: summaryVi },
  bundles,
})

// What reading the product catalogue takes where its screens are composed
// (commerce and office; hospitality has `product` without them): the list, which
// `stock_backend.searchProductTemplates` serves once stock is installed, the
// images, and the record's activity, which `product_mail_backend.view` reads.
// Following and posting to it are `product_mail_backend.operate` and stay out.
// Purchase cost is `product.cost`,
// held only by the roles that price, buy or audit.
const productBackendBundles = [
  'product_backend.view',
  'product_mail_backend.view',
  'product_media.view',
  'stock_backend.view',
]

const salesRepresentativeBundles = [
  'company.view',
  'partner.view',
  'pricing.view',
  'product.view',
  ...productBackendBundles,
  'sale.quote-operate',
  'sale.deposit',
  'sale.view',
  'sale_backend.view',
  'stock.view',
  'uom.view',
]

const posCashierBundles = ['pos.order-operate', 'pos.shift-operate', 'pos.tender', 'pos.view']

const posManagerBundles = [
  ...posCashierBundles,
  'pos.cash-control',
  'pos.configure',
  'pos.reconcile',
  'pos.refund',
  'pos.shift-approve',
  'pos.sensitive',
  'pos.void',
]

const companyAdministratorBundles = [
  'company.configure',
  'company.view',
  'partner.configure',
  'partner.view',
  'product.accounting',
  'product.configure',
  'product.cost',
  'product.stock-setup',
  'product.view',
  'uom.configure',
  'uom.view',
]

// Auditors read the catalogue, its images and its costs, but not the activity:
// following a record is a write, and an auditor changes nothing.
const coreAuditorBundles = [
  'company.view',
  'partner.view',
  'product.cost',
  'product.view',
  'product_backend.view',
  'product_media.view',
  'stock_backend.view',
  'user.sensitive',
  'website.view',
]

/**
 * Everyday project work. `flow.author` is apart from `flow.operate`: writing an
 * issue or a wiki page is a different act from moving work across the board. The
 * `storage` bundles are how the issue screen lists and uploads attachments.
 */
const projectContributorBundles = [
  'flow.author',
  'flow.operate',
  'flow.view',
  'storage.operate',
  'storage.view',
]

const securityAdministratorBundles = ['oauth.security', 'user.security', 'user.sensitive']

export const commerceRoleTemplates = {
  'commerce.company-administrator': role(
    'Company Administrator',
    'Quản trị công ty',
    'Maintain company and shared master data without identity, posting, or business approval authority.',
    'Quản lý công ty và dữ liệu danh mục dùng chung; không quản trị định danh, ghi sổ hoặc duyệt nghiệp vụ.',
    [
      'sale.customer-warning',
      'loyalty_sale.view',
      'loyalty_sale.configure',
      'sale_template.view',
      'sale_template.configure',
      'sale.tags',
      'sale.teams',
      'sale.configure',
      'sale.invoice-policies',
      ...companyAdministratorBundles,
      ...productBackendBundles,
      'purchase.supplier-view',
      'purchase.supplier-operate',
      'account.payment-term-create',
    ],
    // 3: reading the product record's activity moved to product_mail_backend.view.
    // 4: product field groups: stock setup and accounting left product.configure.
    // 9: keep the sales tags (D15).
    // 10: keep the sales teams (D16).
    // 11: keep the sales settings (D20).
    // 12: set products' invoicing policies (D21).
    // 13: create a payment term from a quotation's picker.
    13,
  ),
  'commerce.tenant-auditor': role(
    'Tenant Auditor',
    'Kiểm toán tenant',
    'Inspect authorization and commerce evidence without mutation.',
    'Kiểm tra bằng chứng phân quyền và thương mại mà không thay đổi dữ liệu.',
    [
      'expense.view',
      'loyalty_sale.view',
      'sale_template.view',
      'pricing.view',
      'pricing_backend.view',
      ...coreAuditorBundles,
      'account.sensitive',
      'pos.sensitive',
      'pos.view',
      'purchase.report',
      'purchase.sensitive',
      'purchase.view',
      'sale.cost',
      'sale.report',
      'sale.view',
      'stock.report',
      'stock.sensitive',
      'stock.valuation',
      'stock.view',
      'purchase.supplier-view',
      'uom.view',
    ],
    // 3: read protected selling-unit cost snapshots.
    // 4: read pricing rules without configuration authority.
    // 9: read stock value and unit costs (K25).
    // 10: read units of measure, which every accounting document screen loads.
    // 11: branch expenses (#1966).
    11,
  ),
  'commerce.sales-representative': role(
    'Sales Representative',
    'Nhân viên kinh doanh',
    'Create and maintain quotations without confirmation, cancellation, invoicing, or administration.',
    'Tạo và cập nhật báo giá, không có quyền xác nhận, hủy, lập hóa đơn hoặc quản trị.',
    [
      'expense.view',
      'expense.operate',
      'sale.customer',
      'sale.customer-warning',
      'loyalty_sale.view',
      'loyalty_sale.operate',
      'sale_template.view',
      'sale_template.operate',
      ...salesRepresentativeBundles,
      'sale.payment-record',
      'sale.payment-cancel',
      'pricing_backend.view',
      'product.cost',
      'sale.cost',
      'purchase.supplier-view',
      'account.payment-term-pick',
    ],
    // 3: reading the product record's activity moved to product_mail_backend.view.
    // 4: every product reader but the warehouse operator sees cost and margin (P16).
    // 5: read protected selling-unit cost snapshots.
    // 6: read the native pricelist screen.
    // Delivery planning is part of quotation operations (P51).
    // 13: keep customers' contact, salesperson and pricelist (D11).
    // 14: branch expenses (#1966).
    // 15: choose a quotation's payment term, without creating one.
    // 16: record and cancel order payments within their assigned scope.
    16,
  ),
  'commerce.sales-manager': role(
    'Sales Manager',
    'Quản lý kinh doanh',
    'Supervise quotation lifecycle and sales reporting without identity or accounting administration.',
    'Quản lý vòng đời báo giá và báo cáo bán hàng, không quản trị định danh hoặc kế toán.',
    [
      'expense.view',
      'expense.operate',
      'expense.approve',
      'sale.customer',
      'sale.credit',
      'sale.tags',
      'sale.teams',
      'sale.configure',
      'sale.invoice-policies',
      'sale.customer-warning',
      'loyalty_sale.view',
      'loyalty_sale.operate',
      'loyalty_sale.configure',
      'sale_template.view',
      'sale_template.operate',
      'sale_template.configure',
      ...salesRepresentativeBundles,
      'sale.payment-record',
      'sale.payment-cancel',
      'sale.payment-refund-approve',
      'account.category-accounting',
      'pricing.configure',
      'pricing_backend.view',
      'product.accounting',
      'product.configure',
      'product.cost',
      'product.stock-setup',
      'sale.cancel',
      'sale.confirm',
      'sale.fulfillment-sync',
      'sale.cost',
      'sale.report',
      'purchase.supplier-view',
      'purchase.supplier-operate',
      'account.payment-term-create',
    ],
    // 3: reading the product record's activity moved to product_mail_backend.view.
    // 4: product field groups: stock setup and accounting left product.configure.
    // 5: read protected selling-unit cost snapshots.
    // 6: configure packaging-specific pricing rules (P37).
    // Category account fields have a narrow configuration grant (P39).
    // Delivery planning is part of quotation operations (P51).
    // 14: keep customers, their payment terms and credit limits (D11).
    // 15: keep the sales tags (D15).
    // 16: keep the sales teams (D16).
    // 17: keep the sales settings (D20).
    // 18: set products' invoicing policies (D21).
    // 19: branch expenses (#1966).
    // 20: create a payment term from a quotation's picker.
    // 21: work with order payments and approve staff refund requests.
    21,
  ),
  'commerce.purchasing-operator': role(
    'Purchasing Operator',
    'Nhân viên mua hàng',
    'Prepare requests for quotation and purchase orders.',
    'Chuẩn bị yêu cầu báo giá và đơn mua hàng.',
    [
      'company.view',
      'partner.view',
      'product.cost',
      'product.view',
      ...productBackendBundles,
      'purchase.operate',
      'purchase.view',
      'purchase_backend.view',
      'stock.view',
      'uom.view',
      'purchase.supplier-view',
    ],
    // 3: reading the product record's activity moved to product_mail_backend.view.
    5,
  ),
  'commerce.purchasing-manager': role(
    'Purchasing Manager',
    'Quản lý mua hàng',
    'Approve purchasing and maintain purchasing policy.',
    'Duyệt mua hàng và quản lý chính sách mua hàng.',
    [
      'company.view',
      'partner.view',
      'product.cost',
      'product.view',
      ...productBackendBundles,
      'purchase.approve',
      'purchase.configure',
      'purchase.operate',
      'purchase_backend.view',
      'stock.view',
      'uom.view',
      'purchase.report',
      'purchase.view',
      'purchase.supplier-view',
    ],
    // 3: reading the product record's activity moved to product_mail_backend.view.
    5,
  ),
  'commerce.warehouse-operator': role(
    'Warehouse Operator',
    'Nhân viên kho',
    'Perform ordinary stock movements inside the assigned scope.',
    'Thực hiện nghiệp vụ kho thông thường trong phạm vi được giao.',
    [
      'expense.view',
      'expense.operate',
      'company.view',
      'product.view',
      ...productBackendBundles,
      'stock.operate',
      'stock.sensitive',
      'stock.transfer',
      'stock.view',
      'uom.view',
      'purchase.supplier-view',
    ],
    // 3: the product record's images and activity (productBackendBundles).
    // 4: reading the product record's activity moved to product_mail_backend.view.
    // 7: print receipt, delivery and transfer notes, which the storekeeper signs (K65).
    // 8: confirm, complete and cancel transfers (K21, owner 26/10/2026).
    // 9: branch expenses (#1966).
    9,
  ),
  'commerce.warehouse-manager': role(
    'Warehouse Manager',
    'Quản lý kho',
    'Approve stock operations and maintain stock configuration.',
    'Duyệt nghiệp vụ kho và quản lý cấu hình kho.',
    [
      'expense.view',
      'expense.operate',
      'expense.approve',
      'company.view',
      'product.view',
      'product.cost',
      'product.stock-setup',
      'stock.approve',
      'stock.configure',
      'stock.cost',
      'stock.operate',
      'stock.transfer',
      ...productBackendBundles,
      'uom.view',
      'stock.report',
      'stock.sensitive',
      'stock.valuation',
      'stock.view',
      'purchase.supplier-view',
      'purchase.supplier-operate',
    ],
    // 3: the product record's images and activity (productBackendBundles).
    // 4: reading the product record's activity moved to product_mail_backend.view.
    // 5: product field groups: stock setup and accounting left product.configure.
    // 6: every product reader but the warehouse operator sees cost and margin (P16).
    // 9: read stock value and set receipt unit costs (K24, K25).
    // 10: print receipt, delivery and transfer notes, with values once done (K65).
    // 11: confirming, completing and cancelling transfers moved to stock.transfer (K21).
    // 12: draft landed costs (K64).
    // 13: branch expenses (#1966).
    13,
  ),
  'commerce.pos-cashier': role(
    'POS Cashier',
    'Thu ngân POS',
    'Operate assigned POS orders, shifts, and tender without refund, void, cash-control, or configuration.',
    'Vận hành đơn, ca và nhận thanh toán được giao; không hoàn tiền, hủy thanh toán, kiểm soát tiền hoặc cấu hình.',
    posCashierBundles,
  ),
  'commerce.pos-manager': role(
    'POS Manager',
    'Quản lý POS',
    'Manage POS exceptions and reconciliation inside an assigned branch.',
    'Quản lý ngoại lệ và đối soát POS trong chi nhánh được giao.',
    posManagerBundles,
  ),
  'commerce.accountant': role(
    'Accountant',
    'Kế toán viên',
    'Prepare and post accounting documents and issue invoices under domain policy.',
    'Chuẩn bị, ghi sổ chứng từ và lập hóa đơn theo chính sách nghiệp vụ.',
    [
      'expense.view',
      'expense.operate',
      'expense.post',
      'expense.configure',
      'loyalty_sale.view',
      'pricing.view',
      'pricing_backend.view',
      'account.approve',
      'account.operate',
      'account.product-accounting',
      'account.category-accounting',
      'account.sensitive',
      'product.accounting',
      'product.cost',
      'product.view',
      ...productBackendBundles,
      'company.view',
      'partner.view',
      'sale.credit',
      'sale.invoice',
      'sale.deposit',
      'sale.payment-methods',
      'sale.payment-record',
      'sale.payment-cancel',
      'sale.payment-refund-approve',
      'sale.payment-reconcile',
      'sale.invoice-policies',
      'sale.view',
      'stock.accounting',
      'stock.cost',
      'stock.valuation',
      'stock.view',
      'purchase.supplier-view',
      'uom.view',
    ],
    // 3: product account overrides have their own accounting capability.
    // 4: read pricing rules without configuration authority.
    // Category account fields have a narrow configuration grant (P39).
    // 8: stock value and the stock-journal accounts (K23, K25).
    // 9: open the sales orders and customers they invoice (D8).
    // 10: keep customers' payment terms and credit limits (D11).
    // 11: set products' invoicing policies (D21).
    // 12: draft and post landed costs (K64).
    // 13: read units of measure, which every accounting document screen loads.
    // 14: branch expenses (#1966).
    // 15: reconcile order payments and approve refunds.
    15,
  ),
  'commerce.tenant-security-administrator': role(
    'Tenant Security Administrator',
    'Quản trị bảo mật tenant',
    'Manage KetSuite identities, roles, grants, and login links without business authority.',
    'Quản lý định danh, vai trò, quyền và liên kết đăng nhập KetSuite; không có quyền nghiệp vụ.',
    securityAdministratorBundles,
  ),
} satisfies Record<string, RoleTemplateDef>

export const hospitalityRoleTemplates = {
  'hospitality.company-administrator': role(
    'Company Administrator',
    'Quản trị công ty',
    'Maintain company and shared master data without identity, billing post, or stay approval authority.',
    'Quản lý công ty và dữ liệu danh mục dùng chung; không quản trị định danh, ghi sổ hoặc duyệt lưu trú.',
    companyAdministratorBundles,
    // 3: product field groups: stock setup and accounting left product.configure.
    3,
  ),
  'hospitality.front-desk-operator': role(
    'Front Desk Operator',
    'Nhân viên lễ tân',
    'Operate reservations and stays without billing post or configuration.',
    'Vận hành đặt phòng và lưu trú, không ghi sổ thanh toán hoặc cấu hình.',
    ['hospitality_core.operate', 'hospitality_core.view', 'partner.view', 'product.view'],
    2,
  ),
  'hospitality.reservation-agent': role(
    'Reservation Agent',
    'Nhân viên đặt phòng',
    'Quote, enter, and amend reservations without cancellation approval or stay operations.',
    'Báo giá, nhập và sửa đặt phòng; không duyệt hủy hoặc vận hành lưu trú.',
    ['hospitality_core.reservation-input', 'partner.view'],
  ),
  'hospitality.reservation-manager': role(
    'Reservation Manager',
    'Quản lý đặt phòng',
    'Approve reservation and stay lifecycle changes and maintain hospitality policy.',
    'Duyệt thay đổi vòng đời đặt phòng, lưu trú và quản lý chính sách lưu trú.',
    [
      'hospitality_core.approve',
      'hospitality_core.configure',
      'hospitality_core.operate',
      'hospitality_core.sensitive',
      'hospitality_core.view',
      'partner.view',
      'product.view',
    ],
    3,
  ),
  'hospitality.billing-operator': role(
    'Hospitality Billing Operator',
    'Nhân viên thanh toán lưu trú',
    'Prepare hospitality billing records without accounting post.',
    'Chuẩn bị chứng từ thanh toán lưu trú, không ghi sổ kế toán.',
    ['hospitality_billing.operate', 'hospitality_billing.view', 'hospitality_core.view'],
  ),
  'hospitality.billing-accountant': role(
    'Hospitality Billing Accountant',
    'Kế toán lưu trú',
    'Approve hospitality billing and post accounting records under domain policy.',
    'Duyệt thanh toán lưu trú và ghi sổ theo chính sách nghiệp vụ.',
    [
      'account.approve',
      'account.operate',
      'account.sensitive',
      'hospitality_billing.approve',
      'hospitality_billing.configure',
      'hospitality_billing.operate',
      'hospitality_billing.view',
    ],
  ),
  'hospitality.housekeeping-attendant': role(
    'Housekeeping Attendant',
    'Nhân viên buồng phòng',
    'Read, start, and complete cleaning work without guest, folio, or room-status authority.',
    'Xem, bắt đầu và hoàn tất công việc buồng phòng; không xem hồ sơ khách, folio hoặc đổi trạng thái phòng.',
    ['hospitality_core.housekeeping-attend', 'hospitality_core.property-reference'],
  ),
  'hospitality.housekeeping-supervisor': role(
    'Housekeeping Supervisor',
    'Giám sát buồng phòng',
    'Assign and supervise cleaning work and room status without folio or guest-document access.',
    'Phân công, giám sát buồng phòng và trạng thái phòng; không xem folio hoặc giấy tờ khách.',
    [
      'hospitality_core.housekeeping-attend',
      'hospitality_core.housekeeping-supervise',
      'hospitality_core.property-reference',
    ],
  ),
  'hospitality.night-auditor': role(
    'Night Auditor',
    'Nhân viên kiểm toán đêm',
    'Inspect operational stays and folios and run night audit without charge, payment, or invoice authority.',
    'Kiểm tra lưu trú, folio và chạy kiểm toán đêm; không ghi charge, thu tiền hoặc lập hóa đơn.',
    ['hospitality_core.night-audit'],
  ),
  'hospitality.revenue-operator': role(
    'Revenue Operator',
    'Nhân viên doanh thu',
    'Maintain rates and inventory without charge authority.',
    'Quản lý giá và tồn phòng; không ghi charge.',
    ['hospitality_core.revenue-operate'],
  ),
  'hospitality.compliance-operator': role(
    'Hospitality Compliance Operator',
    'Nhân viên tuân thủ lưu trú',
    'Progress stay-notice submissions without reservation, guest-document, folio, or charge authority.',
    'Xử lý thông báo lưu trú; không sửa đặt phòng, xem giấy tờ khách, folio hoặc ghi charge.',
    ['hospitality_core.compliance-operate', 'hospitality_core.property-reference'],
  ),
  'hospitality.manager': role(
    'Hospitality Manager',
    'Quản lý lưu trú',
    'Manage reservation, stay, and billing workflows without identity administration.',
    'Quản lý đặt phòng, lưu trú và thanh toán; không quản trị định danh.',
    [
      'hospitality_billing.approve',
      'hospitality_billing.configure',
      'hospitality_billing.operate',
      'hospitality_billing.view',
      'hospitality_core.approve',
      'hospitality_core.configure',
      'hospitality_core.operate',
      'hospitality_core.sensitive',
      'hospitality_core.view',
    ],
    3,
  ),
  'hospitality.auditor': role(
    'Hospitality Auditor',
    'Kiểm toán lưu trú',
    'Inspect hospitality and accounting evidence without mutation.',
    'Kiểm tra bằng chứng lưu trú và kế toán mà không thay đổi dữ liệu.',
    [
      'account.sensitive',
      'hospitality_billing.view',
      'hospitality_core.sensitive',
      'hospitality_core.view',
      'user.sensitive',
    ],
  ),
  'hospitality.tenant-security-administrator': role(
    'Tenant Security Administrator',
    'Quản trị bảo mật tenant',
    'Manage KetSuite identities, roles, grants, and login links without hospitality authority.',
    'Quản lý định danh, vai trò, quyền và liên kết đăng nhập KetSuite; không có quyền lưu trú.',
    securityAdministratorBundles,
  ),
} satisfies Record<string, RoleTemplateDef>

export const officeRoleTemplates = {
  'office.company-administrator': role(
    'Company Administrator',
    'Quản trị công ty',
    'Maintain company and shared master data without identity or accounting authority.',
    'Quản lý công ty và dữ liệu danh mục dùng chung; không có quyền định danh hoặc kế toán.',
    [...companyAdministratorBundles, ...productBackendBundles],
    // 3: reading the product record's activity moved to product_mail_backend.view.
    // 4: product field groups: stock setup and accounting left product.configure.
    4,
  ),
  'office.tenant-auditor': role(
    'Tenant Auditor',
    'Kiểm toán tenant',
    'Inspect back-office business and authorization evidence without mutation.',
    'Kiểm tra bằng chứng nghiệp vụ back-office và phân quyền mà không thay đổi dữ liệu.',
    [
      ...coreAuditorBundles,
      'account.sensitive',
      'crm.report',
      'crm.view',
      // Reading project work is all this role gets: no bundle here reaches a Flow key that writes.
      'flow.view',
      'purchase.report',
      'purchase.sensitive',
      'purchase.view',
      'sale.report',
      'sale.view',
      'stock.report',
      'stock.sensitive',
      'stock.view',
    ],
    2,
  ),
  'office.project-contributor': role(
    'Project Contributor',
    'Thành viên dự án',
    'Work issues and write project documents without changing how a project is configured.',
    'Làm việc trên công việc và soạn tài liệu dự án, không đổi cấu hình dự án.',
    projectContributorBundles,
  ),
  'office.project-administrator': role(
    'Project Administrator',
    'Quản trị dự án',
    'Define columns, issue types, fields and tags on top of everyday project work.',
    'Định nghĩa cột, loại công việc, trường và nhãn, ngoài công việc hằng ngày.',
    // `flow.configure` decides which column means "done", and with it every progress figure.
    [...projectContributorBundles, 'flow.configure'],
  ),
  'office.identity-administrator': role(
    'Identity Administrator',
    'Quản trị định danh',
    'Link external login identities and administer KetSuite roles and grants without business authority.',
    'Liên kết định danh đăng nhập ngoài và quản trị role/grant KetSuite, không có quyền nghiệp vụ.',
    ['oauth.security', 'oauth.sensitive', 'user.security', 'user.sensitive'],
  ),
} satisfies Record<string, RoleTemplateDef>

/** Role templates by public product deployment. */
export const faifosuiteRoleTemplates = {
  commerce: commerceRoleTemplates,
  hospitality: hospitalityRoleTemplates,
  office: officeRoleTemplates,
} satisfies Record<string, Record<string, RoleTemplateDef>>

/**
 * @deprecated Renamed to `faifosuiteRoleTemplates` in the FaifoSuite rename (docs/rename/faifosuite-plan.md, G1a).
 * The old name stays for consumers of the published package until the aliases go in G8.
 */
export const ketsuiteRoleTemplates = faifosuiteRoleTemplates
