/**
 * Database access shared by the API, the worker and the seed script.
 *
 * Each app creates its own clients with createPrismaClient. The API keeps two:
 * one for the restricted application role (shop data, row security applies)
 * and one for the Platform Admin role (shops only).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client.js';

export * from './generated/client.js';
export { insertStarterRoles } from './starter-roles.js';
export { insertStarterStages, STARTER_STAGES } from './starter-stages.js';
export {
  insertStarterForms,
  starterFields,
  starterLayouts,
  starterLinks,
} from './starter-forms.js';

export function createPrismaClient(connectionString: string, maxConnections = 10): PrismaClient {
  const adapter = new PrismaPg({ connectionString, max: maxConnections });
  return new PrismaClient({ adapter });
}
export { decryptSecret, encryptSecret, isPublicAddress, keyedHash } from './server-helpers.js';
export { DiskStorage } from './disk-storage.js';
