import { z } from "zod";

export const WineColorEnum = z.enum([
  "red",
  "white",
  "rose",
  "sparkling",
  "dessert_fortified",
  "orange",
]);
export type WineColor = z.infer<typeof WineColorEnum>;

export const MemberRoleEnum = z.enum(["owner", "editor", "viewer"]);
export type MemberRole = z.infer<typeof MemberRoleEnum>;

// Roles that can be granted through an invite. Ownership is transferred, never invited.
export const InviteRoleEnum = z.enum(["editor", "viewer"]);
export type InviteRole = z.infer<typeof InviteRoleEnum>;

export const StorageUnitTypeEnum = z.enum(["grid", "shelf_depth", "unstructured"]);
export type StorageUnitType = z.infer<typeof StorageUnitTypeEnum>;

export const BottleStatusEnum = z.enum(["ordered", "in_stock", "consumed"]);
export type BottleStatus = z.infer<typeof BottleStatusEnum>;

export const RemovalReasonEnum = z.enum(["drank", "gifted", "flawed", "other"]);
export type RemovalReason = z.infer<typeof RemovalReasonEnum>;

// Emails are matched case-insensitively, so normalize once at the edge (API + app both import this).
const emailSchema = z
  .string()
  .email()
  .transform((value) => value.trim().toLowerCase());

export const RegisterSchema = z.object({
  email: emailSchema,
  password: z.string().min(8),
  displayName: z.string().min(1).max(100),
  inviteToken: z.string().optional(),
});

export const LoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});

// Instance admins omit inventoryId (account-only invite); inventory owners must scope the invite.
export const CreateInviteSchema = z.object({
  email: emailSchema,
  inventoryId: z.string().uuid().optional(),
  role: InviteRoleEnum.optional(),
  expiresInDays: z.number().int().min(1).max(90).default(7),
});
export type CreateInviteInput = z.infer<typeof CreateInviteSchema>;

// Layout builder schemas for flexible cellars & fridges
export const GridColumnConfigSchema = z.object({
  columnLabel: z.string().min(1).max(20), // e.g., "A", "K"
  rowCount: z.number().int().min(1).max(200), // Supports ragged column lengths
});

export const ShelfConfigSchema = z.object({
  shelfLabel: z.string().min(1).max(30), // e.g., "S1" or "Top"
  positions: z.number().int().min(1).max(50).optional(), // e.g., 4 for front-to-back 1..4
  bulkCapacity: z.number().int().min(1).max(200).optional(), // For loose shelves
});

export const CreateStorageUnitSchema = z.object({
  name: z.string().min(1).max(100), // e.g., "Main Cellar", "Wine Fridge"
  shortPrefix: z.string().max(20).default(""), // "" -> "K 3", "Main" -> "Main K 3", "Fridge" -> "Fridge S1-P2"
  unitType: StorageUnitTypeEnum,
  gridColumns: z.array(GridColumnConfigSchema).optional(),
  shelves: z.array(ShelfConfigSchema).optional(),
});

export const CreateWineSchema = z.object({
  producer: z.string().min(1).max(200),
  name: z.string().min(1).max(250),
  vintage: z.number().int().min(1800).max(2100).nullable(),
  color: WineColorEnum,
  varietal: z.string().min(1).max(120),
  country: z.string().max(100).nullable().optional(),
  region: z.string().max(120).nullable().optional(),
  appellation: z.string().max(150).nullable().optional(),
  drinkFrom: z.number().int().min(1900).max(2200).nullable().optional(),
  drinkBy: z.number().int().min(1900).max(2200).nullable().optional(),
});

export const AddPurchaseAndBottlesSchema = z.object({
  wineId: z.string().uuid().optional(),
  newWine: CreateWineSchema.optional(),
  purchaseDate: z.string().date().optional(),
  pricePerBottle: z.number().nonnegative(),
  purchaseLocation: z.string().max(200).optional(),
  quantityBought: z.number().int().min(1).max(500),
  sizeMl: z.number().int().positive().default(750),
  status: z.enum(["ordered", "in_stock"]).default("in_stock"),
  slotDisplayCodes: z.array(z.string().min(1)).default([]),
}).refine((d) => Boolean(d.wineId || d.newWine), {
  message: "Provide either an existing wineId or newWine payload",
});

export const MoveBottleSchema = z.object({
  targetSlotDisplayCode: z.string().min(1),
});

export const ConsumeBottleSchema = z.object({
  bottleId: z.string().uuid().optional(),
  slotDisplayCode: z.string().min(1).optional(),
  removalReason: RemovalReasonEnum.default("drank"),
  occasionNote: z.string().max(500).optional(),
  review: z
    .object({
      rating: z.number().int().min(1).max(10),
      description: z.string().max(2000).default(""),
      reviewDate: z.string().date().optional(),
    })
    .optional(),
}).refine((data) => Boolean(data.bottleId || data.slotDisplayCode), {
  message: "Either bottleId or slotDisplayCode is required",
});

export const UpsertReviewSchema = z.object({
  wineId: z.string().uuid(),
  bottleId: z.string().uuid().nullable().optional(),
  rating: z.number().int().min(1).max(10),
  description: z.string().max(2000).default(""),
  reviewDate: z.string().date().optional(),
});

// ---- API response contracts (imported by apps/api and apps/app) ----
export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  isInstanceAdmin: boolean;
  createdAt: string;
}

export interface MembershipSummary {
  inventoryId: string;
  inventoryName: string;
  role: MemberRole;
  memberCount: number;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export interface MeResponse {
  user: PublicUser;
  memberships: MembershipSummary[];
}

export interface InviteDetails {
  token: string;
  email: string;
  expiresAt: string;
  inventoryId: string | null;
  role: InviteRole | null;
}

export type CreateInviteResponse =
  | { mode: "invite"; invite: InviteDetails }
  | {
      mode: "member_added";
      member: { inventoryId: string; userId: string; role: MemberRole; email: string; displayName: string };
    };

export type InventoryListResponse = MembershipSummary[];

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
