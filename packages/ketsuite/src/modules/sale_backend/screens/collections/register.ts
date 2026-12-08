import type { SaleGroup } from '../../group.ts'
import { collectionsIslands } from './islands.ts'
import { COLLECTION_PATH } from './paths.ts'
import { collectionRoutes } from './routes.ts'
import { collectionBackendMessages } from './words.ts'

export const collectionsGroup: SaleGroup = {
  islands: collectionsIslands,
  menus: {
    'sale.collections': {
      parent: 'sale',
      label: 'collection.title',
      path: COLLECTION_PATH,
      needs: 'sale.getCollectionWorkspace',
      sequence: 1028,
    },
  },
  routes: collectionRoutes,
  messages: collectionBackendMessages,
}
