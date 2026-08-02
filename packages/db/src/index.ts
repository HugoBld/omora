export { createDbClient, type DbClient } from './client.js';
export { migrate } from './migrate.js';
export { withTenant } from './tenant.js';
export {
  upsertProperty,
  updateEnrichment,
  getExistingHashes,
  getPropertyById,
  type UpsertResult,
  type PropertyRowSummary,
} from './properties.repo.js';
