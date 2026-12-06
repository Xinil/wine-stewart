import { and, eq, isNotNull, sql } from "drizzle-orm";
import type {
  ImportIssue,
  ImportPreviewRow,
  ImportWinesInput,
  ImportWinesResponse,
  WineColor,
} from "@wine-stewart/shared";
import { db } from "../db/index.js";
import { bottles, purchases, storageSlots, storageUnits, wines } from "../db/schema.js";
import { ApiError } from "../http/errors.js";

/** Header aliases so exports from other cellar spreadsheets still line up. */
const HEADER_ALIASES: Record<string, string[]> = {
  wine: ["wine", "wines", "name", "winename", "description", "title", "item"],
  producer: ["producer", "winery", "maker", "brand", "house"],
  vintage: ["yr", "year", "vintage", "millesime"],
  color: ["color", "colour", "type", "winetype", "style"],
  varietal: ["mastervarietal", "varietal", "grape", "grapevariety", "variety", "blend"],
  quantity: ["qty", "quantity", "count", "bottles", "units"],
  location: ["location", "locations", "slot", "slots", "slotcode", "position", "positions", "bin"],
  price: ["price", "priceperbottle", "cost", "unitprice", "value"],
  purchaseDate: ["purchasedate", "date", "bought", "purchasedon"],
  store: ["store", "purchaselocation", "shop", "vendor", "retailer", "wherebought"],
  region: ["region", "appellation", "area"],
  country: ["country", "nation"],
  drinkFrom: ["drinkfrom", "startdrinking", "from"],
  drinkBy: ["drinkby", "enddrinking", "until", "drinkuntil"],
  sizeMl: ["sizeml", "size", "ml", "volume"],
  notes: ["notes", "note", "comment", "comments", "tastingnotes"],
};

type MappedRow = {
  row: number;
  producer: string;
  name: string;
  vintage: number | null;
  color: WineColor;
  varietal: string;
  country: string | null;
  region: string | null;
  drinkFrom: string | null;
  drinkBy: string | null;
  quantity: number;
  price: number;
  purchaseDate: string | null;
  store: string | null;
  sizeMl: number;
  rawLocation: string;
  locations: string[];
  codes: string[];
  warnings: string[];
};

const normalizeHeader = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

function headerIndex(headers: string[], field: keyof typeof HEADER_ALIASES): string | null {
  const aliases = HEADER_ALIASES[field];
  for (const header of headers) {
    if (aliases.includes(normalizeHeader(header))) return header;
  }
  return null;
}

function cell(row: Record<string, string | null>, header: string | null): string {
  if (!header) return "";
  return (row[header] ?? "").toString().trim();
}

function parseYear(raw: string): number | null {
  const match = raw.match(/^(\d{4})$/);
  if (!match) return null;
  const year = Number.parseInt(match[1] as string, 10);
  return year >= 1700 && year <= 2100 ? year : null;
}

function parseQuantity(raw: string): number {
  if (!raw) return 1;
  const parsed = Number.parseInt(raw.replace(/[^0-9-]/g, ""), 10);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(500, parsed)) : 1;
}

/** Accepts YYYY-MM-DD, YYYY/MM/DD, a bare year (Jan 1) or an ISO timestamp. */
function parseDrinkDate(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;

  const yearOnly = value.match(/^(\d{4})$/);
  if (yearOnly) return `${yearOnly[1]}-01-01`;

  const parts = value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (parts) {
    const [, year, month, day] = parts;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

function parsePrice(raw: string): number {
  if (!raw) return 0;
  const parsed = Number.parseFloat(raw.replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function mapColor(raw: string, fallback: string): { color: WineColor; warning?: string } {
  const value = raw.toLowerCase();
  if (!value) {
    return { color: inferColor(fallback), warning: raw ? undefined : undefined };
  }
  if (value.includes("spark") || value.includes("champagne") || value.includes("prosecco")) {
    return { color: "sparkling" };
  }
  if (value.includes("rose") || value.includes("rosé")) return { color: "rose" };
  if (value.includes("orange")) return { color: "orange" };
  if (value.includes("dessert") || value.includes("fortified") || value.includes("late harvest")) {
    return { color: "dessert_fortified" };
  }
  if (value.includes("white") || value.includes("blanc")) return { color: "white" };
  if (value.includes("red")) return { color: "red" };

  const inferred = inferColor(`${raw} ${fallback}`);
  return {
    color: inferred,
    warning: `Unknown colour “${raw}” — imported as ${inferred.replace("_", " ")}`,
  };
}

function inferColor(hint: string): WineColor {
  const value = hint.toLowerCase();
  if (/riesling|chardonnay|sauvignon|gris|grigio|albari|chenin|grüner|gruner|viognier|blanc/.test(value)) {
    return "white";
  }
  if (/spark|champagne|prosecco|cava/.test(value)) return "sparkling";
  if (/rosé|rose/.test(value)) return "rose";
  return "red";
}

/** "Aralena Pinot Grigio - 375 ml" -> name + 375ml. */
function splitSize(raw: string): { name: string; sizeMl: number } {
  const match = raw.match(/^(.*?)[\s-]*(\d{2,4})\s*ml\b\.?$/i);
  if (!match) return { name: raw.trim(), sizeMl: 750 };
  const size = Number.parseInt(match[2] as string, 10);
  const name = (match[1] ?? "").replace(/[\s,;-]+$/, "").trim();
  if (!name || size < 50 || size > 6000) return { name: raw.trim(), sizeMl: 750 };
  return { name, sizeMl: size };
}

/**
 * Splits "Wine" into producer + name. The sample spreadsheet keeps them in one cell, so the first
 * word becomes the producer unless a producer column exists.
 */
function splitProducer(
  raw: string,
  producerCell: string,
  mode: "whole" | "firstWord"
): { producer: string; name: string } {
  const wine = raw.replace(/\s+/g, " ").trim();
  const producer = producerCell.replace(/\s+/g, " ").trim();
  if (producer && wine.toLowerCase().startsWith(producer.toLowerCase())) {
    const rest = wine.slice(producer.length).replace(/^[\s·,-]+/, "").trim();
    return { producer, name: rest || wine };
  }
  if (producer) return { producer, name: wine };

  // A single wine cell cannot be split reliably, so keep it whole unless asked otherwise.
  if (mode === "whole") return { producer: "", name: wine };

  const words = wine.split(" ");
  if (words.length <= 1) return { producer: wine, name: wine };
  return { producer: words[0] as string, name: words.slice(1).join(" ") };
}

/**
 * Expands Location cells such as "C 6-7", "K 4; C 2" and "H 9, 11-13".
 * A bare "11-13" inherits the preceding prefix ("H").
 */
function expandLocations(raw: string): string[] {
  if (!raw.trim()) return [];
  const out: string[] = [];
  let lastPrefix = "";

  for (const tokenRaw of raw.split(/[;,]/)) {
    const token = tokenRaw.replace(/\s+/g, " ").trim();
    if (!token) continue;

    const range = token.match(/^(.*?)(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const prefix = (range[1] ?? "").trim();
      const start = Number.parseInt(range[2] as string, 10);
      const end = Number.parseInt(range[3] as string, 10);
      if (!prefix) {
        if (!lastPrefix) {
          out.push(token);
          continue;
        }
      } else {
        lastPrefix = prefix;
      }
      const from = Math.min(start, end);
      const to = Math.max(start, end);
      if (to - from > 30) {
        out.push(token);
        continue;
      }
      for (let value = from; value <= to; value += 1) {
        out.push(`${prefix || lastPrefix} ${value}`.trim());
      }
      continue;
    }

    const bare = token.match(/^(\d+)$/);
    if (bare) {
      out.push(lastPrefix ? `${lastPrefix} ${bare[1]}` : token);
      continue;
    }

    const withPrefix = token.match(/^([^\d]+)\s+(\d+)$/);
    if (withPrefix) lastPrefix = (withPrefix[1] ?? "").trim();
    out.push(token);
  }

  const seen = new Set<string>();
  return out.filter((code) => {
    const key = code.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const slotKey = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();
// Matching ignores spacing/case so sheet typos like "FRIDGEON 3" still find "Fridge on 3".
const slotMatchKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

type LocationTarget = { unit: string; kind: "shelf" | "bottom"; value: number | null };

const normalizeUnit = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+on$/, "")
    .trim();

/**
 * Spreadsheets describe fridge positions in every shape: "Fridge on 3", "Fridgeon 3",
 * "FRIDGE - 3", "Fridge - Shelf 3", "Fridge - bottom". All of them parse to the same
 * (unit, shelf|bottom, number) target so they can be matched against a unit's real shelves.
 */
function parseLocation(value: string): LocationTarget | null {
  const text = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;

  // "fridgeon 3" / "fridgeon bottom": the "on" is glued to the unit name. Check before the
  // general rule, which would otherwise read the unit as "fridgeon".
  const glued = text.match(/^(.+?)on\s+(bottom|\d{1,3})$/);
  // "fridge on 3", "fridge - shelf 3", "fridge - 3", "fridge bottom"
  const withTarget = text.match(/^(.+?)\s+(?:shelf\s+|on\s+)?(bottom|\d{1,3})$/);
  const target = glued ?? withTarget;

  if (target) {
    const unit = normalizeUnit(target[1] ?? "");
    const raw = target[2] as string;
    return raw === "bottom"
      ? { unit, kind: "bottom", value: null }
      : { unit, kind: "shelf", value: Number.parseInt(raw, 10) };
  }

  if (text === "bottom") return { unit: "", kind: "bottom", value: null };
  const shelfOnly = text.match(/^(?:shelf\s+)?(\d{1,3})$/);
  if (shelfOnly) {
    return { unit: "", kind: "shelf", value: Number.parseInt(shelfOnly[1] as string, 10) };
  }
  return null;
}

const locationKey = (target: LocationTarget) =>
  `${target.unit}|${target.kind}|${target.value ?? ""}`;

function isBlankRow(row: Record<string, string | null>): boolean {
  return Object.values(row).every((value) => (value ?? "").toString().trim() === "");
}

export async function importWines(
  inventoryId: string,
  input: ImportWinesInput
): Promise<ImportWinesResponse> {
  const rows = input.rows.filter((row) => !isBlankRow(row));
  if (rows.length === 0) throw ApiError.badRequest("No rows to import", "IMPORT_EMPTY");
  if (rows.length > 5000) throw ApiError.badRequest("Too many rows to import", "IMPORT_TOO_LARGE");

  const headers = Object.keys(rows[0] ?? {});
  const columns = {
    wine: headerIndex(headers, "wine"),
    producer: headerIndex(headers, "producer"),
    vintage: headerIndex(headers, "vintage"),
    color: headerIndex(headers, "color"),
    varietal: headerIndex(headers, "varietal"),
    quantity: headerIndex(headers, "quantity"),
    location: headerIndex(headers, "location"),
    price: headerIndex(headers, "price"),
    purchaseDate: headerIndex(headers, "purchaseDate"),
    store: headerIndex(headers, "store"),
    region: headerIndex(headers, "region"),
    country: headerIndex(headers, "country"),
    drinkFrom: headerIndex(headers, "drinkFrom"),
    drinkBy: headerIndex(headers, "drinkBy"),
    sizeMl: headerIndex(headers, "sizeMl"),
    notes: headerIndex(headers, "notes"),
  };

  if (!columns.wine && !columns.producer) {
    throw ApiError.badRequest(
      "Could not find a wine or producer column in the header row",
      "IMPORT_HEADERS_MISSING",
      { headers }
    );
  }

  const issues: ImportIssue[] = [];
  const preview: ImportPreviewRow[] = [];

  const mapped: MappedRow[] = [];

  rows.forEach((row, index) => {
    const rowNumber = index + 2; // header is row 1
    const wineText = cell(row, columns.wine) || cell(row, columns.producer);
    if (!wineText) {
      return; // summary/total rows
    }

    const { name: wineName, sizeMl: parsedSize } = splitSize(wineText);
    const suppliedSize = Number.parseInt(cell(row, columns.sizeMl), 10);
    const sizeMl = Number.isFinite(suppliedSize) && suppliedSize > 0 ? suppliedSize : parsedSize;
    const { producer, name } = splitProducer(
      wineName,
      cell(row, columns.producer),
      input.producerSplit
    );
    const varietalRaw = cell(row, columns.varietal);
    const varietal = varietalRaw || "Unknown";
    const colorResult = mapColor(cell(row, columns.color), `${wineText} ${varietalRaw}`);
    const quantity = parseQuantity(cell(row, columns.quantity));
    const rawLocation = cell(row, columns.location);

    const warnings: string[] = [];
    if (colorResult.warning) warnings.push(colorResult.warning);
    if (wineName.toLowerCase().includes(" ml") && sizeMl === 750) {
      warnings.push("Could not read the bottle size from the name");
    }

    mapped.push({
      row: rowNumber,
      producer,
      name,
      vintage: parseYear(cell(row, columns.vintage)),
      color: colorResult.color,
      varietal,
      country: cell(row, columns.country) || null,
      region: cell(row, columns.region) || null,
      drinkFrom: parseDrinkDate(cell(row, columns.drinkFrom)),
      drinkBy: parseDrinkDate(cell(row, columns.drinkBy)),
      quantity,
      price: parsePrice(cell(row, columns.price)),
      purchaseDate: cell(row, columns.purchaseDate) || null,
      store: cell(row, columns.store) || null,
      sizeMl,
      rawLocation,
      locations: expandLocations(rawLocation),
      codes: [],
      warnings,
    });
  });

  if (mapped.length === 0) throw ApiError.badRequest("No wine rows found", "IMPORT_EMPTY");

  const result: ImportWinesResponse = {
    dryRun: input.dryRun,
    totalRows: rows.length,
    skippedRows: rows.length - mapped.length,
    importedWines: 0,
    matchedWines: 0,
    purchasesCreated: 0,
    bottlesCreated: 0,
    unplacedBottles: 0,
    unknownLocations: [],
    preview,
    issues,
  };

  const unknown = new Map<string, number>();

  await db.transaction(async (tx) => {
    const slotRows = await tx
      .select({
        id: storageSlots.id,
        storageUnitId: storageSlots.storageUnitId,
        displayCode: storageSlots.displayCode,
        coordPrimary: storageSlots.coordPrimary,
        capacity: storageSlots.capacity,
      })
      .from(storageSlots)
      .where(eq(storageSlots.inventoryId, inventoryId))
      .for("update");

    const unitRows = await tx
      .select({
        id: storageUnits.id,
        name: storageUnits.name,
        shortPrefix: storageUnits.shortPrefix,
      })
      .from(storageUnits)
      .where(eq(storageUnits.inventoryId, inventoryId));
    const unitById = new Map(unitRows.map((unit) => [unit.id, unit]));

    type SlotRow = (typeof slotRows)[number];
    const slotById = new Map<string, SlotRow>();
    const codeLookup = new Map<string, SlotRow>();
    const aliasLookup = new Map<string, SlotRow>();
    const targetBuckets = new Map<string, SlotRow[]>();
    const unitBuckets = new Map<string, SlotRow[]>();
    const slotTargets = new Map<string, LocationTarget>();
    const unitKeys = new Set<string>();

    const registerAlias = (slot: SlotRow, unitName: string, target: LocationTarget) => {
      const unit = normalizeUnit(unitName);
      if (!unit) return;
      unitKeys.add(unit);
      const key = `${unit}|${target.kind}|${target.value ?? ""}`;
      if (!aliasLookup.has(key)) aliasLookup.set(key, slot);
      const targetKey = `${target.kind}|${target.value ?? ""}`;
      const bucket = targetBuckets.get(targetKey) ?? [];
      if (!bucket.some((entry) => entry.id === slot.id)) bucket.push(slot);
      targetBuckets.set(targetKey, bucket);

      // Sibling positions of the same shelf inside this unit (Bottom-P1, Bottom-P2, ...).
      const unitKey = `${slot.storageUnitId}|${targetKey}`;
      const unitBucket = unitBuckets.get(unitKey) ?? [];
      if (!unitBucket.some((entry) => entry.id === slot.id)) unitBucket.push(slot);
      unitBuckets.set(unitKey, unitBucket);
    };

    for (const slot of slotRows) {
      slotById.set(slot.id, slot);
      codeLookup.set(slotMatchKey(slot.displayCode), slot);

      // Shelf labels are the most reliable source: unit "Fridge" + shelf "Shelf 3" or "Bottom".
      const label = slot.coordPrimary ?? slot.displayCode;
      const labelTarget: LocationTarget | null = /bottom/i.test(label)
        ? { unit: "", kind: "bottom", value: null }
        : (() => {
            const digits = label.match(/(\d{1,3})/);
            return digits
              ? { unit: "", kind: "shelf" as const, value: Number.parseInt(digits[1] as string, 10) }
              : null;
          })();

      const unit = unitById.get(slot.storageUnitId);
      if (unit && labelTarget) {
        registerAlias(slot, unit.name, labelTarget);
        if (unit.shortPrefix) registerAlias(slot, unit.shortPrefix, labelTarget);
        slotTargets.set(slot.id, labelTarget);
      }

      // Older cellars name the shelf inside the code itself.
      const codeTarget = parseLocation(slot.displayCode);
      if (codeTarget && codeTarget.unit) {
        registerAlias(slot, codeTarget.unit, codeTarget);
        if (!slotTargets.has(slot.id)) slotTargets.set(slot.id, codeTarget);
      }
    }

    const resolveSlot = (value: string): SlotRow | undefined => {
      const exact = codeLookup.get(slotMatchKey(value));
      if (exact) return exact;

      const target = parseLocation(value);
      if (!target) return undefined;

      const direct = aliasLookup.get(locationKey(target));
      if (direct) return direct;

      // The sheet may say "Fridge" while the unit is "Wine Fridge".
      if (target.unit) {
        for (const unitKey of unitKeys) {
          if (unitKey.includes(target.unit) || target.unit.includes(unitKey)) {
            const hit = aliasLookup.get(
              `${unitKey}|${target.kind}|${target.value ?? ""}`
            );
            if (hit) return hit;
          }
        }
      }

      // Last resort: the target is unambiguous across the whole cellar.
      const bucket = targetBuckets.get(`${target.kind}|${target.value ?? ""}`);
      if (bucket && bucket.length === 1) return bucket[0];
      return undefined;
    };

    const existingWines = await tx
      .select({
        id: wines.id,
        producer: wines.producer,
        name: wines.name,
        vintage: wines.vintage,
        color: wines.color,
      })
      .from(wines)
      .where(eq(wines.inventoryId, inventoryId));
    const wineKey = (producer: string, name: string, vintage: number | null) =>
      `${producer.toLowerCase()}|${name.toLowerCase()}|${vintage ?? ""}`;
    const wineByKey = new Map(
      existingWines.map((wine) => [
        wineKey(wine.producer, wine.name, wine.vintage),
        { id: wine.id, color: wine.color },
      ])
    );

    const occupancyRows = await tx
      .select({ slotId: bottles.slotId, total: sql<number>`count(*)::int` })
      .from(bottles)
      .where(
        and(
          eq(bottles.inventoryId, inventoryId),
          eq(bottles.status, "in_stock"),
          isNotNull(bottles.slotId)
        )
      )
      .groupBy(bottles.slotId);
    // Occupancy per slot, including what this import has already placed.
    const occupancy = new Map<string, number>(
      occupancyRows
        .filter((row) => row.slotId !== null)
        .map((row) => [row.slotId as string, Number(row.total)])
    );

    for (const row of mapped) {
      const warnings = [...row.warnings];
      const resolvedCodes: string[] = [];
      let unplaced = 0;

      const lookup = (code: string) => resolveSlot(code);

      // First pass: one bottle per location named in the sheet.
      for (const code of row.locations) {
        if (resolvedCodes.length >= row.quantity) break;
        const slot = lookup(code);
        if (!slot) {
          unknown.set(code, (unknown.get(code) ?? 0) + 1);
          warnings.push(`Location “${code}” is not a slot in this cellar`);
          continue;
        }
        let chosen = slot;
        let used = occupancy.get(chosen.id) ?? 0;
        if (used >= chosen.capacity) {
          // A shelf split into front-to-back positions answers to one name: use a free position.
          const target = slotTargets.get(chosen.id) ?? parseLocation(code);
          const bucket = target
            ? unitBuckets.get(
                `${chosen.storageUnitId}|${target.kind}|${target.value ?? ""}`
              )
            : undefined;
          const free = bucket?.find(
            (candidate) => (occupancy.get(candidate.id) ?? 0) < candidate.capacity
          );
          if (free) {
            chosen = free;
            used = occupancy.get(free.id) ?? 0;
          }
        }
        if (used >= chosen.capacity) {
          warnings.push(`Location “${chosen.displayCode}” is full`);
          continue;
        }
        occupancy.set(chosen.id, used + 1);
        resolvedCodes.push(chosen.displayCode);
      }

      // Second pass: bulk shelves (and their sibling positions) hold the rest.
      if (resolvedCodes.length < row.quantity) {
        for (const displayCode of [...new Set(resolvedCodes)]) {
          const slot = lookup(displayCode);
          if (!slot) continue;
          const slotTarget = slotTargets.get(slot.id) ?? parseLocation(slot.displayCode);
          const bucket = slotTarget
            ? unitBuckets.get(
                `${slot.storageUnitId}|${slotTarget.kind}|${slotTarget.value ?? ""}`
              ) ?? [slot]
            : [slot];

          for (const candidate of bucket) {
            let used = occupancy.get(candidate.id) ?? 0;
            while (resolvedCodes.length < row.quantity && used < candidate.capacity) {
              occupancy.set(candidate.id, used + 1);
              resolvedCodes.push(candidate.displayCode);
              used += 1;
            }
            if (resolvedCodes.length >= row.quantity) break;
          }
          if (resolvedCodes.length >= row.quantity) break;
        }
      }

      unplaced = Math.max(0, row.quantity - resolvedCodes.length);

      if (row.quantity > 0 && resolvedCodes.length < row.quantity) {
        if (!row.rawLocation) {
          warnings.push("No location given — bottle will be unplaced");
        } else if (row.locations.length < row.quantity && resolvedCodes.length === row.locations.length) {
          warnings.push(
            `${row.quantity - resolvedCodes.length} bottle(s) unplaced — fewer locations than bottles`
          );
        }
      }

      const existingWine = wineByKey.get(wineKey(row.producer, row.name, row.vintage));

      result.preview.push({
        row: row.row,
        producer: row.producer,
        name: row.name,
        vintage: row.vintage,
        color: row.color,
        varietal: row.varietal,
        quantity: row.quantity,
        locations: row.locations,
        slotCodes: resolvedCodes,
        unplaced,
        matchedWine: Boolean(existingWine),
        warnings,
      });
      if (existingWine && existingWine.color !== row.color) {
        const message = `“${row.name}” already exists as ${existingWine.color.replace("_", " ")}; this row says ${row.color.replace("_", " ")}`;
        warnings.push(message);
        issues.push({ row: row.row, level: "warning", message });
      }
      for (const warning of warnings) {
        issues.push({ row: row.row, level: "warning", message: warning });
      }

      if (input.dryRun) {
        const key = wineKey(row.producer, row.name, row.vintage);
        if (wineByKey.has(key)) {
          result.matchedWines += 1;
        } else {
          wineByKey.set(key, { id: `preview-${row.row}`, color: row.color });
          result.importedWines += 1;
        }
        if (row.quantity > 0) {
          result.purchasesCreated += 1;
          result.bottlesCreated += row.quantity;
        }
        result.unplacedBottles += unplaced;
        continue;
      }

      await tx.transaction(async (savepoint) => {
        const key = wineKey(row.producer, row.name, row.vintage);
        let wineId = wineByKey.get(key)?.id ?? null;

        if (wineId) {
          result.matchedWines += 1;
        } else {
          const inserted = await savepoint
            .insert(wines)
            .values({
              inventoryId,
              producer: row.producer,
              name: row.name,
              vintage: row.vintage,
              color: row.color,
              varietal: row.varietal,
              country: row.country,
              region: row.region,
              appellation: null,
              drinkFrom: row.drinkFrom,
              drinkBy: row.drinkBy,
            })
            .returning({ id: wines.id });
          wineId = inserted[0]?.id ?? null;
          if (!wineId) throw new Error("Failed to insert wine");
          wineByKey.set(key, { id: wineId, color: row.color });
          result.importedWines += 1;
        }

        if (row.quantity === 0) return;

        const purchaseRows = await savepoint
          .insert(purchases)
          .values({
            inventoryId,
            wineId,
            purchaseDate: row.purchaseDate ?? new Date().toISOString().slice(0, 10),
            pricePerBottle: row.price.toFixed(2),
            quantityBought: row.quantity,
            purchaseLocation: row.store,
          })
          .returning({ id: purchases.id });
        const purchaseId = purchaseRows[0]?.id;
        if (!purchaseId) throw new Error("Failed to record purchase");
        result.purchasesCreated += 1;

        const bottleValues = Array.from({ length: row.quantity }, (_, index) => {
          const code = resolvedCodes[index];
          return {
            inventoryId,
            wineId,
            purchaseId,
            slotId: code ? (resolveSlot(code)?.id ?? null) : null,
            sizeMl: row.sizeMl,
            status: "in_stock" as const,
          };
        });

        const insertedBottles = await savepoint
          .insert(bottles)
          .values(bottleValues)
          .returning({ id: bottles.id });
        result.bottlesCreated += insertedBottles.length;
        result.unplacedBottles += bottleValues.filter((value) => !value.slotId).length;
      });
    }

  });

  result.unknownLocations = [...unknown.entries()]
    .map(([location, count]) => ({ location, count }))
    .sort((a, b) => b.count - a.count);

  return result;
}

export const importInternals = {
  expandLocations,
  splitProducer,
  splitSize,
  mapColor,
  parseLocation,
};
