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
export type Customer = Schemas['Customer'];
export type CustomerCreate = Schemas['CustomerCreate'];
export type CustomerUpdate = Schemas['CustomerUpdate'];
export type CustomerField = Schemas['CustomerField'];
export type Field = Schemas['Field'];
export type FieldCreate = Schemas['FieldCreate'];
export type FieldUpdate = Schemas['FieldUpdate'];
export type FieldOption = Schemas['FieldOption'];
export type Form = Schemas['Form'];
export type FormCreate = Schemas['FormCreate'];
export type FormUpdate = Schemas['FormUpdate'];
export type FormLayout = Schemas['FormLayout'];
export type FormVersion = Schemas['FormVersion'];
export type Problem = Schemas['Problem'];
export type Language = Schemas['Language'];

/** A page of results, as returned by every list endpoint. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
export type NumberSeries = Schemas['NumberSeries'];
export type NumberSeriesSave = Schemas['NumberSeriesSave'];
export type OrderStatus = Schemas['OrderStatus'];
export type PieceStatus = Schemas['PieceStatus'];
export type PaymentMethod = Schemas['PaymentMethod'];
export type FormValues = Schemas['FormValues'];
export type OrderLineInput = Schemas['OrderLineInput'];
export type OrderDraft = Schemas['OrderDraft'];
export type OrderUpdate = Schemas['OrderUpdate'];
export type OrderView = Schemas['OrderView'];
export type OrderWorkView = Schemas['OrderWorkView'];
export type OrderLine = Schemas['OrderLine'];
export type OrderWorkLine = Schemas['OrderWorkLine'];
export type OrderTotals = Schemas['OrderTotals'];
export type OrderSummary = Schemas['OrderSummary'];
export type Piece = Schemas['Piece'];
export type Payment = Schemas['Payment'];
export type PaymentCreate = Schemas['PaymentCreate'];
export type RefundCreate = Schemas['RefundCreate'];
export type ReceiptKind = Schemas['ReceiptKind'];
export type CustomerReceipt = Schemas['CustomerReceipt'];
export type TailorReceipt = Schemas['TailorReceipt'];
export type MoveAction = Schemas['MoveAction'];
export type StageRef = Schemas['StageRef'];
export type Stage = Schemas['Stage'];
export type StageList = Schemas['StageList'];
export type StageSave = Schemas['StageSave'];
export type NamedRef = Schemas['NamedRef'];
export type Alteration = Schemas['Alteration'];
export type PieceState = Schemas['PieceState'];
export type WorkItem = Schemas['WorkItem'];
export type PieceMove = Schemas['PieceMove'];
export type PieceAssign = Schemas['PieceAssign'];
export type AlterationCreate = Schemas['AlterationCreate'];
export type PieceCancel = Schemas['PieceCancel'];
export type OrderCancel = Schemas['OrderCancel'];
export type Handover = Schemas['Handover'];
export type DeliveryCreate = Schemas['DeliveryCreate'];
export type OrderRevise = Schemas['OrderRevise'];
export type OrderRevision = Schemas['OrderRevision'];
export type PieceEvent = Schemas['PieceEvent'];
export type MessageChannel = Schemas['MessageChannel'];
export type MessageStatus = Schemas['MessageStatus'];
export type Message = Schemas['Message'];
export type MessageSettings = Schemas['MessageSettings'];
export type MessageSettingsSave = Schemas['MessageSettingsSave'];
export type ReportName = Schemas['ReportName'];
export type Report = Schemas['Report'];
export type Dashboard = Schemas['Dashboard'];
export type ApiScope = Schemas['ApiScope'];
export type ApiClient = Schemas['ApiClient'];
export type ApiClientSecret = Schemas['ApiClientSecret'];
export type WebhookEvent = Schemas['WebhookEvent'];
export type WebhookSubscription = Schemas['WebhookSubscription'];
export type WebhookDelivery = Schemas['WebhookDelivery'];
export type CopySource = Schemas['CopySource'];
export type OrderCopy = Schemas['OrderCopy'];
export type HistoryOrder = Schemas['HistoryOrder'];
