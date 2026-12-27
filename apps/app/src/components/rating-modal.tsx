import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import type { WineListItem } from "@wine-stewart/shared";
import { errorMessage } from "../lib/api-client";
import { wineLabel } from "../lib/format";
import { useSaveReview, useWines } from "../lib/queries";
import { recentWines, searchWines } from "../lib/wine-filters";
import { useIsDesktop } from "../lib/use-responsive";
import { modalPanelHeight } from "../theme";
import { theme } from "../theme";
import { Badge, Banner, Body, Button, Chip, Muted, Row, SectionTitle, TextField } from "./ui";

/**
 * Rate a wine without touching stock — works for wines already consumed, which is the point:
 * the bottle is gone but the opinion is not.
 */
export function RatingModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isDesktop = useIsDesktop();
  const winesQuery = useWines();
  const saveReview = useSaveReview();

  const [search, setSearch] = useState("");
  const [wineId, setWineId] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setSearch("");
    setWineId(null);
    setRating(0);
    setNotes("");
    setError(null);
    setSaved(null);
  }, [visible]);

  const wines = winesQuery.data ?? [];
  const selected = wines.find((wine) => wine.id === wineId) ?? null;
  // Keep the empty state short: three rows until the user actually types.
  const results = useMemo(
    () => (search.trim() ? searchWines(wines, search, 8) : recentWines(wines, 3)),
    [wines, search]
  );

  const submit = () => {
    if (!wineId || rating < 1) return;
    setError(null);
    setSaved(null);
    saveReview.mutate(
      { wineId, rating, description: notes.trim() },
      {
        onSuccess: () => {
          setSaved(`Rated ${wineLabel(selected?.producer ?? "", selected?.name ?? "the wine")} ${rating}/10.`);
          setWineId(null);
          setSearch("");
          setRating(0);
          setNotes("");
        },
        onError: (err) => setError(errorMessage(err)),
      }
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { width: windowWidth, height: windowHeight }]}>
        <View
          testID="rating-panel"
          style={[
            styles.panel,
            isDesktop ? styles.panelDesktop : styles.panelMobile,
            isDesktop ? null : { height: modalPanelHeight(windowHeight) },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              <SectionTitle>Cellar</SectionTitle>
              <Text style={styles.title}>Rate a wine</Text>
            </View>
            <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <TextField
              label="Find a wine"
              value={search}
              onChangeText={(value) => {
                setSearch(value);
                setSaved(null);
              }}
              placeholder="Works for consumed wines too"
              autoCapitalize="none"
              autoCorrect={false}
              clearable
              clearLabel="Clear wine search"
              testID="rating-wine-search"
            />

            {selected ? (
              <View style={styles.selected}>
                <View style={styles.selectedText}>
                  <Body style={styles.selectedName}>{wineLabel(selected.producer, selected.name)}</Body>
                  <Muted>
                    {[selected.vintage, selected.varietal].filter(Boolean).join(" · ")}
                    {selected.inStockCount === 0 ? " · out of stock" : ""}
                  </Muted>
                </View>
                <Button
                  label="Change"
                  variant="ghost"
                  onPress={() => {
                    setWineId(null);
                    setSearch("");
                  }}
                />
              </View>
            ) : results.length === 0 ? (
              <Muted>No wine matches “{search}”.</Muted>
            ) : (
              results.map((wine) => (
                <WineRow
                  key={wine.id}
                  wine={wine}
                  onPress={() => {
                    setWineId(wine.id);
                    setSaved(null);
                  }}
                />
              ))
            )}

            <SectionTitle>Rating</SectionTitle>
            <Row gap={4} style={styles.ratings}>
              {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
                <Chip
                  key={value}
                  label={String(value)}
                  selected={rating === value}
                  onPress={() => setRating(value)}
                />
              ))}
            </Row>

            <TextField
              label="Notes (optional)"
              value={notes}
              onChangeText={setNotes}
              placeholder="What stood out?"
              multiline
              style={styles.notes}
            />

            {error ? <Banner message={error} /> : null}
            {saved ? <Banner message={saved} tone="info" /> : null}

            <Row gap={theme.space.sm}>
              <Button
                label={saveReview.isPending ? "Saving…" : "Save rating"}
                loading={saveReview.isPending}
                disabled={!wineId || rating < 1}
                onPress={submit}
                testID="save-rating"
              />
              <Button label="Done" variant="ghost" onPress={onClose} />
            </Row>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function WineRow({ wine, onPress }: { wine: WineListItem; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      testID="rating-wine-result"
      onPress={onPress}
      style={({ pressed }) => [styles.result, pressed ? styles.resultPressed : null]}
    >
      <View style={styles.resultText}>
        <Body style={styles.resultName}>
          {wineLabel(wine.producer, wine.name)}
          {wine.vintage ? ` ${wine.vintage}` : ""}
        </Body>
        <Muted>
          {[wine.varietal, wine.region].filter(Boolean).join(" · ")} ·{" "}
          {wine.inStockCount > 0 ? `${wine.inStockCount} in stock` : "none in stock"}
        </Muted>
      </View>
      <Badge label={wine.sharedAvgRating ? `${wine.sharedAvgRating.toFixed(1)}/10` : "—"} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
  ratings: { flexWrap: "wrap" },
  notes: { minHeight: 72 },
});
