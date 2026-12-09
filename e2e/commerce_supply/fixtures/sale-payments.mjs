import { PASSWORD } from '../../product_backend/fixtures/users.mjs'

export async function seedOrderPayments(call, tenant) {
  for (const [id, name, roleId] of [
    ['role-payments-sales', 'Sale thanh toán', 'commerce.sales-representative'],
    ['role-payments-accounting', 'Kế toán thanh toán', 'commerce.accountant'],
  ]) {
    await call('user.createUser', { id, login: id, name, password: PASSWORD }, null)
    await call('user.grantCompany', { id: `${id}:company`, userId: id, companyId: tenant.companyId })
    await call('user.grantBranch', { id: `${id}:branch`, userId: id, branchId: tenant.branchId })
    await call('user.assignRole', { id: `${id}:role`, userId: id, roleId })
  }
  await call('sale.createOrder', {
    id: 'order-payments',
    partnerId: 'spa',
    warehouseId: 'wh',
    pricelistId: null,
  })
  await call('sale.addLine', {
    id: 'order-payments:line',
    orderId: 'order-payments',
    productId: 'm13:default',
    productUomId: 'pack',
    productUomQty: '2',
    priceUnit: '150000',
  })
  await call('sale.setOrderSalesperson', { id: 'order-payments', userId: 'role-payments-sales' })
  await call('sale.confirmOrder', { id: 'order-payments' })
}
