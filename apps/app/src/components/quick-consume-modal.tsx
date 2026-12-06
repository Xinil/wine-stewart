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
import type {
  ConsumeCandidate,
  RemovalReason,
} from "@wine-stewart/shared";
import { ApiClientError, errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDate, wineLabel } from "../lib/format";
import { useConsumeBottle, useStorageUnits, useWines } from "../lib/queries";
import { useIsDesktop } from "../lib/use-responsive";
import { theme } from "../theme";
import { Badge, Banner, Body, Button, Chip, Muted, Row, SectionTitle, TextField } from "./ui";

const REASONS: { value: RemovalReason; label: string }[] = [
  { value: "drank", label: "Drank" },
  { value: "gifted", label: "Gifted" },
  { value: "flawed", label: "Flawed" },
  { value: "other", label: "Other" },
];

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
  const [bottleId, setBottleId] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<ConsumeCandidate[]>([]);
  const [reason, setReason] = useState<RemovalReason>("drank");
  const [rating, setRating] = useState(0);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setCode("");
    setBottleId(null);
    setCandidates([]);
    setReason("drank");
    setRating(0);
    setNotes("");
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

  const canSubmit = Boolean(slot && slot.inStockCount > 0) || Boolean(bottleId);

  const submit = (overrideBottleId?: string) => {
    setError(null);
    setSuccess(null);
    const chosenBottle = overrideBottleId ?? bottleId;

    consume.mutate(
      {
        ...(chosenBottle ? { bottleId: chosenBottle } : { slotDisplayCode: code.trim() }),
        removalReason: reason,
        ...(rating >= 1
          ? { review: { rating, description: notes.trim() } }
          : notes.trim()
            ? { occasionNote: notes.trim() }
            : {}),
      },
      {
        onSuccess: () => {
          const label = wine ? wineLabel(wine.producer, wine.name) : `the bottle in ${slot?.displayCode ?? "that slot"}`;
          setSuccess(`Consumed ${label}.`);
          setCode("");
          setBottleId(null);
          setCandidates([]);
          setRating(0);
          setNotes("");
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
        <View style={[styles.panel, isDesktop ? styles.panelDesktop : styles.panelMobile]}>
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

            <View style={styles.group}>
              <SectionTitle>Reason</SectionTitle>
              <Row gap={6}>
                {REASONS.map((option) => (
                  <Chip
                    key={option.value}
                    label={option.label}
                    selected={reason === option.value}
                    onPress={() => setReason(option.value)}
                  />
                ))}
              </Row>
            </View>

            <View style={styles.group}>
              <SectionTitle>Rating (optional)</SectionTitle>
              <Row gap={6}>
                <Chip label="No rating" selected={rating === 0} onPress={() => setRating(0)} />
                {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
                  <Chip
                    key={value}
                    label={String(value)}
                    selected={rating === value}
                    onPress={() => setRating(value)}
                  />
                ))}
              </Row>
            </View>

            <TextField
              label="Tasting notes (optional)"
              value={notes}
              onChangeText={setNotes}
              placeholder="What stood out?"
              multiline
            />

            {error ? <Banner message={error} /> : null}
            {success ? <Banner message={success} tone="info" /> : null}

            <Button
              label={consume.isPending ? "Consuming…" : "Consume bottle"}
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
  panelMobile: { maxWidth: "100%" },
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
