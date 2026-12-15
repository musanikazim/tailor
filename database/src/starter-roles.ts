import { STARTER_ROLES } from '@tailor/rules';
import type { Prisma } from './generated/client.js';

/**
 * Copies the starter roles into a new shop. Used when the Platform Admin
 * creates a shop and by the sample data. Returns the new role IDs by starter key.
 *
 * Must run inside a transaction where app.shop_id is already set to shopId.
 */
export async function insertStarterRoles(
  tx: Prisma.TransactionClient,
  shopId: string,
): Promise<Map<string, string>> {
  const roleIds = new Map<string, string>();
  for (const starter of STARTER_ROLES) {
    const role = await tx.role.create({
      data: {
        shopId,
        name: starter.nameEn,
        starterKey: starter.key,
        permissions: {
          create: starter.permissions.map((permissionKey) => ({ permissionKey })),
        },
      },
    });
    roleIds.set(starter.key, role.id);
  }
  return roleIds;
}
