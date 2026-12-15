/**
 * Types generated from openapi.yaml. Run `pnpm contract:types` after changing
 * the contract. Never edit schema.d.ts by hand.
 */
import type { components, operations, paths } from './schema.js';

export type { components, operations, paths };

type Schemas = components['schemas'];

export type Me = Schemas['Me'];
export type User = Schemas['User'];
export type UserCreate = Schemas['UserCreate'];
export type UserUpdate = Schemas['UserUpdate'];
export type UserWithPassword = Schemas['UserWithPassword'];
export type Role = Schemas['Role'];
export type RoleCreate = Schemas['RoleCreate'];
export type RoleUpdate = Schemas['RoleUpdate'];
export type Permission = Schemas['Permission'];
export type ShopSettings = Schemas['ShopSettings'];
export type ShopSettingsUpdate = Schemas['ShopSettingsUpdate'];
export type LockoutSettings = Schemas['LockoutSettings'];
export type Branch = Schemas['Branch'];
export type BranchCreate = Schemas['BranchCreate'];
export type BranchUpdate = Schemas['BranchUpdate'];
export type BranchSummary = Schemas['BranchSummary'];
export type FileInfo = Schemas['FileInfo'];
export type AuditEntry = Schemas['AuditEntry'];
export type Notification = Schemas['Notification'];
export type PlatformShop = Schemas['PlatformShop'];
export type PlatformShopCreate = Schemas['PlatformShopCreate'];
export type SignInRequest = Schemas['SignInRequest'];
export type SignInStep = Schemas['SignInStep'];
export type Problem = Schemas['Problem'];
export type Language = Schemas['Language'];

/** A page of results, as returned by every list endpoint. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
