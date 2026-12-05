import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { BottleSummary, ReviewSummary } from "@wine-stewart/shared";
import { errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDate, formatDateTime, formatMoney, formatRating, wineLabel } from "../lib/format";
import { useMoveBottle, useSaveReview, useStorageUnits, useWineDetail } from "../lib/queries";
import { useIsDesktop } from "../lib/use-responsive";
import { theme } from "../theme";
import {
  Badge,
  Banner,
  Body,
  Button,
  Card,
  Chip,
  Divider,
  Muted,
  Row,
  SectionTitle,
  TextField,
} from "./ui";

export function WineDetailModal({
  wineId,
  onClose,
}: {
  wineId: string | null;
  onClose: () => void;
}) {
  const isDesktop = useIsDesktop();
  const { activeMembership } = useAuth();
  const canManageBottles =
    activeMembership?.role === "owner" || activeMembership?.role === "editor";
  const detail = useWineDetail(wineId);
  const [movingBottleId, setMovingBottleId] = useState<string | null>(null);

  useEffect(() => {
    setMovingBottleId(null);
  }, [wineId]);

  const wine = detail.data?.wine;
  const bottles = detail.data?.bottles ?? [];
  const activeBottles = bottles.filter((bottle) => bottle.status === "in_stock");
  const consumedBottles = bottles.filter((bottle) => bottle.status === "consumed");
  const purchases = detail.data?.purchases ?? [];
  const mine = detail.data?.reviews.mine ?? [];
  const shared = detail.data?.reviews.shared ?? [];

  return (
    <Modal visible={Boolean(wineId)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, isDesktop ? styles.overlayDesktop : null]}>
        <View style={[styles.panel, isDesktop ? styles.panelDesktop : styles.panelMobile]}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <SectionTitle>
                {wine
                  ? `${wine.color.replace("_", " ")}${wine.vintage ? ` · ${wine.vintage}` : ""}`
                  : "Wine"}
              </SectionTitle>
              <Text style={styles.title}>{wine ? wineLabel(wine.producer, wine.name) : "Loading…"}</Text>
              {wine ? (
                <Muted>
                  {[wine.varietal, wine.region, wine.country].filter(Boolean).join(" · ")}
                </Muted>
              ) : null}
            </View>
            <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {detail.isLoading ? <ActivityIndicator color={theme.colors.accent} /> : null}
            {detail.isError ? <Banner message={errorMessage(detail.error)} /> : null}

            {wine ? (
              <>
                <Row gap={theme.space.sm}>
                  <Badge label={`${wine.inStockCount} in stock`} tone={wine.inStockCount > 0 ? "success" : "muted"} />
                  <Badge label={`Avg ${formatMoney(wine.avgPrice)}`} />
                  <Badge label={`Mine ${formatRating(wine.myRating)}`} />
                  <Badge label={`Cellar ${formatRating(wine.sharedAvgRating)}`} />
                </Row>

                <Card title={`Bottles in stock (${activeBottles.length})`}>
                  {activeBottles.length === 0 ? (
                    <Muted>No bottles in stock right now.</Muted>
                  ) : (
                    activeBottles.map((bottle) => (
                      <View key={bottle.id} style={styles.bottleBlock}>
                        <View style={styles.rowBetween}>
                          <Row gap={theme.space.sm}>
                            <Badge label={bottle.slotDisplayCode ?? "Unplaced"} tone="accent" />
                            <Muted>
                              {bottle.sizeMl}ml · added {formatDate(bottle.addedAt)}
                            </Muted>
                          </Row>
                          {canManageBottles ? (
                            <Button
                              label={movingBottleId === bottle.id ? "Cancel" : "Move"}
                              variant="ghost"
                              onPress={() =>
                                setMovingBottleId((current) =>
                                  current === bottle.id ? null : bottle.id
                                )
                              }
                            />
                          ) : null}
                        </View>
                        {movingBottleId === bottle.id ? (
                          <MoveBottlePicker bottleId={bottle.id} onDone={() => setMovingBottleId(null)} />
                        ) : null}
                      </View>
                    ))
                  )}
                </Card>

                <Card
                  title={`Purchase history (${purchases.length})`}
                  action={<Muted>Weighted avg {formatMoney(wine.avgPrice)}</Muted>}
                >
                  {purchases.length === 0 ? (
                    <Muted>No purchases recorded.</Muted>
                  ) : (
                    purchases.map((purchase) => (
                      <View key={purchase.id} style={styles.listRow}>
                        <View style={styles.listText}>
                          <Body style={styles.listTitle}>
                            {formatDate(purchase.purchaseDate)} · {formatMoney(purchase.pricePerBottle)}
                          </Body>
                          <Muted>
                            {purchase.quantityBought} bottle
                            {purchase.quantityBought === 1 ? "" : "s"}
                            {purchase.purchaseLocation ? ` · ${purchase.purchaseLocation}` : ""}
                          </Muted>
                          {purchase.notes ? <Muted>{purchase.notes}</Muted> : null}
                        </View>
                      </View>
                    ))
                  )}
                </Card>

                <Card title={`Consumption history (${consumedBottles.length})`}>
                  {consumedBottles.length === 0 ? (
                    <Muted>Nothing consumed yet.</Muted>
                  ) : (
                    consumedBottles.map((bottle) => (
                      <ConsumedRow key={bottle.id} bottle={bottle} />
                    ))
                  )}
                </Card>

                <Card title="My rating (1–10)">
                  <MyReviewEditor
                    key={mine[0]?.id ?? "new"}
                    wineId={wine.id}
                    existing={mine[0]}
                  />
                  {mine.length > 0 ? (
                    <View style={styles.myHistory}>
                      <SectionTitle>My earlier notes</SectionTitle>
                      {mine.map((review) => (
                        <ReviewRow key={review.id} review={review} showName={false} />
                      ))}
                    </View>
                  ) : null}
                </Card>

                <Card title={`Shared member ratings (${shared.length})`}>
                  {shared.length === 0 ? (
                    <Muted>No other member has rated this wine yet.</Muted>
                  ) : (
                    shared.map((review) => <ReviewRow key={review.id} review={review} showName />)
                  )}
                </Card>
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function ConsumedRow({ bottle }: { bottle: BottleSummary }) {
  return (
    <View style={styles.listRow}>
      <View style={styles.listText}>
        <Body style={styles.listTitle}>
          {formatDateTime(bottle.consumedAt)}
          {bottle.consumedByName ? ` · ${bottle.consumedByName}` : ""}
        </Body>
        <Muted>
          {bottle.removalReason ? bottle.removalReason.replace("_", " ") : "consumed"}
          {bottle.sizeMl ? ` · ${bottle.sizeMl}ml` : ""}
        </Muted>
        {bottle.occasionNote ? <Muted>{bottle.occasionNote}</Muted> : null}
      </View>
    </View>
  );
}

function ReviewRow({ review, showName }: { review: ReviewSummary; showName: boolean }) {
  return (
    <View style={styles.listRow}>
      <View style={styles.listText}>
        <Body style={styles.listTitle}>
          {showName ? `${review.displayName} · ` : ""}
          {review.rating}/10
        </Body>
        <Muted>{formatDate(review.reviewDate)}</Muted>
        {review.description ? <Muted>{review.description}</Muted> : null}
      </View>
      <Badge label={`${review.rating}/10`} tone={review.rating >= 8 ? "success" : "muted"} />
    </View>
  );
}

function MyReviewEditor({
  wineId,
  existing,
}: {
  wineId: string;
  existing?: ReviewSummary;
}) {
  const saveReview = useSaveReview();
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [description, setDescription] = useState(existing?.description ?? "");
  const [saved, setSaved] = useState(false);

  const submit = () => {
    setSaved(false);
    saveReview.mutate(
      { wineId, rating, description },
      { onSuccess: () => setSaved(true) }
    );
  };

  return (
    <View style={styles.reviewEditor}>
      <Row gap={6}>
        {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
          <Chip
            key={value}
            label={String(value)}
            selected={rating === value}
            onPress={() => {
              setRating(value);
              setSaved(false);
            }}
          />
        ))}
      </Row>

      <TextField
        label="Notes"
        value={description}
        onChangeText={(value) => {
          setDescription(value);
          setSaved(false);
        }}
        placeholder="What did you smell and taste?"
        multiline
      />

      {saveReview.isError ? <Banner message={errorMessage(saveReview.error)} /> : null}
      {saved ? <Banner message="Rating saved." tone="info" /> : null}

      <Button
        label={existing ? "Update my rating" : "Save my rating"}
        onPress={submit}
        loading={saveReview.isPending}
        disabled={rating < 1}
      />
    </View>
  );
}

function MoveBottlePicker({ bottleId, onDone }: { bottleId: string; onDone: () => void }) {
  const units = useStorageUnits();
  const move = useMoveBottle();
  const [error, setError] = useState<string | null>(null);

  const slots = (units.data ?? []).flatMap((unit) =>
    unit.slots.map((slot) => ({ ...slot, unitName: unit.name }))
  );

  if (units.isLoading) return <ActivityIndicator color={theme.colors.accent} />;

  return (
    <View style={styles.picker}>
      <Muted>Move this bottle to:</Muted>
      {error ? <Banner message={error} /> : null}
      {slots.length === 0 ? <Muted>No storage slots exist yet.</Muted> : null}
      {slots.map((slot) => {
        const full = slot.inStockCount >= slot.capacity;
        return (
          <Pressable
            key={slot.id}
            accessibilityRole="button"
            disabled={full || move.isPending}
            onPress={() =>
              move.mutate(
                { bottleId, targetSlotDisplayCode: slot.displayCode },
                { onSuccess: onDone, onError: (err) => setError(errorMessage(err)) }
              )
            }
            style={({ pressed }) => [
              styles.slotOption,
              full ? styles.slotOptionFull : null,
              pressed && !full ? styles.slotOptionPressed : null,
            ]}
          >
            <Text style={styles.slotCode}>{slot.displayCode}</Text>
            <Muted>
              {slot.unitName} · {slot.inStockCount}/{slot.capacity}
              {full ? " · full" : ""}
            </Muted>
          </Pressable>
        );
      })}
      <Divider />
      <Button label="Cancel" variant="ghost" onPress={onDone} />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: theme.colors.overlay,
  },
  overlayDesktop: { alignItems: "flex-end" },
  panel: {
    flex: 1,
    backgroundColor: theme.colors.background,
    borderColor: theme.colors.border,
  },
  panelDesktop: {
    flex: 0,
    width: 560,
    height: "100%",
    borderLeftWidth: 1,
  },
  panelMobile: { width: "100%" },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.space.md,
    padding: theme.space.lg,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  headerText: { flexShrink: 1, gap: 2 },
  title: { color: theme.colors.text, fontSize: theme.font.lg, fontWeight: "700" },
  close: { color: theme.colors.muted, fontSize: theme.font.sm },
  body: { padding: theme.space.lg, gap: theme.space.lg, paddingBottom: 80 },

  bottleBlock: { gap: theme.space.sm },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.space.sm,
    paddingVertical: theme.space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
  },
  listText: { flexShrink: 1, gap: 2 },
  listTitle: { fontSize: theme.font.sm, fontWeight: "600" },

  reviewEditor: { gap: theme.space.sm },
  myHistory: { gap: theme.space.xs, marginTop: theme.space.sm },

  picker: {
    gap: theme.space.xs,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.md,
    marginTop: theme.space.sm,
  },
  slotOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
    paddingVertical: 10,
    paddingHorizontal: theme.space.sm,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
  },
  slotOptionFull: { opacity: 0.4 },
  slotOptionPressed: { backgroundColor: theme.colors.border },
  slotCode: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600" },
});
