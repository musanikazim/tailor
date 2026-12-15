import type { Prisma } from './generated/client.js';

/**
 * Built-in work stages and the starter role whose queue each one fills.
 * Shops change the default person or role, switch the trial off, and add their
 * own stages on the stages screen.
 */
export const STARTER_STAGES = [
  { key: 'stitching', roleKey: 'tailor' },
  { key: 'trial', roleKey: 'counter_staff' },
  { key: 'finishing', roleKey: 'counter_staff' },
  { key: 'delivery', roleKey: 'delivery' },
] as const;

/**
 * Adds the built-in stages to a new shop. `roleIds` is the result of
 * insertStarterRoles. Must run where app.shop_id is already set to shopId.
 */
export async function insertStarterStages(
  tx: Prisma.TransactionClient,
  shopId: string,
  roleIds: Map<string, string>,
): Promise<void> {
  await tx.workflowStage.createMany({
    data: STARTER_STAGES.map((stage, index) => ({
      shopId,
      key: stage.key,
      builtIn: true,
      sortOrder: index + 1,
      defaultRoleId: roleIds.get(stage.roleKey) ?? null,
    })),
  });
}
