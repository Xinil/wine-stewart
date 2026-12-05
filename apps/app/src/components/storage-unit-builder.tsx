import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  planStorageSlots,
  type CreateStorageUnitInput,
  type StorageUnitSummary,
  type StorageUnitType,
} from "@wine-stewart/shared";
import { errorMessage } from "../lib/api-client";
import { useCreateStorageUnit, useStorageUnits } from "../lib/queries";
import { theme } from "../theme";
import { StorageUnitEditor } from "./storage-unit-editor";
import { Badge, Banner, Button, Card, Chip, Muted, Row, SectionTitle, TextField } from "./ui";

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

let draftCounter = 0;
const nextDraftId = () => `draft-${(draftCounter += 1)}`;

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

const unitTypeOptions: { value: StorageUnitType; label: string }[] = [
  { value: "grid", label: "Column grid" },
  { value: "shelf_depth", label: "Fridge shelves" },
  { value: "unstructured", label: "Bulk bin" },
];

export function StorageUnitBuilder() {
  const { data: units } = useStorageUnits();
  const createUnit = useCreateStorageUnit();

  const [unitType, setUnitType] = useState<StorageUnitType>("grid");
  const [name, setName] = useState("");
  const [shortPrefix, setShortPrefix] = useState("");
  const [columns, setColumns] = useState<ColumnDraft[]>([{ id: nextDraftId(), label: "A", rows: "6" }]);
  const [shelves, setShelves] = useState<ShelfDraft[]>([
    { id: nextDraftId(), label: "S1", mode: "depth", size: "4" },
  ]);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingUnit, setEditingUnit] = useState<StorageUnitSummary | null>(null);

  const existingCodes = useMemo(
    () => (units ?? []).flatMap((unit) => unit.slots.map((slot) => slot.displayCode)),
    [units]
  );

  const input = useMemo<CreateStorageUnitInput | null>(() => {
    const trimmedName = name.trim();
    if (!trimmedName) return null;

    if (unitType === "grid") {
      const gridColumns = columns
        .filter((column) => column.label.trim())
        .map((column) => ({
          columnLabel: column.label.trim(),
          rowCount: clampInt(column.rows, 1, 200, 1),
        }));
      if (gridColumns.length === 0) return null;
      return { name: trimmedName, shortPrefix: shortPrefix.trim(), unitType: "grid", gridColumns };
    }

    const parsedShelves = shelves
      .filter((shelf) => shelf.label.trim())
      .map((shelf) =>
        shelf.mode === "depth"
          ? { shelfLabel: shelf.label.trim(), positions: clampInt(shelf.size, 1, 50, 4) }
          : { shelfLabel: shelf.label.trim(), bulkCapacity: clampInt(shelf.size, 1, 200, 12) }
      );
    if (parsedShelves.length === 0) return null;
    return {
      name: trimmedName,
      shortPrefix: shortPrefix.trim(),
      unitType,
      shelves: parsedShelves,
    };
  }, [columns, name, shelves, shortPrefix, unitType]);

  const preview = useMemo(
    () => (input ? planStorageSlots(input, existingCodes) : []),
    [existingCodes, input]
  );

  const autoPrefixed = Boolean(
    input &&
      !input.shortPrefix &&
      preview.some((slot) =>
        slot.displayCode.toLowerCase().startsWith(`${input.name.toLowerCase()} `)
      )
  );

  const submit = () => {
    if (!input) return;
    setError(null);
    setSuccess(null);
    createUnit.mutate(input, {
      onSuccess: (unit) => {
        setSuccess(
          `Created “${unit.name}” with ${unit.slots.length} slot${unit.slots.length === 1 ? "" : "s"}.`
        );
        setName("");
        setShortPrefix("");
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <Card title="Storage unit builder">
      <Muted>
        Codes are generated for you. Leave the prefix blank for clean codes like “K 3”, or set one
        (Main, Fridge) when two units would otherwise collide.
      </Muted>

      <Row>
        {unitTypeOptions.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            selected={unitType === option.value}
            onPress={() => setUnitType(option.value)}
          />
        ))}
      </Row>

      <TextField
        label="Unit name"
        value={name}
        onChangeText={setName}
        placeholder="Main Cellar"
        autoCapitalize="words"
      />
      <TextField
        label="Short prefix"
        value={shortPrefix}
        onChangeText={setShortPrefix}
        placeholder="Blank for clean codes"
        autoCapitalize="characters"
        hint="Applied to every code in this unit, e.g. “Fridge S1-P1”."
      />

      {unitType === "grid" ? (
        <View style={styles.editor}>
          <SectionTitle>Columns</SectionTitle>
          {columns.map((column) => (
            <Row key={column.id} gap={theme.space.sm}>
              <TextField
                label="Label"
                value={column.label}
                onChangeText={(value) =>
                  setColumns((current) =>
                    current.map((entry) => (entry.id === column.id ? { ...entry, label: value } : entry))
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
                    current.map((entry) => (entry.id === column.id ? { ...entry, rows: value } : entry))
                  )
                }
                keyboardType="number-pad"
                style={styles.narrow}
              />
              <Button
                label="Remove"
                variant="ghost"
                onPress={() => setColumns((current) => current.filter((entry) => entry.id !== column.id))}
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
                      current.map((entry) => (entry.id === shelf.id ? { ...entry, label: value } : entry))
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
                      current.map((entry) => (entry.id === shelf.id ? { ...entry, size: value } : entry))
                    )
                  }
                  keyboardType="number-pad"
                  style={styles.narrow}
                />
                <Button
                  label="Remove"
                  variant="ghost"
                  onPress={() => setShelves((current) => current.filter((entry) => entry.id !== shelf.id))}
                  disabled={shelves.length === 1}
                />
              </Row>
              <Row>
                <Chip
                  label="Front-to-back"
                  selected={shelf.mode === "depth"}
                  onPress={() =>
                    setShelves((current) =>
                      current.map((entry) => (entry.id === shelf.id ? { ...entry, mode: "depth" } : entry))
                    )
                  }
                />
                <Chip
                  label="Bulk shelf"
                  selected={shelf.mode === "bulk"}
                  onPress={() =>
                    setShelves((current) =>
                      current.map((entry) => (entry.id === shelf.id ? { ...entry, mode: "bulk" } : entry))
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
        <SectionTitle>Live preview</SectionTitle>
        {preview.length === 0 ? (
          <Muted>Name the unit and add at least one column or shelf to preview codes.</Muted>
        ) : (
          <>
            <Row gap={6}>
              {preview.slice(0, 30).map((slot) => (
                <Badge key={slot.displayCode} label={slot.displayCode} />
              ))}
              {preview.length > 30 ? <Badge label={`+${preview.length - 30} more`} /> : null}
            </Row>
            <Muted>
              {preview.length} slot{preview.length === 1 ? "" : "s"} will be created.
              {autoPrefixed ? " Codes are auto-prefixed to stay unique in this cellar." : ""}
            </Muted>
          </>
        )}
      </View>

      {error ? <Banner message={error} /> : null}
      {success ? <Banner message={success} tone="info" /> : null}

      <Button
        label={createUnit.isPending ? "Creating…" : "Create storage unit"}
        onPress={submit}
        loading={createUnit.isPending}
        disabled={!input}
      />

      {units && units.length > 0 ? (
        <View style={styles.existing}>
          <SectionTitle>Existing Storage Units</SectionTitle>
          {units.map((unit) => {
            const filled = unit.slots.reduce((total, slot) => total + slot.inStockCount, 0);
            const capacity = unit.slots.reduce((total, slot) => total + slot.capacity, 0);
            return (
              <View key={unit.id} style={styles.existingRow}>
                <View style={styles.existingText}>
                  <Text style={styles.existingName}>{unit.name}</Text>
                  <Muted>
                    {unit.unitType.replace("_", " ")} · {unit.slots.length} slot
                    {unit.slots.length === 1 ? "" : "s"} · {filled}/{capacity} filled
                    {unit.shortPrefix ? ` · prefix “${unit.shortPrefix}”` : ""}
                  </Muted>
                </View>
                <Button label="Edit" variant="secondary" onPress={() => setEditingUnit(unit)} />
              </View>
            );
          })}
          <Muted>
            Editing regenerates the unit’s codes. Removing locations is destructive — bottles in them
            move to Unplaced, and the app asks you to confirm first.
          </Muted>
        </View>
      ) : null}

      {editingUnit ? (
        <StorageUnitEditor
          unit={editingUnit}
          otherCodes={(units ?? [])
            .filter((unit) => unit.id !== editingUnit.id)
            .flatMap((unit) => unit.slots.map((slot) => slot.displayCode))}
          onClose={() => setEditingUnit(null)}
          onSaved={(message) => {
            setEditingUnit(null);
            setError(null);
            setSuccess(message);
          }}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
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
  existing: { gap: theme.space.xs },
  existingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
    width: "100%",
  },
  existingText: { flexShrink: 1, gap: 2 },
  existingName: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600" },
});
