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
// "owner" is for handing a newly created cellar to someone else.
export const InviteRoleEnum = z.enum(["owner", "editor", "viewer"]);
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
export const CreateInviteSchema = z
  .object({
    // Omit the email to mint a shareable link invite that any holder can redeem once.
    email: emailSchema.optional(),
    inventoryId: z.string().uuid().optional(),
    role: InviteRoleEnum.optional(),
    expiresInDays: z.number().int().min(1).max(90).default(7),
  })
  .refine((value) => Boolean(value.email) || Boolean(value.inventoryId), {
    message: "Provide an email, or an inventoryId for a shareable link invite",
    path: ["email"],
  });
export type CreateInviteInput = z.infer<typeof CreateInviteSchema>;

// Layout builder schemas for flexible cellars & fridges
export const GridColumnConfigSchema = z.object({
  columnLabel: z.string().min(1).max(20), // e.g., "A", "K"
  rowCount: z.number().int().min(1).max(200), // Supports ragged column lengths
});
export type GridColumnConfig = z.infer<typeof GridColumnConfigSchema>;

export const ShelfConfigSchema = z.object({
  shelfLabel: z.string().min(1).max(30), // e.g., "S1" or "Top"
  positions: z.number().int().min(1).max(50).optional(), // e.g., 4 for front-to-back 1..4
  bulkCapacity: z.number().int().min(1).max(200).optional(), // For loose shelves
});
export type ShelfConfig = z.infer<typeof ShelfConfigSchema>;

export const CreateStorageUnitSchema = z
  .object({
    name: z.string().min(1).max(100), // e.g., "Main Cellar", "Wine Fridge"
    shortPrefix: z.string().max(20).default(""), // "" -> "K 3", "Main" -> "Main K 3", "Fridge" -> "Fridge S1-P2"
    unitType: StorageUnitTypeEnum,
    gridColumns: z.array(GridColumnConfigSchema).optional(),
    shelves: z.array(ShelfConfigSchema).optional(),
  })
  .superRefine((unit, ctx) => {
    const columns = unit.gridColumns ?? [];
    const shelves = unit.shelves ?? [];

    if (unit.unitType === "grid") {
      if (columns.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gridColumns"],
          message: "grid units need at least one column",
        });
      }
      if (shelves.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shelves"],
          message: "grid units use gridColumns, not shelves",
        });
      }
      const labels = columns.map((column) => column.columnLabel.trim().toLowerCase());
      if (new Set(labels).size !== labels.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gridColumns"],
          message: "column labels must be unique within a unit",
        });
      }
    }

    if (unit.unitType === "shelf_depth") {
      if (shelves.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shelves"],
          message: "shelf units need at least one shelf",
        });
      }
      const labels = shelves.map((shelf) => shelf.shelfLabel.trim().toLowerCase());
      if (new Set(labels).size !== labels.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shelves"],
          message: "shelf labels must be unique within a unit",
        });
      }
    }

    shelves.forEach((shelf, index) => {
      if (!shelf.positions && !shelf.bulkCapacity) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shelves", index],
          message: "each shelf needs positions (front-to-back) or bulkCapacity",
        });
      }
      if (shelf.positions && shelf.bulkCapacity) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shelves", index],
          message: "a shelf is either positions or bulkCapacity, not both",
        });
      }
    });
  });
export type CreateStorageUnitInput = z.infer<typeof CreateStorageUnitSchema>;

// Renaming or reshaping a unit keeps slots whose coordinates survive; anything removed or
// shrunk past its occupancy unplaces bottles, which the caller must confirm explicitly.
export const UpdateStorageUnitSchema = z.object({
  name: z.string().min(1).max(100),
  shortPrefix: z.string().max(20).default(""),
  gridColumns: z.array(GridColumnConfigSchema).optional(),
  shelves: z.array(ShelfConfigSchema).optional(),
  confirmDestructive: z.boolean().default(false),
});
export type UpdateStorageUnitInput = z.infer<typeof UpdateStorageUnitSchema>;

export const CreateWineSchema = z.object({
  producer: z.string().min(1).max(200),
  name: z.string().min(1).max(250),
  vintage: z.number().int().min(1800).max(2100).nullable(),
  color: WineColorEnum,
  varietal: z.string().min(1).max(120),
  country: z.string().max(100).nullable().optional(),
  region: z.string().max(120).nullable().optional(),
  appellation: z.string().max(150).nullable().optional(),
  drinkFrom: z.string().date().nullable().optional(),
  drinkBy: z.string().date().nullable().optional(),
});

// Used by the add-bottles flow when a purchase is drunk immediately rather than stored.
export const ConsumeNowSchema = z.object({
  removalReason: RemovalReasonEnum.default("drank"),
  occasionNote: z.string().max(500).optional(),
  consumedAt: z.string().datetime().optional(),
  review: z
    .object({
      rating: z.number().int().min(1).max(10),
      description: z.string().max(2000).default(""),
      reviewDate: z.string().date().optional(),
    })
    .optional(),
});
export type ConsumeNowInput = z.infer<typeof ConsumeNowSchema>;

export const LabelImageSchema = z.object({
  /** Base64 (no data: prefix) JPEG/PNG/WebP, downscaled client-side. */
  dataBase64: z.string().min(16).max(20_000_000),
  mime: z.enum(["image/jpeg", "image/png", "image/webp"]),
});
export type LabelImageInput = z.infer<typeof LabelImageSchema>;

export const ScanLabelSchema = LabelImageSchema;
export type ScanLabelInput = z.infer<typeof ScanLabelSchema>;

export const LabelFieldsSchema = z.object({
  producer: z.string().nullable(),
  name: z.string().nullable(),
  vintage: z.number().int().nullable(),
  color: z.enum(["red", "white", "rose", "sparkling", "dessert_fortified", "orange"]).nullable(),
  varietal: z.string().nullable(),
  country: z.string().nullable(),
  region: z.string().nullable(),
  appellation: z.string().nullable(),
  confidence: z.number().min(0).max(1).nullable(),
});
export type LabelFields = z.infer<typeof LabelFieldsSchema>;

export interface LabelScanResponse {
  fields: LabelFields;
  /** Existing wine in this cellar matching producer + name + vintage, if any. */
  match: WineListItem | null;
}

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
  // "Bought it, drinking it now": the bottles are created already consumed, with no slot.
  consumeNow: ConsumeNowSchema.optional(),
  // Optional label photo saved with the wine (stored as a file on disk).
  labelImage: LabelImageSchema.optional(),
})
  .refine((d) => Boolean(d.wineId || d.newWine), {
    message: "Provide either an existing wineId or newWine payload",
  })
  .refine((d) => !d.consumeNow || d.slotDisplayCodes.length === 0, {
    message: "Bottles consumed straight away cannot be assigned a slot",
    path: ["slotDisplayCodes"],
  })
  .refine((d) => !d.consumeNow || d.status === "in_stock", {
    message: "Ordered bottles cannot be consumed on arrival",
    path: ["status"],
  });

export const UpdateConsumedBottleSchema = z.object({
  /** Local ISO date/time; only consumed bottles can be re-dated. */
  consumedAt: z.string().min(8).max(40),
  removalReason: RemovalReasonEnum.optional(),
});
export type UpdateConsumedBottleInput = z.infer<typeof UpdateConsumedBottleSchema>;

export const MoveBottleSchema = z.object({
  targetSlotDisplayCode: z.string().min(1),
});

export const ConsumeBottleSchema = z.object({
  bottleId: z.string().uuid().optional(),
  slotDisplayCode: z.string().min(1).optional(),
  removalReason: RemovalReasonEnum.default("drank"),
  occasionNote: z.string().max(500).optional(),
  // ISO date-time; omitted means "now".
  consumedAt: z.string().datetime({ local: true, offset: true }).optional(),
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

// Editing a wine's identity/details (price lives on its purchases, see UpdatePurchaseSchema).
export const UpdateWineSchema = z.object({
  // Blank is allowed: sheet imports keep the producer inside the name.
  producer: z.string().max(200),
  name: z.string().min(1).max(200),
  vintage: z.number().int().min(1500).max(2200).nullable().optional(),
  color: WineColorEnum,
  varietal: z.string().min(1).max(200),
  country: z.string().max(100).nullable().optional(),
  region: z.string().max(150).nullable().optional(),
  appellation: z.string().max(150).nullable().optional(),
  drinkFrom: z.string().date().nullable().optional(),
  drinkBy: z.string().date().nullable().optional(),
});
export type UpdateWineInput = z.infer<typeof UpdateWineSchema>;

export const UpdatePurchaseSchema = z.object({
  purchaseDate: z.string().date(),
  pricePerBottle: z.number().nonnegative(),
  quantityBought: z.number().int().min(1).max(500),
  purchaseLocation: z.string().max(200).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});
export type UpdatePurchaseInput = z.infer<typeof UpdatePurchaseSchema>;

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
  /** null for link invites that anyone holding the token may redeem. */
  email: string | null;
  expiresAt: string;
  inventoryId: string | null;
  role: InviteRole | null;
  /** Relative path the app turns into a full URL, e.g. /register?invite=<token>. */
  path: string;
}

export interface ApiTokenInfo {
  exists: boolean;
  createdAt: string | null;
  lastUsedAt: string | null;
}

export interface IssueApiTokenResponse {
  token: string;
  info: ApiTokenInfo;
}

export interface ExtCellarInfo {
  inventory: { id: string; name: string };
  counts: { wines: number; bottles: number; inStock: number };
  endpoints: string[];
}

export interface InviteHistoryItem {
  token: string;
  email: string | null;
  inventoryId: string | null;
  role: InviteRole | null;
  expiresAt: string;
  createdAt: string;
  usedAt: string | null;
  path: string;
  /** "active" | "used" | "expired", computed server-side against the clock. */
  status: "active" | "used" | "expired";
}

export type InviteHistoryResponse = InviteHistoryItem[];

export const CreateInventorySchema = z.object({
  name: z.string().trim().min(1).max(100),
});
export type CreateInventoryInput = z.infer<typeof CreateInventorySchema>;

export interface AdminInventorySummary {
  id: string;
  name: string;
  memberCount: number;
  bottleCount: number;
  createdAt: string;
}

export type AdminInventoryListResponse = AdminInventorySummary[];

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

export type AddPurchaseAndBottlesInput = z.infer<typeof AddPurchaseAndBottlesSchema>;
export type MoveBottleInput = z.infer<typeof MoveBottleSchema>;
export type ConsumeBottleInput = z.infer<typeof ConsumeBottleSchema>;
export type UpsertReviewInput = z.infer<typeof UpsertReviewSchema>;

// ---- Storage slot planning (shared so the app can preview codes the API will create) ----
export interface StorageSlotPlanItem {
  displayCode: string;
  coordPrimary: string;
  coordSecondary: number | null;
  depthPosition: number | null;
  capacity: number;
}

interface BaseSlot {
  baseCode: string;
  coordPrimary: string;
  coordSecondary: number | null;
  depthPosition: number | null;
  capacity: number;
}

function baseSlotsFor(unit: CreateStorageUnitInput): BaseSlot[] {
  const slots: BaseSlot[] = [];

  if (unit.unitType === "grid") {
    for (const column of unit.gridColumns ?? []) {
      const label = column.columnLabel.trim();
      for (let row = 1; row <= column.rowCount; row += 1) {
        slots.push({
          baseCode: `${label} ${row}`,
          coordPrimary: label,
          coordSecondary: row,
          depthPosition: null,
          capacity: 1,
        });
      }
    }
    return slots;
  }

  for (const shelf of unit.shelves ?? []) {
    const label = shelf.shelfLabel.trim();
    if (shelf.positions) {
      for (let depth = 1; depth <= shelf.positions; depth += 1) {
        slots.push({
          baseCode: `${label}-P${depth}`,
          coordPrimary: label,
          coordSecondary: null,
          depthPosition: depth,
          capacity: 1,
        });
      }
    } else if (shelf.bulkCapacity) {
      slots.push({
        baseCode: label,
        coordPrimary: label,
        coordSecondary: null,
        depthPosition: null,
        capacity: shelf.bulkCapacity,
      });
    }
  }

  return slots;
}

/**
 * SPEC.md section 3: clean codes ("K 3") by default, prefixed when shortPrefix is set,
 * or auto-prefixed with the unit name when a blank prefix would collide with another unit.
 */
export function planStorageSlots(
  unit: CreateStorageUnitInput,
  existingDisplayCodes: readonly string[] = []
): StorageSlotPlanItem[] {
  const existing = new Set(existingDisplayCodes.map((code) => code.trim().toLowerCase()));
  const bases = baseSlotsFor(unit);
  const prefix = unit.shortPrefix.trim();
  const collides = bases.some((slot) => existing.has(slot.baseCode.toLowerCase()));
  const effectivePrefix = prefix || (collides ? unit.name.trim() : "");

  return bases.map(({ baseCode, ...rest }) => ({
    ...rest,
    displayCode: effectivePrefix ? `${effectivePrefix} ${baseCode}` : baseCode,
  }));
}

// ---- Phase 3 API contracts ----
export interface StorageSlotSummary {
  id: string;
  displayCode: string;
  coordPrimary: string;
  coordSecondary: number | null;
  depthPosition: number | null;
  capacity: number;
  inStockCount: number;
}

export interface StorageUnitSummary {
  id: string;
  name: string;
  shortPrefix: string;
  unitType: StorageUnitType;
  gridColumns: GridColumnConfig[];
  shelves: ShelfConfig[];
  slots: StorageSlotSummary[];
}

export interface StorageUnitUpdateResponse {
  unit: StorageUnitSummary;
  changes: {
    added: number;
    removed: number;
    updated: number;
    unplacedBottles: number;
  };
}

export interface BootstrapStatus {
  needsFirstUser: boolean;
  allowPublicSignup: boolean;
}

export type StorageUnitListResponse = StorageUnitSummary[];

export interface WineListItem {
  id: string;
  producer: string;
  name: string;
  vintage: number | null;
  color: WineColor;
  varietal: string;
  country: string | null;
  region: string | null;
  appellation: string | null;
  drinkFrom: string | null;
  drinkBy: string | null;
  inStockCount: number;
  orderedCount: number;
  consumedCount: number;
  /** Weighted average price per bottle across all purchases, null when unpurchased. */
  avgPrice: number | null;
  slotBadges: string[];
  myRating: number | null;
  /** Date of my latest review of this wine (for the Ratings page ordering). */
  myReviewDate: string | null;
  sharedAvgRating: number | null;
  /** When a bottle of this wine most recently entered the cellar (for "recently added" lists). */
  lastAddedAt: string;
  /** True when a label photo is stored on disk for this wine. */
  hasLabelImage: boolean;
  /** Cache-busting timestamp for the label photo, null when there is none. */
  labelImageUpdatedAt: string | null;
}

export type WineListResponse = WineListItem[];

export interface PurchaseSummary {
  id: string;
  purchaseDate: string;
  pricePerBottle: number;
  quantityBought: number;
  purchaseLocation: string | null;
  notes: string | null;
}

export interface BottleSummary {
  id: string;
  wineId: string;
  status: BottleStatus;
  sizeMl: number;
  slotDisplayCode: string | null;
  addedAt: string;
  consumedAt: string | null;
  consumedByName: string | null;
  removalReason: RemovalReason | null;
  occasionNote: string | null;
}

export interface ReviewSummary {
  id: string;
  wineId: string;
  bottleId: string | null;
  userId: string;
  displayName: string;
  rating: number;
  description: string;
  reviewDate: string;
  createdAt: string;
}

export interface WineDetailResponse {
  wine: WineListItem;
  purchases: PurchaseSummary[];
  bottles: BottleSummary[];
  reviews: { mine: ReviewSummary[]; shared: ReviewSummary[] };
}

export interface AddBottlesResponse {
  wine: WineListItem;
  purchase: PurchaseSummary;
  bottles: BottleSummary[];
  unplacedCount: number;
  /** Present when the purchase was logged as drunk straight away. */
  review?: ReviewSummary | null;
}

export interface MoveBottleResponse {
  bottle: BottleSummary;
}

export interface ConsumeBottleResponse {
  bottle: BottleSummary;
  review: ReviewSummary | null;
}

export interface ConsumeCandidate {
  bottleId: string;
  wineId: string;
  producer: string;
  name: string;
  vintage: number | null;
  addedAt: string;
}

export interface ActivityItem {
  type: "bottle_added" | "bottle_consumed" | "review";
  at: string;
  wineId: string;
  producer: string;
  name: string;
  vintage: number | null;
  userId: string | null;
  displayName: string | null;
  detail: string | null;
}

export interface InventorySummaryResponse {
  valuation: { total: number; bottleCount: number };
  counts: { inStock: number; ordered: number; consumed: number };
  byColor: { color: WineColor; count: number }[];
  byUnit: { storageUnitId: string | null; unitName: string; count: number }[];
  drinkingWindow: { ready: number; tooYoung: number; pastPeak: number; unknown: number; currentYear: number };
  recentActivity: ActivityItem[];
}


// Country picker values. Free text is still accepted by the API; this list feeds the dropdown.
export const DEFAULT_COUNTRY = "USA";
export const COUNTRIES = [
  "USA", "France", "Italy", "Spain", "Portugal", "Germany", "Austria", "Switzerland",
  "United Kingdom", "Ireland", "Belgium", "Netherlands", "Luxembourg", "Denmark", "Sweden",
  "Norway", "Finland", "Poland", "Czechia", "Slovakia", "Hungary", "Slovenia", "Croatia",
  "Serbia", "Romania", "Bulgaria", "Greece", "Turkey", "Georgia", "Armenia", "Moldova",
  "Ukraine", "Cyprus", "Malta", "Canada", "Mexico", "Argentina", "Chile", "Uruguay", "Brazil",
  "Peru", "Bolivia", "Colombia", "Ecuador", "Australia", "New Zealand", "South Africa",
  "Namibia", "Morocco", "Tunisia", "Algeria", "Egypt", "Lebanon", "Israel", "Jordan",
  "China", "Japan", "South Korea", "India", "Thailand", "Vietnam", "Indonesia", "Philippines",
] as const;
export type Country = (typeof COUNTRIES)[number] | string;

// ---- Spreadsheet import ----
// The client parses CSV/TSV into raw cells; the API maps headers, validates each row and reports
// per-row problems so a whole export can land in one pass.
export const ImportCellSchema = z.union([z.string(), z.null()]);
export const ImportRowSchema = z.record(z.string(), ImportCellSchema);
export type ImportRow = z.infer<typeof ImportRowSchema>;

export const ProducerSplitEnum = z.enum(["whole", "firstWord"]);
export type ProducerSplit = z.infer<typeof ProducerSplitEnum>;

export const ImportWinesSchema = z.object({
  rows: z.array(ImportRowSchema).min(1).max(5000),
  dryRun: z.boolean().default(false),
  // "whole" keeps the wine cell intact (producer left blank); "firstWord" pulls the first word out.
  producerSplit: ProducerSplitEnum.default("whole"),
});
export type ImportWinesInput = z.infer<typeof ImportWinesSchema>;

export interface ImportPreviewRow {
  row: number;
  producer: string;
  name: string;
  vintage: number | null;
  color: WineColor;
  varietal: string;
  quantity: number;
  locations: string[];
  slotCodes: string[];
  unplaced: number;
  matchedWine: boolean;
  warnings: string[];
}

export interface ImportIssue {
  row: number;
  level: "warning" | "error";
  message: string;
}

export interface ImportWinesResponse {
  dryRun: boolean;
  totalRows: number;
  skippedRows: number;
  importedWines: number;
  matchedWines: number;
  purchasesCreated: number;
  bottlesCreated: number;
  unplacedBottles: number;
  unknownLocations: { location: string; count: number }[];
  preview: ImportPreviewRow[];
  issues: ImportIssue[];
}

// ---- Danger zone ----
// Destructive actions must echo the confirmation word so a stray click cannot wipe a cellar.
export const ClearInventoryDataSchema = z.object({
  confirm: z.literal("Confirm"),
});
export type ClearInventoryDataInput = z.infer<typeof ClearInventoryDataSchema>;

export interface ClearInventoryDataResponse {
  cleared: {
    wines: number;
    bottles: number;
    purchases: number;
    reviews: number;
    storageUnits: number;
    storageSlots: number;
  };
}
