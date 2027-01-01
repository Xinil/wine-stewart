import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { DEFAULT_COUNTRY } from "@wine-stewart/shared";
import type {
  AddPurchaseAndBottlesInput,
  RemovalReason,
  WineColor,
  WineListItem,
} from "@wine-stewart/shared";
import { errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatMoney, formatRating, wineLabel } from "../lib/format";
import { useAddBottles, useScanLabel, useStorageUnits, useWines } from "../lib/queries";
import { pickLabelImage, type PickedLabelImage } from "../lib/label-image";
import { COLOR_OPTIONS, recentWines, searchWines } from "../lib/wine-filters";
import { CountryField } from "./country-field";
import { SuggestField } from "./suggest-field";
import { DateField } from "./date-field";
import { useIsDesktop } from "../lib/use-responsive";
import { modalPanelHeight, theme } from "../theme";
import {
  Badge,
  Banner,
  Body,
  Button,
  Chip,
  Muted,
  Row,
  SectionTitle,
  TextField,
} from "./ui";

type Mode = "existing" | "new";

const today = () => new Date().toISOString().slice(0, 10);

export function QuickAddModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isDesktop = useIsDesktop();
  const router = useRouter();
  const { activeMembership } = useAuth();
  const winesQuery = useWines();
  const unitsQuery = useStorageUnits();
  const addBottles = useAddBottles();

  const [mode, setMode] = useState<Mode>("existing");
  const [search, setSearch] = useState("");
  const [selectedWineId, setSelectedWineId] = useState<string | null>(null);

  const [producer, setProducer] = useState("");
  const [name, setName] = useState("");
  const [vintage, setVintage] = useState("");
  const [color, setColor] = useState<WineColor>("red");
  const [varietal, setVarietal] = useState("");
  const [region, setRegion] = useState("");
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [drinkFrom, setDrinkFrom] = useState("");
  const [drinkBy, setDrinkBy] = useState("");

  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [purchaseDate, setPurchaseDate] = useState(today());
  const [location, setLocation] = useState("");
  const [status, setStatus] = useState<"in_stock" | "ordered">("in_stock");
  const [slots, setSlots] = useState<string[]>([]);
  const [slotFilter, setSlotFilter] = useState("");
  const [drankNow, setDrankNow] = useState(false);
  const [removalReason, setRemovalReason] = useState<RemovalReason>("drank");
  const [rating, setRating] = useState<number | null>(null);
  const [tastingNotes, setTastingNotes] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [labelImage, setLabelImage] = useState<PickedLabelImage | null>(null);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const scan = useScanLabel();

  useEffect(() => {
    if (!visible) return;
    setMode("existing");
    setSearch("");
    setSelectedWineId(null);
    setProducer("");
    setName("");
    setVintage("");
    setColor("red");
    setVarietal("");
    setRegion("");
    setCountry(DEFAULT_COUNTRY);
    setDrinkFrom("");
    setDrinkBy("");
    setPrice("");
    setQuantity("1");
    setPurchaseDate(today());
    setLocation("");
    setStatus("in_stock");
    setSlots([]);
    setSlotFilter("");
    setDrankNow(false);
    setRemovalReason("drank");
    setRating(null);
    setTastingNotes("");
    setError(null);
    setSuccess(null);
    setLabelImage(null);
    setScanNote(null);
    setScanning(false);
  }, [visible]);

  const wines = winesQuery.data ?? [];

  const producerOptions = useMemo(
    () => Array.from(new Set(wines.map((wine) => wine.producer).filter(Boolean))),
    [wines]
  );
  const varietalOptions = useMemo(
    () => Array.from(new Set(wines.map((wine) => wine.varietal).filter(Boolean))),
    [wines]
  );
  const selectedWine = wines.find((wine) => wine.id === selectedWineId) ?? null;
  // Three suggestions on open, more once the user types.
  const results = useMemo(
    () => (search.trim() ? searchWines(wines, search, 6) : recentWines(wines, 3)),
    [wines, search]
  );

  const openSlots = useMemo(
    () =>
      (unitsQuery.data ?? []).flatMap((unit) =>
        unit.slots
          .filter((slot) => slot.inStockCount < slot.capacity)
          .map((slot) => ({
            ...slot,
            unitName: unit.name,
            remaining: slot.capacity - slot.inStockCount,
          }))
      ),
    [unitsQuery.data]
  );

  const filteredSlots = useMemo(() => {
    const needle = slotFilter.trim().toLowerCase().replace(/\s+/g, "");
    if (!needle) return openSlots;
    return openSlots.filter((slot) =>
      slot.displayCode.toLowerCase().replace(/\s+/g, "").includes(needle)
    );
  }, [openSlots, slotFilter]);

  const SLOT_PREVIEW_LIMIT = 12;
  const visibleSlots = slotFilter.trim()
    ? filteredSlots
    : filteredSlots.slice(0, SLOT_PREVIEW_LIMIT);
  const hiddenSlotCount = filteredSlots.length - visibleSlots.length;

  const quantityNumber = Number.parseInt(quantity, 10);
  const priceNumber = price.trim() ? Number.parseFloat(price) : 0;
  const qty = Number.isFinite(quantityNumber) ? Math.max(0, quantityNumber) : 0;

  const selectedCounts = useMemo(() => {
    const counts = new Map<string, number>();
    slots.forEach((code) => counts.set(code, (counts.get(code) ?? 0) + 1));
    return counts;
  }, [slots]);

  const toggleSlot = (code: string, remaining: number) => {
    setSuccess(null);
    const used = selectedCounts.get(code) ?? 0;
    if (used > 0) {
      setSlots((current) => {
        const index = current.lastIndexOf(code);
        return index === -1 ? current : [...current.slice(0, index), ...current.slice(index + 1)];
      });
      return;
    }
    if (slots.length >= qty || used >= remaining) return;
    setSlots((current) => [...current, code]);
  };

  useEffect(() => {
    setSlots((current) => (current.length > qty ? current.slice(0, qty) : current));
  }, [qty]);

  const newWineValid =
    producer.trim().length > 0 && name.trim().length > 0 && varietal.trim().length > 0;
  const canSubmit =
    Number.isFinite(priceNumber) &&
    priceNumber >= 0 &&
    qty >= 1 &&
    (mode === "existing" ? Boolean(selectedWineId) : newWineValid);

  const scanLabel = async (capture: boolean) => {
    setError(null);
    setSuccess(null);

    // The picker itself never spins: cancelling simply returns to the form.
    const picked = await pickLabelImage({ capture });
    if (!picked) return;

    setLabelImage(picked);
    setScanning(true);
    try {
      const result = await scan.mutateAsync({ dataBase64: picked.dataBase64, mime: picked.mime });
      const fields = result.fields;

      if (fields.producer) setProducer(fields.producer);
      if (fields.name) setName(fields.name);
      if (fields.vintage) setVintage(String(fields.vintage));
      if (fields.color) setColor(fields.color);
      if (fields.varietal) setVarietal(fields.varietal);
      if (fields.country) setCountry(fields.country);
      if (fields.region) setRegion(fields.region);

      if (result.match) {
        setMode("existing");
        setSelectedWineId(result.match.id);
        setScanNote(
          `Looks like ${wineLabel(result.match.producer, result.match.name)} — already in your cellar (${result.match.inStockCount} in stock).`
        );
      } else {
        setMode("new");
        setScanNote("Filled from the label photo — check the fields, then add.");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setScanning(false);
    }
  };

  const submit = () => {
    setError(null);
    setSuccess(null);

    const base = {
      pricePerBottle: priceNumber,
      quantityBought: qty,
      purchaseDate: purchaseDate || undefined,
      purchaseLocation: location.trim() || undefined,
      status,
      sizeMl: 750,
      slotDisplayCodes: status === "in_stock" && !drankNow ? slots : [],
      ...(labelImage ? { labelImage: { dataBase64: labelImage.dataBase64, mime: labelImage.mime } } : {}),
      ...(drankNow
        ? {
            consumeNow: {
              removalReason,
              ...(tastingNotes.trim() ? { occasionNote: tastingNotes.trim() } : {}),
              ...(rating ? { review: { rating, description: tastingNotes.trim() } } : {}),
            },
          }
        : {}),
    };

    const payload: AddPurchaseAndBottlesInput =
      mode === "existing"
        ? { ...base, wineId: selectedWineId ?? undefined }
        : {
            ...base,
            newWine: {
              producer: producer.trim(),
              name: name.trim(),
              vintage: vintage.trim() ? Number.parseInt(vintage, 10) : null,
              color,
              varietal: varietal.trim(),
              country: country.trim() || null,
              region: region.trim() || null,
              appellation: null,
              drinkFrom: drinkFrom.trim() || null,
              drinkBy: drinkBy.trim() || null,
            },
          };

    addBottles.mutate(payload, {
      onSuccess: (data) => {
        const unplaced = data.unplacedCount;
        const label = wineLabel(data.wine.producer, data.wine.name);
        setSuccess(
          drankNow
            ? `Logged ${data.bottles.length} bottle${data.bottles.length === 1 ? "" : "s"} of ${label} as ${removalReason}.`
            : `Added ${data.bottles.length} bottle${data.bottles.length === 1 ? "" : "s"} of ${label}` +
                (unplaced > 0 ? ` — ${unplaced} left unplaced.` : ".")
        );
        setPrice("");
        setQuantity("1");
        setSlots([]);
        setRating(null);
        setTastingNotes("");
        setDrankNow(false);
        setRemovalReason("drank");
        setSelectedWineId(null);
        setLabelImage(null);
        setScanNote(null);
        setProducer("");
        setName("");
        setVarietal("");
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { width: windowWidth, height: windowHeight }]}>
        <View
          testID="quick-add-panel"
          style={[
            styles.panel,
            isDesktop ? styles.panelDesktop : styles.panelMobile,
            isDesktop ? null : { height: modalPanelHeight(windowHeight) },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              <SectionTitle>{activeMembership?.inventoryName ?? "Cellar"}</SectionTitle>
              <Text style={styles.title}>Add wine</Text>
            </View>
            <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {Platform.OS === "web" ? (
              <View style={styles.scanBlock}>
                <Row gap={theme.space.sm} style={styles.scanRow}>
                  <Button
                    label="Take photo"
                    variant="secondary"
                    testID="scan-label-button"
                    onPress={() => void scanLabel(true)}
                  />
                  <Button
                    label="Choose photo"
                    variant="secondary"
                    testID="choose-label-photo"
                    onPress={() => void scanLabel(false)}
                  />
                  {scanning ? <ActivityIndicator color={theme.colors.accent} /> : null}
                  {labelImage ? (
                    <Image
                      source={{ uri: labelImage.dataUrl }}
                      style={styles.scanPreview}
                      accessibilityLabel="Label preview"
                    />
                  ) : null}
                  {labelImage ? (
                    <Button
                      label="Remove photo"
                      variant="ghost"
                      testID="remove-label-photo"
                      onPress={() => {
                        setLabelImage(null);
                        setScanNote(null);
                      }}
                    />
                  ) : null}
                </Row>
                {scanNote ? <Banner message={scanNote} tone="info" /> : null}
              </View>
            ) : null}

            <Row gap={6}>
              <Chip
                label="Existing wine"
                selected={mode === "existing"}
                onPress={() => setMode("existing")}
              />
              <Chip label="New wine" selected={mode === "new"} onPress={() => setMode("new")} />
            </Row>

            {mode === "existing" ? (
              <View style={styles.group}>
                <TextField
                  label="Find a wine"
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Producer, wine or varietal"
                  autoCapitalize="none"
                  autoCorrect={false}
                  clearable
                  clearLabel="Clear wine search"
                />
                {selectedWine ? (
                  <View style={styles.selected}>
                    <View style={styles.selectedText}>
                      <Body style={styles.selectedName}>
                        {wineLabel(selectedWine.producer, selectedWine.name)}
                      </Body>
                      <Muted>
                        {[selectedWine.vintage, selectedWine.varietal].filter(Boolean).join(" · ")} ·{" "}
                        {selectedWine.inStockCount} in stock
                      </Muted>
                    </View>
                    <Button
                      label="Change"
                      variant="ghost"
                      onPress={() => {
                        setSelectedWineId(null);
                        setSearch("");
                      }}
                    />
                  </View>
                ) : wines.length === 0 ? (
                  <Muted>No wines yet — switch to “New wine” to add the first one.</Muted>
                ) : results.length === 0 ? (
                  <Muted>No wine matches “{search}”. Switch to “New wine” to create it.</Muted>
                ) : (
                  results.map((wine) => (
                    <WineResult
                      key={wine.id}
                      wine={wine}
                      onPress={() => {
                        setSelectedWineId(wine.id);
                        setSuccess(null);
                      }}
                    />
                  ))
                )}
              </View>
            ) : (
              <View style={styles.group}>
                <SuggestField
                  label="Producer"
                  value={producer}
                  onChangeText={setProducer}
                  options={producerOptions}
                  placeholder="Chateau Test"
                  testID="producer-field"
                />
                <TextField label="Wine name" value={name} onChangeText={setName} placeholder="Reserve Rouge" />
                <Row gap={theme.space.sm}>
                  <TextField
                    label="Vintage"
                    value={vintage}
                    onChangeText={setVintage}
                    placeholder="2019"
                    keyboardType="number-pad"
                    style={styles.narrow}
                  />
                  <SuggestField
                    label="Varietal"
                    value={varietal}
                    onChangeText={setVarietal}
                    options={varietalOptions}
                    placeholder="Cabernet Sauvignon"
                    style={styles.flex}
                    testID="varietal-field"
                  />
                </Row>
                <View style={styles.group}>
                  <SectionTitle>Colour</SectionTitle>
                  <Row gap={6}>
                    {COLOR_OPTIONS.map((option) => (
                      <Chip
                        key={option.value}
                        label={option.label}
                        selected={color === option.value}
                        onPress={() => setColor(option.value)}
                      />
                    ))}
                  </Row>
                </View>
                <Row gap={theme.space.sm}>
                  <TextField label="Region" value={region} onChangeText={setRegion} style={styles.flex} />
                  <CountryField value={country} onChange={setCountry} />
                </Row>
                <Row gap={theme.space.sm}>
                  <DateField
                    label="Drink from"
                    value={drinkFrom}
                    onChange={setDrinkFrom}
                    placeholder="YYYY-MM-DD"
                    style={styles.flex}
                  />
                  <DateField
                    label="Drink by"
                    value={drinkBy}
                    onChange={setDrinkBy}
                    placeholder="YYYY-MM-DD"
                    hint="A full date makes “drink by” meaningful."
                    style={styles.flex}
                  />
                </Row>
              </View>
            )}

            <SectionTitle>Purchase</SectionTitle>
            <Row gap={theme.space.sm}>
              <TextField
                label="Price / bottle"
                value={price}
                onChangeText={setPrice}
                keyboardType="decimal-pad"
                placeholder="40.00"
                style={styles.flex}
              />
              <TextField
                label="Quantity"
                value={quantity}
                onChangeText={setQuantity}
                keyboardType="number-pad"
                style={styles.narrow}
              />
            </Row>
            <Row gap={theme.space.sm}>
              <DateField
                label="Purchase date"
                value={purchaseDate}
                onChange={setPurchaseDate}
                style={styles.flex}
              />
              <TextField
                label="Store"
                value={location}
                onChangeText={setLocation}
                placeholder="Optional"
                style={styles.flex}
              />
            </Row>

            <View style={styles.group}>
              <SectionTitle>Status</SectionTitle>
              <Row gap={6}>
                <Chip
                  label="In stock"
                  selected={status === "in_stock" && !drankNow}
                  onPress={() => {
                    setStatus("in_stock");
                    setDrankNow(false);
                  }}
                />
                <Chip
                  label="Ordered"
                  selected={status === "ordered"}
                  onPress={() => {
                    setStatus("ordered");
                    setDrankNow(false);
                    setSlots([]);
                  }}
                />
                <Chip
                  label="Drank it"
                  selected={drankNow}
                  onPress={() => {
                    setStatus("in_stock");
                    setDrankNow(true);
                    setSlots([]);
                  }}
                />
              </Row>
              {drankNow ? (
                <Muted>
                  Straight from the shop to the glass — recorded as a consumed bottle, no slot needed.
                </Muted>
              ) : null}
            </View>

            {drankNow ? (
              <View style={styles.group}>
                <SectionTitle>How was it?</SectionTitle>
                <Row gap={6}>
                  {(["drank", "gifted", "flawed", "other"] as RemovalReason[]).map((reason) => (
                    <Chip
                      key={reason}
                      label={reason.charAt(0).toUpperCase() + reason.slice(1)}
                      selected={removalReason === reason}
                      onPress={() => setRemovalReason(reason)}
                    />
                  ))}
                </Row>
                <SectionTitle>Rating (optional)</SectionTitle>
                <Row gap={4}>
                  {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
                    <Chip
                      key={value}
                      label={String(value)}
                      selected={rating === value}
                      onPress={() => setRating(rating === value ? null : value)}
                    />
                  ))}
                </Row>
                <TextField
                  label="Tasting notes"
                  value={tastingNotes}
                  onChangeText={setTastingNotes}
                  placeholder="What stood out?"
                  multiline
                  style={styles.notes}
                />
              </View>
            ) : null}

            {status === "in_stock" && !drankNow ? (
              <View style={styles.group}>
                <SectionTitle>Assign slots ({slots.length}/{qty})</SectionTitle>
                <Muted>
                  {qty > slots.length
                    ? `${qty - slots.length} bottle${qty - slots.length === 1 ? "" : "s"} will stay unplaced.`
                    : "Every bottle has a slot."}
                </Muted>
                {openSlots.length === 0 ? (
                  <Muted>No free capacity left. Create or widen a storage unit first.</Muted>
                ) : slots.length >= qty && qty > 0 ? (
                  // Every bottle has a slot: collapse to the chosen ones so a mistake is one tap away.
                  <>
                    <Row gap={6}>
                      {slots.map((code, index) => (
                        <Chip
                          key={`${code}-${index}`}
                          label={`${code} ×`}
                          selected
                          onPress={() => setSlots((current) => current.filter((_, i) => i !== index))}
                        />
                      ))}
                    </Row>
                    <Muted>Tap a slot to free it; the open list comes back.</Muted>
                  </>
                ) : (
                  <>
                    <TextField
                      label="Filter slots"
                      value={slotFilter}
                      onChangeText={setSlotFilter}
                      placeholder='Type "K" to see only K slots'
                      autoCapitalize="characters"
                      autoCorrect={false}
                      hint={`${filteredSlots.length} of ${openSlots.length} open slot${
                        openSlots.length === 1 ? "" : "s"
                      }`}
                    />
                    {filteredSlots.length === 0 ? (
                      <Muted>No open slot matches “{slotFilter.trim()}”.</Muted>
                    ) : null}
                    {hiddenSlotCount > 0 ? (
                      <Muted>
                        Showing {visibleSlots.length} of {filteredSlots.length} free slots — type in
                        the filter to narrow them.
                      </Muted>
                    ) : null}
                    <Row gap={6}>
                    {visibleSlots.map((slot) => {
                      const used = selectedCounts.get(slot.displayCode) ?? 0;
                      const disabled = slots.length >= qty && used === 0;
                      return (
                        <Chip
                          key={slot.id}
                          label={`${slot.displayCode}${used > 0 ? ` ×${used}` : ""} · ${slot.remaining} free`}
                          selected={used > 0}
                          disabled={disabled}
                          onPress={() => toggleSlot(slot.displayCode, slot.remaining)}
                        />
                      );
                    })}
                    </Row>
                  </>
                )}
              </View>
            ) : null}

            {error ? <Banner message={error} /> : null}
            {success ? <Banner message={success} tone="info" /> : null}

            <Button
              label={
                addBottles.isPending
                  ? "Saving…"
                  : drankNow
                    ? "Log it as drunk"
                    : "Add to cellar"
              }
              onPress={submit}
              loading={addBottles.isPending}
              disabled={!canSubmit}
            />
            <Button label="Done" variant="ghost" onPress={onClose} />

            <SectionTitle>Bulk intake</SectionTitle>
            <Button
              label="Import a spreadsheet"
              variant="ghost"
              onPress={() => {
                onClose();
                router.push("/import");
              }}
            />
            <Muted>CSV or TSV exports from Excel, Numbers or Google Sheets.</Muted>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function WineResult({ wine, onPress }: { wine: WineListItem; onPress: () => void }) {
  return (
    <Pressable
      testID="add-wine-result"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.result, pressed ? styles.resultPressed : null]}
    >
      <View style={styles.resultText}>
        <Body style={styles.resultName}>
          {wineLabel(wine.producer, wine.name)}
          {wine.vintage ? ` ${wine.vintage}` : ""}
        </Body>
        <Muted>
          {[wine.varietal, wine.region].filter(Boolean).join(" · ")} · {wine.inStockCount} in stock ·{" "}
          {formatMoney(wine.avgPrice)}
        </Muted>
      </View>
      <Badge label={formatRating(wine.myRating)} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scanBlock: { gap: theme.space.sm },
  scanRow: { alignItems: "center", flexWrap: "wrap" },
  scanPreview: { width: 56, height: 56, borderRadius: theme.radius.sm, backgroundColor: theme.colors.surfaceAlt },
  overlay: {
    flex: 1,
    backgroundColor: theme.colors.overlay,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.space.lg,
  },
  panel: {
    width: "100%",
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    maxHeight: "90%",
    overflow: "hidden",
  },
  panelDesktop: { maxWidth: 620 },
  panelMobile: { maxWidth: "100%", height: "85%" },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.space.md,
    padding: theme.space.lg,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  headerText: { gap: 2, flexShrink: 1 },
  title: { color: theme.colors.text, fontSize: theme.font.lg, fontWeight: "700" },
  close: { color: theme.colors.muted, fontSize: theme.font.sm },
  body: { padding: theme.space.lg, gap: theme.space.md, paddingBottom: theme.space.xl },
  group: { gap: theme.space.sm },
  flex: { flexGrow: 1, flexBasis: 160 },
  narrow: { width: 120 },
  notes: { minHeight: 72 },
  selected: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    padding: theme.space.md,
  },
  selectedText: { flexShrink: 1, gap: 2 },
  selectedName: { fontSize: theme.font.sm, fontWeight: "600" },
  result: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
    padding: theme.space.md,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  resultPressed: { opacity: 0.85 },
  resultText: { flexShrink: 1, gap: 2 },
  resultName: { fontSize: theme.font.sm, fontWeight: "600" },
});
