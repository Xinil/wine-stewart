import { View, StyleSheet } from "react-native";
import type { RemovalReason } from "@wine-stewart/shared";
import { DateField } from "./date-field";
import { Button, Chip, Row, SectionTitle, TextField } from "./ui";
import { theme } from "../theme";

const REASONS: { value: RemovalReason; label: string }[] = [
  { value: "drank", label: "Drank" },
  { value: "gifted", label: "Gifted" },
  { value: "flawed", label: "Flawed" },
  { value: "other", label: "Other" },
];

const pad = (value: number) => String(value).padStart(2, "0");

/** "2026-12-05 20:15" in the browser's own timezone. */
export function nowLocal(): string {
  const date = new Date();
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

/** "YYYY-MM-DD HH:mm" -> the ISO local timestamp the API accepts. */
export function toConsumedAt(value: string): string {
  const trimmed = value.trim().replace(" ", "T");
  return trimmed.length === 16 ? `${trimmed}:00` : trimmed;
}

export interface ConsumeDraft {
  reason: RemovalReason;
  /** 0 means "no rating". */
  rating: number;
  notes: string;
  /** Local "YYYY-MM-DD HH:mm"; defaults to now. */
  when: string;
}

export function createConsumeDraft(): ConsumeDraft {
  return { reason: "drank", rating: 0, notes: "", when: nowLocal() };
}

export function consumePayload(draft: ConsumeDraft) {
  return {
    removalReason: draft.reason,
    consumedAt: toConsumedAt(draft.when),
    ...(draft.rating >= 1
      ? { review: { rating: draft.rating, description: draft.notes.trim() } }
      : draft.notes.trim()
        ? { occasionNote: draft.notes.trim() }
        : {}),
  };
}

/**
 * The shared consume form: reason, optional rating, notes and when it happened.
 * Used by the Home/Inventory consume modal and the wine detail modal so both stay identical.
 */
export function ConsumeDetails({
  draft,
  onChange,
}: {
  draft: ConsumeDraft;
  onChange: (patch: Partial<ConsumeDraft>) => void;
}) {
  return (
    <View style={styles.group}>
      <SectionTitle>How was it?</SectionTitle>
      <Row gap={6}>
        {REASONS.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            selected={draft.reason === option.value}
            onPress={() => onChange({ reason: option.value })}
          />
        ))}
      </Row>

      <SectionTitle>Rating (optional)</SectionTitle>
      <Row gap={6}>
        <Chip label="No rating" selected={draft.rating === 0} onPress={() => onChange({ rating: 0 })} />
        {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
          <Chip
            key={value}
            label={String(value)}
            selected={draft.rating === value}
            onPress={() => onChange({ rating: value })}
          />
        ))}
      </Row>

      <TextField
        label="Tasting notes (optional)"
        value={draft.notes}
        onChangeText={(notes) => onChange({ notes })}
        placeholder="What stood out?"
        multiline
        style={styles.notes}
      />

      <DateField
        label="When"
        value={draft.when}
        onChange={(when) => onChange({ when })}
        withTime
        hint="Defaults to now — set it if you opened the bottle earlier."
      />
      <Button label="Use now" variant="ghost" onPress={() => onChange({ when: nowLocal() })} />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: theme.space.sm },
  notes: { minHeight: 72 },
});
