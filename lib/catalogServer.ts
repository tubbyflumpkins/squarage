// The server's reads: the same catalogApi, but admin's feed comes straight from the cached
// reader (which holds the secret), not through /api/catalog. Only server code imports this
// file; client components import lib/catalog.ts, whose catalogApi reads /api/catalog.
import 'server-only'
import { createCatalogApi } from '@/lib/catalog'
import { getAdminCatalog } from '@/lib/storeFeedServer'

export const catalogApi = createCatalogApi(getAdminCatalog)
