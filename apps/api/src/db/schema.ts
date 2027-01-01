import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const memberRoleEnum = pgEnum("member_role", ["owner", "editor", "viewer"]);
export const storageUnitTypeEnum = pgEnum("storage_unit_type", [
  "grid",
  "shelf_depth",
  "unstructured",
]);
export const wineColorEnum = pgEnum("wine_color", [
  "red",
  "white",
  "rose",
  "sparkling",
  "dessert_fortified",
  "orange",
]);
export const bottleStatusEnum = pgEnum("bottle_status", ["ordered", "in_stock", "consumed"]);
export const removalReasonEnum = pgEnum("removal_reason", ["drank", "gifted", "flawed", "other"]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  isInstanceAdmin: boolean("is_instance_admin").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userInvites = pgTable("user_invites", {
  id: uuid("id").defaultRandom().primaryKey(),
  /** null -> link invite: the token itself authorises whoever redeems it first. */
  email: text("email"),
  token: text("token").notNull().unique(),
  invitedByUserId: uuid("invited_by_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  targetInventoryId: uuid("target_inventory_id").references(() => inventories.id, {
    onDelete: "cascade",
  }),
  targetRole: memberRoleEnum("target_role"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const inventories = pgTable("inventories", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  /** SHA-256 of the cellar's long-lived API token; the plaintext is only shown once at issue time. */
  apiTokenHash: text("api_token_hash"),
  apiTokenCreatedAt: timestamp("api_token_created_at", { withTimezone: true }),
  apiTokenLastUsedAt: timestamp("api_token_last_used_at", { withTimezone: true }),
});

export const inventoryMembers = pgTable(
  "inventory_members",
  {
    inventoryId: uuid("inventory_id")
      .notNull()
      .references(() => inventories.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.inventoryId, t.userId] })]
);

export const storageUnits = pgTable("storage_units", {
  id: uuid("id").defaultRandom().primaryKey(),
  inventoryId: uuid("inventory_id")
    .notNull()
    .references(() => inventories.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  shortPrefix: text("short_prefix").default("").notNull(),
  unitType: storageUnitTypeEnum("unit_type").notNull(),
  layoutConfig: jsonb("layout_config").default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const storageSlots = pgTable(
  "storage_slots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inventoryId: uuid("inventory_id")
      .notNull()
      .references(() => inventories.id, { onDelete: "cascade" }),
    storageUnitId: uuid("storage_unit_id")
      .notNull()
      .references(() => storageUnits.id, { onDelete: "cascade" }),
    // Unambiguous across the entire inventory (e.g., "K 3", "Main K 3", "Fridge S1-P2")
    displayCode: text("display_code").notNull(),
    coordPrimary: text("coord_primary").notNull(), // Column "K" or Shelf "S1"
    coordSecondary: integer("coord_secondary"), // Row 3
    depthPosition: integer("depth_position"), // Fridge depth 1..4
    capacity: integer("capacity").default(1).notNull(),
  },
  (t) => [
    uniqueIndex("idx_storage_slots_inventory_code_unique").on(
      t.inventoryId,
      sql`LOWER(${t.displayCode})`
    ),
  ]
);

export const wines = pgTable(
  "wines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inventoryId: uuid("inventory_id")
      .notNull()
      .references(() => inventories.id, { onDelete: "cascade" }),
    producer: text("producer").notNull(),
    name: text("name").notNull(),
    vintage: integer("vintage"),
    color: wineColorEnum("color").notNull(),
    varietal: text("varietal").notNull(),
    country: text("country"),
    region: text("region"),
    appellation: text("appellation"),
    drinkFrom: date("drink_from"),
    drinkBy: date("drink_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    /** Filename inside IMAGE_DIR; the photo itself lives on disk, never in the database. */
    labelImagePath: text("label_image_path"),
    labelImageMime: text("label_image_mime"),
    labelImageUpdatedAt: timestamp("label_image_updated_at", { withTimezone: true }),
  },
  (t) => [index("idx_wines_inventory").on(t.inventoryId)]
);

export const purchases = pgTable(
  "purchases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inventoryId: uuid("inventory_id")
      .notNull()
      .references(() => inventories.id, { onDelete: "cascade" }),
    wineId: uuid("wine_id")
      .notNull()
      .references(() => wines.id, { onDelete: "cascade" }),
    purchaseDate: date("purchase_date").defaultNow().notNull(),
    pricePerBottle: numeric("price_per_bottle", { precision: 10, scale: 2 }).notNull(),
    quantityBought: integer("quantity_bought").default(1).notNull(),
    purchaseLocation: text("purchase_location"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_purchases_wine").on(t.wineId)]
);

export const bottles = pgTable(
  "bottles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inventoryId: uuid("inventory_id")
      .notNull()
      .references(() => inventories.id, { onDelete: "cascade" }),
    wineId: uuid("wine_id")
      .notNull()
      .references(() => wines.id, { onDelete: "cascade" }),
    purchaseId: uuid("purchase_id").references(() => purchases.id, { onDelete: "set null" }),
    slotId: uuid("slot_id").references(() => storageSlots.id, { onDelete: "set null" }),
    sizeMl: integer("size_ml").default(750).notNull(),
    status: bottleStatusEnum("status").default("in_stock").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    consumedByUserId: uuid("consumed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    removalReason: removalReasonEnum("removal_reason"),
    occasionNote: text("occasion_note"),
  },
  (t) => [
    index("idx_bottles_inventory_status").on(t.inventoryId, t.status),
    index("idx_bottles_slot").on(t.slotId),
  ]
);

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inventoryId: uuid("inventory_id")
      .notNull()
      .references(() => inventories.id, { onDelete: "cascade" }),
    wineId: uuid("wine_id")
      .notNull()
      .references(() => wines.id, { onDelete: "cascade" }),
    bottleId: uuid("bottle_id").references(() => bottles.id, { onDelete: "set null" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reviewDate: date("review_date").defaultNow().notNull(),
    rating: integer("rating").notNull(),
    description: text("description").default("").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("reviews_rating_bounds", sql`${t.rating} >= 1 AND ${t.rating} <= 10`),
    index("idx_reviews_wine_user").on(t.wineId, t.userId),
  ]
);
