import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import {
  planStorageSlots,
  type CreateStorageUnitInput,
  type StorageUnitSummary,
  type UpdateStorageUnitInput,
} from "@wine-stewart/shared";
import { ApiClientError, errorMessage } from "../lib/api-client";
import { useUpdateStorageUnit } from "../lib/queries";
import { theme } from "../theme";
import { Badge, Banner, Button, Chip, ModalCard, Muted, Row, SectionTitle, TextField } from "./ui";

interface ColumnDraft {
  id: string;
  label: string;
  rows: string;
}

interface ShelfDraft {
  id: string;
  label: string;
  mode: "depth" | "bulk";
  size: string;
}

interface DestructiveDetails {
  bottles: number;
  slots: { displayCode: string; reason: "removed" | "capacity"; bottles: number }[];
}

let draftCounter = 0;
const nextDraftId = () => `edit-${(draftCounter += 1)}`;

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function coordinateKey(value: {
  coordPrimary: string;
  coordSecondary: number | null;
  depthPosition: number | null;
}): string {
  return `${value.coordPrimary}|${value.coordSecondary ?? ""}|${value.depthPosition ?? ""}`;
}

function destructiveDetailsFrom(error: unknown): DestructiveDetails | null {
  if (!(error instanceof ApiClientError) || error.code !== "SLOT_REMOVAL_UNPLACES_BOTTLES") {
    return null;
  }
  const details = error.details as Partial<DestructiveDetails> | undefined;
  if (!details || !Array.isArray(details.slots)) return null;
  return { bottles: Number(details.bottles ?? 0), slots: details.slots };
}

export function StorageUnitEditor({
  unit,
  otherCodes,
  onClose,
  onSaved,
}: {
  unit: StorageUnitSummary;
  otherCodes: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const updateUnit = useUpdateStorageUnit(unit.id);

  const [name, setName] = useState(unit.name);
  const [shortPrefix, setShortPrefix] = useState(unit.shortPrefix);
  const [columns, setColumns] = useState<ColumnDraft[]>(() =>
    unit.gridColumns.length > 0
      ? unit.gridColumns.map((column) => ({
          id: nextDraftId(),
          label: column.columnLabel,
          rows: String(column.rowCount),
        }))
      : [{ id: nextDraftId(), label: "A", rows: "6" }]
  );
  const [shelves, setShelves] = useState<ShelfDraft[]>(() =>
    unit.shelves.length > 0
      ? unit.shelves.map((shelf) => ({
          id: nextDraftId(),
          label: shelf.shelfLabel,
          mode: shelf.bulkCapacity ? "bulk" : "depth",
          size: String(shelf.bulkCapacity ?? shelf.positions ?? 4),
        }))
      : [{ id: nextDraftId(), label: "S1", mode: "depth", size: "4" }]
  );
  const [error, setError] = useState<string | null>(null);
  const [destructive, setDestructive] = useState<DestructiveDetails | null>(null);

  const input = useMemo<Omit<UpdateStorageUnitInput, "confirmDestructive"> | null>(() => {
    const trimmedName = name.trim();
    if (!trimmedName) return null;

    if (unit.unitType === "grid") {
      const gridColumns = columns
        .filter((column) => column.label.trim())
        .map((column) => ({
          columnLabel: column.label.trim(),
          rowCount: clampInt(column.rows, 1, 200, 1),
        }));
      if (gridColumns.length === 0) return null;
      return { name: trimmedName, shortPrefix: shortPrefix.trim(), gridColumns };
    }

    const parsedShelves = shelves
      .filter((shelf) => shelf.label.trim())
      .map((shelf) =>
        shelf.mode === "depth"
          ? { shelfLabel: shelf.label.trim(), positions: clampInt(shelf.size, 1, 50, 4) }
          : { shelfLabel: shelf.label.trim(), bulkCapacity: clampInt(shelf.size, 1, 200, 12) }
      );
    if (parsedShelves.length === 0) return null;
    return { name: trimmedName, shortPrefix: shortPrefix.trim(), shelves: parsedShelves };
  }, [columns, name, shelves, shortPrefix, unit.unitType]);

  const plan = useMemo(() => {
    if (!input) return [];
    const planInput: CreateStorageUnitInput = { ...input, unitType: unit.unitType };
    return planStorageSlots(planInput, otherCodes);
  }, [input, otherCodes, unit.unitType]);

  const diff = useMemo(() => {
    const currentByKey = new Map(unit.slots.map((slot) => [coordinateKey(slot), slot]));
    const plannedByKey = new Map(plan.map((slot) => [coordinateKey(slot), slot]));

    const removed = unit.slots.filter((slot) => !plannedByKey.has(coordinateKey(slot)));
    const added = plan.filter((slot) => !currentByKey.has(coordinateKey(slot)));
    const overflow = plan.reduce((total, slot) => {
      const current = currentByKey.get(coordinateKey(slot));
      if (!current) return total;
      return total + Math.max(0, current.inStockCount - slot.capacity);
    }, 0);

    const unplaced = removed.reduce((total, slot) => total + slot.inStockCount, 0) + overflow;
    return { added: added.length, removed: removed.length, unplaced };
  }, [plan, unit.slots]);

  const submit = (confirmDestructive: boolean) => {
    if (!input) return;
    setError(null);
    updateUnit.mutate(
      { ...input, confirmDestructive },
      {
        onSuccess: (result) => {
          const { added, removed, unplacedBottles } = result.changes;
          const parts = [`${added} added`, `${removed} removed`];
          if (unplacedBottles > 0) {
            parts.push(
              `${unplacedBottles} bottle${unplacedBottles === 1 ? "" : "s"} moved to Unplaced`
            );
          }
          onSaved(`Saved “${result.unit.name}” — ${parts.join(", ")}.`);
        },
        onError: (err) => {
          const details = destructiveDetailsFrom(err);
          if (details) {
            setDestructive(details);
            return;
          }
          setError(errorMessage(err));
        },
      }
    );
  };

  const unitLabel =
    unit.unitType === "grid"
      ? "column grid"
      : unit.unitType === "shelf_depth"
        ? "fridge shelves"
        : "bulk bin";

  return (
    <ModalCard visible title={`Edit “${unit.name}”`} onClose={onClose}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Muted>
          Editing this {unitLabel} regenerates its codes. Slots you remove — or shrink below their
          current occupancy — are destructive: any bottles in them are moved to Unplaced.
        </Muted>

        <TextField label="Unit name" value={name} onChangeText={setName} autoCapitalize="words" />
        <TextField
          label="Short prefix"
          value={shortPrefix}
          onChangeText={setShortPrefix}
          placeholder="Blank for clean codes"
          autoCapitalize="characters"
          hint="Changing this re-labels every slot but keeps bottles in place."
        />

        {unit.unitType === "grid" ? (
          <View style={styles.editor}>
            <SectionTitle>Columns</SectionTitle>
            {columns.map((column) => (
              <Row key={column.id} gap={theme.space.sm}>
                <TextField
                  label="Label"
                  value={column.label}
                  onChangeText={(value) =>
                    setColumns((current) =>
                      current.map((entry) =>
                        entry.id === column.id ? { ...entry, label: value } : entry
                      )
                    )
                  }
                  autoCapitalize="characters"
                  style={styles.flex}
                />
                <TextField
                  label="Rows"
                  value={column.rows}
                  onChangeText={(value) =>
                    setColumns((current) =>
                      current.map((entry) =>
                        entry.id === column.id ? { ...entry, rows: value } : entry
                      )
                    )
                  }
                  keyboardType="number-pad"
                  style={styles.narrow}
                />
                <Button
                  label="Remove"
                  variant="ghost"
                  onPress={() =>
                    setColumns((current) => current.filter((entry) => entry.id !== column.id))
                  }
                  disabled={columns.length === 1}
                />
              </Row>
            ))}
            <Button
              label="Add column"
              variant="secondary"
              onPress={() =>
                setColumns((current) => [...current, { id: nextDraftId(), label: "", rows: "6" }])
              }
            />
          </View>
        ) : (
          <View style={styles.editor}>
            <SectionTitle>Shelves</SectionTitle>
            {shelves.map((shelf) => (
              <View key={shelf.id} style={styles.shelfRow}>
                <Row gap={theme.space.sm}>
                  <TextField
                    label="Shelf"
                    value={shelf.label}
                    onChangeText={(value) =>
                      setShelves((current) =>
                        current.map((entry) =>
                          entry.id === shelf.id ? { ...entry, label: value } : entry
                        )
                      )
                    }
                    autoCapitalize="characters"
                    style={styles.flex}
                  />
                  <TextField
                    label={shelf.mode === "depth" ? "Depth (1-4)" : "Capacity"}
                    value={shelf.size}
                    onChangeText={(value) =>
                      setShelves((current) =>
                        current.map((entry) =>
                          entry.id === shelf.id ? { ...entry, size: value } : entry
                        )
                      )
                    }
                    keyboardType="number-pad"
                    style={styles.narrow}
                  />
                  <Button
                    label="Remove"
                    variant="ghost"
                    onPress={() =>
                      setShelves((current) => current.filter((entry) => entry.id !== shelf.id))
                    }
                    disabled={shelves.length === 1}
                  />
                </Row>
                <Row>
                  <Chip
                    label="Front-to-back"
                    selected={shelf.mode === "depth"}
                    onPress={() =>
                      setShelves((current) =>
                        current.map((entry) =>
                          entry.id === shelf.id ? { ...entry, mode: "depth" } : entry
                        )
                      )
                    }
                  />
                  <Chip
                    label="Bulk shelf"
                    selected={shelf.mode === "bulk"}
                    onPress={() =>
                      setShelves((current) =>
                        current.map((entry) =>
                          entry.id === shelf.id ? { ...entry, mode: "bulk" } : entry
                        )
                      )
                    }
                  />
                </Row>
              </View>
            ))}
            <Button
              label="Add shelf"
              variant="secondary"
              onPress={() =>
                setShelves((current) => [
                  ...current,
                  { id: nextDraftId(), label: "", mode: "depth", size: "4" },
                ])
              }
            />
          </View>
        )}

        <View style={styles.preview}>
          <SectionTitle>After saving</SectionTitle>
          {plan.length === 0 ? (
            <Muted>Name the unit and keep at least one column or shelf.</Muted>
          ) : (
            <>
              <Row gap={6}>
                {plan.slice(0, 24).map((slot) => (
                  <Badge key={slot.displayCode} label={slot.displayCode} />
                ))}
                {plan.length > 24 ? <Badge label={`+${plan.length - 24} more`} /> : null}
              </Row>
              <Muted>
                {plan.length} slot{plan.length === 1 ? "" : "s"} · {diff.added} new · {diff.removed}{" "}
                removed
                {diff.unplaced > 0
                  ? ` · ${diff.unplaced} bottle${diff.unplaced === 1 ? "" : "s"} will be unplaced`
                  : ""}
              </Muted>
            </>
          )}
        </View>

        {destructive ? (
          <View style={styles.danger}>
            <Text style={styles.dangerTitle}>This removes occupied locations</Text>
            <Muted>
              {destructive.bottles} bottle{destructive.bottles === 1 ? "" : "s"} would be moved to
              Unplaced:
            </Muted>
            {destructive.slots.map((slot) => (
              <Text key={`${slot.displayCode}-${slot.reason}`} style={styles.dangerLine}>
                {slot.displayCode} — {slot.reason === "removed" ? "removed" : "capacity reduced"},{" "}
                {slot.bottles} bottle{slot.bottles === 1 ? "" : "s"}
              </Text>
            ))}
            <Row gap={theme.space.sm} style={styles.dangerActions}>
              <Button label="Keep the bottles" variant="secondary" onPress={() => setDestructive(null)} />
              <Button
                label={`Save and unplace ${destructive.bottles}`}
                variant="danger"
                loading={updateUnit.isPending}
                onPress={() => {
                  setDestructive(null);
                  submit(true);
                }}
              />
            </Row>
          </View>
        ) : null}

        {error ? <Banner message={error} /> : null}

        {!destructive ? (
          <Row gap={theme.space.sm}>
            <Button
              label={updateUnit.isPending ? "Saving…" : "Save changes"}
              loading={updateUnit.isPending}
              disabled={!input}
              onPress={() => submit(false)}
            />
            <Button label="Cancel" variant="ghost" onPress={onClose} />
          </Row>
        ) : null}
      </ScrollView>
    </ModalCard>
  );
}

const styles = StyleSheet.create({
  body: { gap: theme.space.sm, paddingBottom: theme.space.md },
  editor: { gap: theme.space.sm },
  shelfRow: { gap: theme.space.xs, paddingBottom: theme.space.sm },
  flex: { flexGrow: 1, flexBasis: 160 },
  narrow: { width: 96 },
  preview: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.md,
    gap: theme.space.sm,
  },
  danger: {
    borderWidth: 1,
    borderColor: theme.colors.danger,
    borderRadius: theme.radius.md,
    padding: theme.space.md,
    gap: theme.space.xs,
  },
  dangerTitle: { color: theme.colors.danger, fontSize: theme.font.sm, fontWeight: "700" },
  dangerLine: { color: theme.colors.text, fontSize: theme.font.xs },
  dangerActions: { marginTop: theme.space.xs },
});
