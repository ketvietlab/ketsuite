// Isolated Commerce forecast fixture for #1866; loopback-only authentication, never a product route.
import { createServer } from 'node:http'
import { createTestDeployment } from '@ketvietlab/ketjs/testing'
import { createCommerceDeployment } from '../../../.build/packages/ketsuite/src/deployment.js'

export async function forecastFixture(port = 4318) {
  const app = await createTestDeployment(createCommerceDeployment(), { worker: false })
  try {
    const fixture = async (name, input) => {
      const result = await app.fixture.call(name, input, { scope: { company: 'test', branches: null } })
      if (result.value?.ok === false)
        throw new Error(`${name} refused the fixture: ${JSON.stringify(result.value)}`)
      return result.value
    }
    await fixture('partner.savePartner', { id: 'company', name: 'Forecast test company', kind: 'company' })
    await fixture('company.saveCompany', { id: 'test', partnerId: 'company', currency: 'VND' })
    await fixture('user.saveRole', { id: 'forecast-reader', name: 'Forecast reader' })
    for (const fnKey of ['stock.getForecastCollection', 'stock.getForecastDetail'])
      await fixture('user.grantFunction', { id: `reader:${fnKey}`, roleId: 'forecast-reader', fnKey })
    const clients = new Map()
    for (const id of ['owner', 'reader']) {
      await fixture('user.createUser', {
        id,
        login: id,
        password: 'isolated-test-only',
        name: id,
        defaultCompanyId: 'test',
        superuser: id === 'owner',
      })
      await fixture('user.grantCompany', { id: `${id}-company`, userId: id, companyId: 'test' })
      if (id === 'reader')
        await fixture('user.assignRole', { id: 'reader-role', userId: id, roleId: 'forecast-reader' })
      const client = app.client.anonymous()
      await client.login({ login: id, password: 'isolated-test-only' })
      clients.set(id, client)
    }
    await fixture('uom.saveUnit', { id: 'each', name: 'Each', relativeFactor: '1' })
    await fixture('product.saveRecord', {
      id: 'goods',
      name: 'Forecast goods',
      defaultCode: 'FORECAST',
      type: 'goods',
      uomId: 'each',
      purchaseOk: true,
      isStorable: true,
    })
    const productId = 'goods:default'
    await fixture('stock.saveWarehouse', { id: 'wh', name: 'Warehouse', code: 'WH' })
    await fixture('partner.savePartner', { id: 'vendor', name: 'Forecast vendor', kind: 'company' })
    await fixture('purchase.saveSupplierInfo', {
      id: 'supplier',
      partnerId: 'vendor',
      productTemplateId: 'goods',
      productUomId: 'each',
      minQty: '1',
      price: '1000',
      delay: 2,
    })
    await fixture('stock.saveOrderpoint', {
      id: 'forecast-rule',
      productId,
      warehouseId: 'wh',
      locationId: 'wh:stock',
      minQuantity: '100',
      maxQuantity: '200',
      source: 'supplier',
      trigger: 'manual',
    })
    const server = createServer(async (req, res) => {
      try {
        if (req.url.startsWith('/_fixture/role/')) {
          const client = clients.get(req.url.split('/').at(-1))
          if (!client) {
            res.writeHead(404)
            res.end()
            return
          }
          res.writeHead(303, {
            'Set-Cookie': Object.entries(client.jar.toJSON()).map(
              ([key, value]) => `${key}=${value}; Path=/; HttpOnly; SameSite=Lax`,
            ),
            Location: '/admin/stock/forecast/wh/goods%3Adefault?lang=vi',
          })
          res.end()
          return
        }
        const headers = new Headers()
        for (const [key, value] of Object.entries(req.headers))
          if (value && !['host', 'connection', 'content-length', 'accept-encoding'].includes(key))
            headers.set(key, Array.isArray(value) ? value.join(',') : value)
        if (headers.has('origin')) headers.set('origin', app.baseUrl)
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const upstream = await fetch(app.baseUrl + req.url, {
          method: req.method,
          headers,
          body: chunks.length ? Buffer.concat(chunks) : undefined,
          redirect: 'manual',
        })
        const outgoing = {}
        for (const [key, value] of upstream.headers)
          if (!['content-length', 'content-encoding', 'transfer-encoding', 'set-cookie'].includes(key))
            outgoing[key] =
              key === 'location' ? value.replace(app.baseUrl, `http://127.0.0.1:${port}`) : value
        if (upstream.headers.getSetCookie().length) outgoing['set-cookie'] = upstream.headers.getSetCookie()
        res.writeHead(upstream.status, outgoing)
        res.end(Buffer.from(await upstream.arrayBuffer()))
      } catch {
        res.writeHead(500)
        res.end('Fixture request failed')
      }
    })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', resolve)
    })
    return {
      app,
      clients,
      productId,
      url: `http://127.0.0.1:${port}`,
      close: async () => {
        await new Promise((resolve) => server.close(resolve))
        await app.close()
      },
    }
  } catch (error) {
    await app.close()
    throw error
  }
}
