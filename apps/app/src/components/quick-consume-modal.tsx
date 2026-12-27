import { useEffect, useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import type { ConsumeCandidate } from "@wine-stewart/shared";
import { ApiClientError, errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDate, wineLabel } from "../lib/format";
import { useConsumeBottle, useStorageUnits, useWines } from "../lib/queries";
import { recentWines, searchWines } from "../lib/wine-filters";
import { useIsDesktop } from "../lib/use-responsive";
import { modalPanelHeight, theme } from "../theme";
import { Badge, Banner, Body, Button, Chip, Muted, Row, SectionTitle, TextField } from "./ui";
import {
  ConsumeDetails,
  consumePayload,
  createConsumeDraft,
  type ConsumeDraft,
} from "./consume-details";

function candidatesFrom(details: unknown): ConsumeCandidate[] {
  if (!details || typeof details !== "object") return [];
  const raw = (details as { candidates?: unknown }).candidates;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is ConsumeCandidate =>
      Boolean(entry) &&
      typeof entry === "object" &&
      typeof (entry as ConsumeCandidate).bottleId === "string"
  );
}

export function QuickConsumeModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const isDesktop = useIsDesktop();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { activeMembership } = useAuth();
  const winesQuery = useWines();
  const unitsQuery = useStorageUnits();
  const consume = useConsumeBottle();

  const [code, setCode] = useState("");
  const [wineSearch, setWineSearch] = useState("");
  const [bottleId, setBottleId] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<ConsumeCandidate[]>([]);
  const [draft, setDraft] = useState<ConsumeDraft>(createConsumeDraft);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setCode("");
    setWineSearch("");
    setBottleId(null);
    setCandidates([]);
    setDraft(createConsumeDraft());
    setError(null);
    setSuccess(null);
  }, [visible]);

  const slots = useMemo(
    () =>
      (unitsQuery.data ?? []).flatMap((unit) =>
        unit.slots.map((slot) => ({ ...slot, unitName: unit.name }))
      ),
    [unitsQuery.data]
  );

  const codeNormalized = code.trim().toLowerCase();
  const slot = slots.find((entry) => entry.displayCode.trim().toLowerCase() === codeNormalized);
  const wine = (winesQuery.data ?? []).find((entry) =>
    entry.slotBadges.some((badge) => badge.trim().toLowerCase() === codeNormalized)
  );
  const suggestions =
    codeNormalized && !slot
      ? slots
          .filter((entry) => entry.displayCode.toLowerCase().includes(codeNormalized))
          .slice(0, 5)
      : [];

  // Same matcher as the inventory screen, so "pinot", "H8" and "E2E-13A1" all work here too.
  const wineMatches = useMemo(() => {
    const pool = (winesQuery.data ?? []).filter((entry) => entry.inStockCount > 0);
    return wineSearch.trim() ? searchWines(pool, wineSearch, 6) : recentWines(pool, 3);
  }, [winesQuery.data, wineSearch]);

  const pickWine = (entry: (typeof wineMatches)[number]) => {
    const [firstBadge] = entry.slotBadges;
    setWineSearch(`${wineLabel(entry.producer, entry.name)}${entry.vintage ? ` ${entry.vintage}` : ""}`);
    setBottleId(null);
    setCandidates([]);
    setSuccess(null);
    if (firstBadge) setCode(firstBadge);
  };

  const canSubmit = Boolean(slot && slot.inStockCount > 0) || Boolean(bottleId);

  const submit = (overrideBottleId?: string) => {
    setError(null);
    setSuccess(null);
    const chosenBottle = overrideBottleId ?? bottleId;

    consume.mutate(
      {
        ...(chosenBottle ? { bottleId: chosenBottle } : { slotDisplayCode: code.trim() }),
        ...consumePayload(draft),
      },
      {
        onSuccess: () => {
          const label = wine ? wineLabel(wine.producer, wine.name) : `the bottle in ${slot?.displayCode ?? "that slot"}`;
          setSuccess(`Consumed ${label}.`);
          setCode("");
          setBottleId(null);
          setCandidates([]);
          setDraft(createConsumeDraft());
          // Close on success: on a tablet the sheet can otherwise strand the user.
          setTimeout(onClose, 800);
        },
        onError: (err) => {
          if (err instanceof ApiClientError && err.code === "AMBIGUOUS_SLOT") {
            setCandidates(candidatesFrom(err.details));
            return;
          }
          setError(errorMessage(err));
        },
      }
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { width: windowWidth, height: windowHeight }]}>
        <View
          style={[
            styles.panel,
            isDesktop ? styles.panelDesktop : styles.panelMobile,
            isDesktop ? null : { height: modalPanelHeight(windowHeight) },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              <SectionTitle>{activeMembership?.inventoryName ?? "Cellar"}</SectionTitle>
              <Text style={styles.title}>Consume a bottle</Text>
            </View>
            <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <TextField
              label="Find the wine"
              value={wineSearch}
              onChangeText={(value) => {
                setWineSearch(value);
                setSuccess(null);
              }}
              placeholder="Producer, wine, varietal or a slot code"
              autoCapitalize="none"
              autoCorrect={false}
              clearable
              clearLabel="Clear wine search"
              testID="consume-wine-search"
              hint="Search like the inventory list, then pick the bottle."
            />

            {wineMatches.length > 0 || wineSearch.trim().length > 0 ? (
              <View style={styles.wineResults}>
                <Muted>{wineSearch.trim() ? "Matches" : "Recently added"}</Muted>
                {wineMatches.length === 0 ? (
                  <Muted>No wine in stock matches “{wineSearch.trim()}”.</Muted>
                ) : (
                  wineMatches.map((entry) => (
                    <Pressable
                      key={entry.id}
                      testID="consume-wine-result"
                      accessibilityRole="button"
                      onPress={() => pickWine(entry)}
                      style={({ pressed }) => [
                        styles.wineResult,
                        pressed ? styles.candidatePressed : null,
                      ]}
                    >
                      <View style={styles.candidateText}>
                        <Body style={styles.candidateName}>
                          {wineLabel(entry.producer, entry.name)}
                          {entry.vintage ? ` ${entry.vintage}` : ""}
                        </Body>
                        <Muted>
                          {[entry.varietal, ...entry.slotBadges].filter(Boolean).join(" · ")}
                        </Muted>
                      </View>
                      <Text style={styles.candidatePick}>{entry.inStockCount} in stock</Text>
                    </Pressable>
                  ))
                )}
              </View>
            ) : null}

            <TextField
              label="Slot code"
              value={code}
              onChangeText={(value) => {
                setCode(value);
                setBottleId(null);
                setCandidates([]);
                setSuccess(null);
              }}
              placeholder="K 3"
              autoCapitalize="characters"
              autoCorrect={false}
              hint="Type or pick a slot. Codes are case-insensitive."
            />

            {suggestions.length > 0 ? (
              <Row gap={6}>
                {suggestions.map((entry) => (
                  <Chip
                    key={entry.id}
                    label={entry.displayCode}
                    selected={false}
                    onPress={() => {
                      setCode(entry.displayCode);
                      setBottleId(null);
                      setSuccess(null);
                    }}
                  />
                ))}
              </Row>
            ) : null}

            {codeNormalized && !slot ? (
              <Banner message={`No slot matches “${code.trim()}”.`} />
            ) : null}

            {slot ? (
              <View style={styles.preview}>
                <Row style={styles.previewHeader}>
                  <Badge label={slot.displayCode} tone="accent" />
                  <Muted>
                    {slot.unitName} · {slot.inStockCount}/{slot.capacity}
                  </Muted>
                </Row>
                {slot.inStockCount === 0 ? (
                  <Muted>That slot is empty.</Muted>
                ) : wine ? (
                  <>
                    <Body style={styles.previewWine}>
                      {wineLabel(wine.producer, wine.name)}
                      {wine.vintage ? ` ${wine.vintage}` : ""}
                    </Body>
                    <Muted>
                      {wine.varietal}
                      {wine.region ? ` · ${wine.region}` : ""}
                    </Muted>
                    {slot.inStockCount > 1 ? (
                      <Muted>
                        {slot.inStockCount} bottles share this slot — you will pick the exact one.
                      </Muted>
                    ) : null}
                  </>
                ) : (
                  <Muted>{slot.inStockCount} bottle(s) in this slot.</Muted>
                )}
                {bottleId ? <Muted>Consuming the bottle you selected below.</Muted> : null}
              </View>
            ) : null}

            {candidates.length > 0 ? (
              <View style={styles.candidates}>
                <SectionTitle>Which bottle?</SectionTitle>
                <Muted>This slot holds several bottles. Pick the one you consumed.</Muted>
                {candidates.map((candidate) => (
                  <Pressable
                    key={candidate.bottleId}
                    accessibilityRole="button"
                    disabled={consume.isPending}
                    onPress={() => {
                      setBottleId(candidate.bottleId);
                      submit(candidate.bottleId);
                    }}
                    style={({ pressed }) => [styles.candidate, pressed ? styles.candidatePressed : null]}
                  >
                    <View style={styles.candidateText}>
                      <Body style={styles.candidateName}>
                        {wineLabel(candidate.producer, candidate.name)}
                        {candidate.vintage ? ` ${candidate.vintage}` : ""}
                      </Body>
                      <Muted>added {formatDate(candidate.addedAt)}</Muted>
                    </View>
                    <Text style={styles.candidatePick}>Consume</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <ConsumeDetails
              draft={draft}
              onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
            />

            {error ? <Banner message={error} /> : null}
            {success ? <Banner message={success} tone="info" /> : null}

            <Button
              label={consume.isPending ? "Consuming…" : "Consume bottle"}
              testID="quick-consume-submit"
              onPress={() => submit()}
              loading={consume.isPending}
              disabled={!canSubmit}
            />
            <Button label="Done" variant="ghost" onPress={onClose} />
          </ScrollView>
        </View>
      </View>
    </Modal>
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
    maxHeight: "88%",
    overflow: "hidden",
  },
  panelDesktop: { maxWidth: 560 },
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
  group: { gap: 6 },
  preview: {
    gap: 4,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.md,
  },
  previewHeader: { justifyContent: "space-between", width: "100%" },
  previewWine: { fontSize: theme.font.md, fontWeight: "600" },
  wineResults: { gap: 6 },
  wineResult: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    padding: theme.space.sm,
  },
  candidates: { gap: theme.space.sm },
  candidate: {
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
  candidatePressed: { opacity: 0.85 },
  candidateText: { flexShrink: 1, gap: 2 },
  candidateName: { fontSize: theme.font.sm, fontWeight: "600" },
  candidatePick: { color: theme.colors.accent, fontSize: theme.font.sm, fontWeight: "700" },
});
