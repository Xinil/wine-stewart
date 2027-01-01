import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import type {
  BottleSummary,
  PurchaseSummary,
  ReviewSummary,
  UpdateWineInput,
  WineColor,
  WineListItem,
} from "@wine-stewart/shared";
import { errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDate, formatDateTime, formatMoney, formatRating, wineLabel } from "../lib/format";
import {
  useConsumeBottle,
  useMoveBottle,
  useSaveReview,
  useStorageUnits,
  useUpdatePurchase,
  useUpdateWine,
  useWineDetail,
  useWines,
  useUpdateConsumedBottle,
} from "../lib/queries";
import { useIsDesktop } from "../lib/use-responsive";
import { modalPanelHeight, theme } from "../theme";
import { CountryField } from "./country-field";
import { DateField } from "./date-field";
import { SuggestField } from "./suggest-field";
import {
  ConsumeDetails,
  consumePayload,
  createConsumeDraft,
  type ConsumeDraft,
} from "./consume-details";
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

const COLOR_OPTIONS: { value: WineColor; label: string }[] = [
  { value: "red", label: "Red" },
  { value: "white", label: "White" },
  { value: "rose", label: "Rosé" },
  { value: "sparkling", label: "Sparkling" },
  { value: "dessert_fortified", label: "Dessert" },
  { value: "orange", label: "Orange" },
];

export function WineDetailModal({
  wineId,
  onClose,
}: {
  wineId: string | null;
  onClose: () => void;
}) {
  const isDesktop = useIsDesktop();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const drawer = isDesktop && windowWidth >= 768;
  const { activeMembership } = useAuth();
  const canManage = activeMembership?.role === "owner" || activeMembership?.role === "editor";
  const detail = useWineDetail(wineId);
  const [movingBottleId, setMovingBottleId] = useState<string | null>(null);
  // Bottle chosen from the "Bottles in stock" list opens the consume panel already on that bottle.
  const [consumePreset, setConsumePreset] = useState<string | null>(null);
  const winesQuery = useWines();
  const producerOptions = useMemo(
    () => Array.from(new Set((winesQuery.data ?? []).map((entry) => entry.producer).filter(Boolean))),
    [winesQuery.data]
  );
  const varietalOptions = useMemo(
    () => Array.from(new Set((winesQuery.data ?? []).map((entry) => entry.varietal).filter(Boolean))),
    [winesQuery.data]
  );
  const [panel, setPanel] = useState<"consume" | "edit" | null>(null);
  const [editingPurchaseId, setEditingPurchaseId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setMovingBottleId(null);
    setPanel(null);
    setEditingPurchaseId(null);
    setNotice(null);
  }, [wineId]);

  const wine = detail.data?.wine;
  const bottles = detail.data?.bottles ?? [];
  const activeBottles = bottles.filter((bottle) => bottle.status === "in_stock");
  const consumedBottles = bottles.filter((bottle) => bottle.status === "consumed");
  const purchases = detail.data?.purchases ?? [];
  const mine = detail.data?.reviews.mine ?? [];
  const shared = detail.data?.reviews.shared ?? [];

  const togglePanel = (next: "consume" | "edit") =>
    setPanel((current) => (current === next ? null : next));

  return (
    <Modal visible={Boolean(wineId)} transparent animationType="fade" onRequestClose={onClose}>
      <View
        testID="wine-modal-overlay"
        style={[
          styles.overlay,
          {
            width: windowWidth,
            height: windowHeight,
            flexDirection: drawer ? "row" : "column",
            justifyContent: drawer ? "flex-end" : "flex-start",
          },
        ]}
      >
        <View
          testID="wine-modal-panel"
          style={[
            styles.panel,
            drawer ? styles.panelDesktop : styles.panelMobile,
            { height: drawer ? windowHeight : modalPanelHeight(windowHeight) },
          ]}
        >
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

          <ScrollView
            testID="wine-modal-scroll"
            style={styles.panelScroll}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            {detail.isLoading ? <ActivityIndicator color={theme.colors.accent} /> : null}
            {detail.isError ? <Banner message={errorMessage(detail.error)} /> : null}
            {notice ? <Banner message={notice} tone="info" /> : null}

            {wine ? (
              <>
                {wine.hasLabelImage ? (
                  <LabelPhoto
                    wineId={wine.id}
                    updatedAt={wine.labelImageUpdatedAt}
                  />
                ) : null}

                <Row gap={theme.space.sm}>
                  <Badge
                    label={`${wine.inStockCount} in stock`}
                    tone={wine.inStockCount > 0 ? "success" : "muted"}
                  />
                  <Badge label={`Cost ${formatMoney(wine.avgPrice)}`} />
                  <Badge label={`Mine ${formatRating(wine.myRating)}`} />
                  <Badge label={`Cellar ${formatRating(wine.sharedAvgRating)}`} />
                </Row>

                {canManage ? (
                  <Row gap={theme.space.sm}>
                    <Button
                      label={panel === "consume" ? "Cancel consume" : "Consume bottle"}
                      onPress={() => {
                        setConsumePreset(null);
                        togglePanel("consume");
                      }}
                      disabled={activeBottles.length === 0}
                    />
                    <Button
                      label={panel === "edit" ? "Cancel edit" : "Edit details"}
                      variant="secondary"
                      onPress={() => togglePanel("edit")}
                    />
                  </Row>
                ) : null}

                {panel === "consume" && activeBottles.length > 0 ? (
                  <ConsumePanel
                    key={`consume-${consumePreset ?? "first"}`}
                    wine={wine}
                    bottles={activeBottles}
                    initialBottleId={consumePreset ?? undefined}
                    onLogged={setNotice}
                    onDone={() => setPanel(null)}
                  />
                ) : null}

                {panel === "edit" ? (
                  <WineEditPanel
                    wine={wine}
                    producerOptions={producerOptions}
                    varietalOptions={varietalOptions}
                    onDone={() => setPanel(null)}
                  />
                ) : null}

                <Card title={`Bottles in stock (${activeBottles.length})`}>
                  {activeBottles.length === 0 ? (
                    <Muted>No bottles in stock right now.</Muted>
                  ) : (
                    activeBottles.map((bottle) => (
                      <View key={bottle.id} testID={`bottle-row-${bottle.slotDisplayCode ?? "unplaced"}`} style={styles.bottleBlock}>
                        <View style={styles.rowBetween}>
                          <Row gap={theme.space.sm}>
                            <Badge label={bottle.slotDisplayCode ?? "Unplaced"} tone="accent" />
                            <Muted>
                              {bottle.sizeMl}ml · added {formatDate(bottle.addedAt)}
                            </Muted>
                          </Row>
                          {canManage ? (
                            <Row gap={theme.space.xs}>
                              <Button
                                label={movingBottleId === bottle.id ? "Cancel" : "Move"}
                                variant="ghost"
                                onPress={() =>
                                  setMovingBottleId((current) =>
                                    current === bottle.id ? null : bottle.id
                                  )
                                }
                              />
                              <Button
                                label="Consume"
                                variant="ghost"
                                testID={`consume-bottle-${bottle.id}`}
                                onPress={() => {
                                  setConsumePreset(bottle.id);
                                  setPanel("consume");
                                  setMovingBottleId(null);
                                }}
                              />
                            </Row>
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
                    purchases.map((purchase) =>
                      editingPurchaseId === purchase.id ? (
                        <PurchaseEditor
                          key={purchase.id}
                          wineId={wine.id}
                          purchase={purchase}
                          onDone={() => setEditingPurchaseId(null)}
                        />
                      ) : (
                        <View key={purchase.id} style={styles.listRow}>
                          <View style={styles.listText}>
                            <Body style={styles.listTitle}>
                              {formatDate(purchase.purchaseDate)} ·{" "}
                              {formatMoney(purchase.pricePerBottle)}
                            </Body>
                            <Muted>
                              {purchase.quantityBought} bottle
                              {purchase.quantityBought === 1 ? "" : "s"}
                              {purchase.purchaseLocation ? ` · ${purchase.purchaseLocation}` : ""}
                            </Muted>
                            {purchase.notes ? <Muted>{purchase.notes}</Muted> : null}
                          </View>
                          {canManage ? (
                            <Button
                              label="Edit price"
                              variant="ghost"
                              onPress={() => setEditingPurchaseId(purchase.id)}
                            />
                          ) : null}
                        </View>
                      )
                    )
                  )}
                </Card>

                <Card title={`Consumption history (${consumedBottles.length})`}>
                  {consumedBottles.length === 0 ? (
                    <Muted>Nothing consumed yet.</Muted>
                  ) : (
                    consumedBottles.map((bottle) => (
                      <ConsumedRow key={bottle.id} bottle={bottle} canEdit={canManage} />
                    ))
                  )}
                </Card>

                <Card title="My rating (1–10)">
                  <MyReviewEditor key={mine[0]?.id ?? "new"} wineId={wine.id} existing={mine[0]} />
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

function ConsumePanel({
  wine,
  bottles,
  initialBottleId,
  onDone,
  onLogged,
}: {
  wine: WineListItem;
  bottles: BottleSummary[];
  /** Set when the user pressed Consume on a specific bottle row. */
  initialBottleId?: string;
  onDone: () => void;
  onLogged: (message: string) => void;
}) {
  const consume = useConsumeBottle();
  const preset = initialBottleId && bottles.some((bottle) => bottle.id === initialBottleId)
    ? initialBottleId
    : bottles[0]?.id ?? "";
  const [bottleId, setBottleId] = useState(preset);
  const [draft, setDraft] = useState<ConsumeDraft>(createConsumeDraft);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const submit = () => {
    setError(null);
    setSaved(null);
    consume.mutate(
      { bottleId, ...consumePayload(draft) },
      {
        onSuccess: (result) => {
          const message =
            `Logged ${wineLabel(wine.producer, wine.name)} as ${draft.reason}` +
            (result.bottle.consumedAt
              ? ` on ${new Date(result.bottle.consumedAt).toLocaleString()}`
              : "") +
            ".";
          setSaved(message);
          onLogged(message);
          setDraft(createConsumeDraft());
          // The panel is a sheet on tablets: close it so the user is never stranded.
          setTimeout(onDone, 700);
        },
        onError: (err) => setError(errorMessage(err)),
      }
    );
  };

  return (
    <Card title="Consume a bottle">
      {bottles.length > 1 ? (
        <>
          <SectionTitle>Which bottle?</SectionTitle>
          <Row gap={6}>
            {bottles.map((bottle) => (
              <Chip
                key={bottle.id}
                label={bottle.slotDisplayCode ?? "Unplaced"}
                selected={bottleId === bottle.id}
                onPress={() => setBottleId(bottle.id)}
              />
            ))}
          </Row>
        </>
      ) : null}

      <ConsumeDetails
        draft={draft}
        onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
      />

      {error ? <Banner message={error} /> : null}
      {saved ? <Banner message={saved} tone="info" /> : null}

      <Row gap={theme.space.sm}>
        <Button
          label={consume.isPending ? "Saving…" : "Consume"}
          testID="consume-submit"
          loading={consume.isPending}
          disabled={!bottleId}
          onPress={submit}
        />
        <Button label="Done" variant="ghost" onPress={onDone} />
      </Row>
    </Card>
  );
}

function WineEditPanel({
  wine,
  producerOptions,
  varietalOptions,
  onDone,
}: {
  wine: WineListItem;
  producerOptions: string[];
  varietalOptions: string[];
  onDone: () => void;
}) {
  const update = useUpdateWine(wine.id);
  const [producer, setProducer] = useState(wine.producer);
  const [name, setName] = useState(wine.name);
  const [vintage, setVintage] = useState(wine.vintage ? String(wine.vintage) : "");
  const [color, setColor] = useState<WineColor>(wine.color);
  const [varietal, setVarietal] = useState(wine.varietal);
  const [region, setRegion] = useState(wine.region ?? "");
  const [country, setCountry] = useState(wine.country ?? "");
  const [appellation, setAppellation] = useState(wine.appellation ?? "");
  const [drinkFrom, setDrinkFrom] = useState(wine.drinkFrom ?? "");
  const [drinkBy, setDrinkBy] = useState(wine.drinkBy ?? "");
  const [error, setError] = useState<string | null>(null);

  const canSave = name.trim() && varietal.trim();

  const save = () => {
    setError(null);
    const payload: UpdateWineInput = {
      producer: producer.trim(),
      name: name.trim(),
      vintage: vintage.trim() ? Number.parseInt(vintage, 10) : null,
      color,
      varietal: varietal.trim(),
      region: region.trim() || null,
      country: country.trim() || null,
      appellation: appellation.trim() || null,
      drinkFrom: drinkFrom.trim() || null,
      drinkBy: drinkBy.trim() || null,
    };
    update.mutate(payload, {
      onSuccess: onDone,
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <Card title="Edit wine details">
      <Row gap={theme.space.sm}>
        <SuggestField
          label="Producer"
          value={producer}
          onChangeText={setProducer}
          options={producerOptions}
          style={styles.flex}
          testID="edit-producer-field"
        />
        <TextField label="Wine name" value={name} onChangeText={setName} style={styles.flex} />
      </Row>
      <Row gap={theme.space.sm}>
        <TextField
          label="Vintage"
          value={vintage}
          onChangeText={setVintage}
          keyboardType="number-pad"
          style={styles.narrow}
        />
        <SuggestField
          label="Varietal"
          value={varietal}
          onChangeText={setVarietal}
          options={varietalOptions}
          style={styles.flex}
          testID="edit-varietal-field"
        />
      </Row>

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

      <Row gap={theme.space.sm}>
        <TextField label="Region" value={region} onChangeText={setRegion} style={styles.flex} />
        <CountryField value={country} onChange={setCountry} />
      </Row>
      <TextField
        label="Appellation"
        value={appellation}
        onChangeText={setAppellation}
        placeholder="Optional"
      />
      <Row gap={theme.space.sm}>
        <DateField
          label="Drink from"
          value={drinkFrom}
          onChange={setDrinkFrom}
          style={styles.flex}
        />
        <DateField label="Drink by" value={drinkBy} onChange={setDrinkBy} style={styles.flex} />
      </Row>

      {error ? <Banner message={error} /> : null}

      <Row gap={theme.space.sm}>
        <Button
          label={update.isPending ? "Saving…" : "Save details"}
          loading={update.isPending}
          disabled={!canSave}
          onPress={save}
        />
        <Button label="Cancel" variant="ghost" onPress={onDone} />
      </Row>
    </Card>
  );
}

function PurchaseEditor({
  wineId,
  purchase,
  onDone,
}: {
  wineId: string;
  purchase: PurchaseSummary;
  onDone: () => void;
}) {
  const update = useUpdatePurchase(wineId);
  const [price, setPrice] = useState(purchase.pricePerBottle.toFixed(2));
  const [date, setDate] = useState(purchase.purchaseDate);
  const [quantity, setQuantity] = useState(String(purchase.quantityBought));
  const [store, setStore] = useState(purchase.purchaseLocation ?? "");
  const [notes, setNotes] = useState(purchase.notes ?? "");
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    setError(null);
    update.mutate(
      {
        purchaseId: purchase.id,
        input: {
          purchaseDate: date,
          pricePerBottle: Number.parseFloat(price) || 0,
          quantityBought: Math.max(1, Number.parseInt(quantity, 10) || 1),
          purchaseLocation: store.trim() || null,
          notes: notes.trim() || null,
        },
      },
      {
        onSuccess: onDone,
        onError: (err) => setError(errorMessage(err)),
      }
    );
  };

  return (
    <View style={styles.purchaseEditor}>
      <Row gap={theme.space.sm}>
        <TextField
          label="Price / bottle"
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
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
          value={date}
          onChange={setDate}
          style={styles.flex}
        />
        <TextField label="Store" value={store} onChangeText={setStore} style={styles.flex} />
      </Row>
      <TextField label="Notes" value={notes} onChangeText={setNotes} placeholder="Optional" />

      {error ? <Banner message={error} /> : null}

      <Row gap={theme.space.sm}>
        <Button
          label={update.isPending ? "Saving…" : "Save purchase"}
          loading={update.isPending}
          onPress={save}
        />
        <Button label="Cancel" variant="ghost" onPress={onDone} />
      </Row>
    </View>
  );
}

/** Fetches the label photo with the bearer token (it is not a public file) and shows it. */
function LabelPhoto({ wineId, updatedAt }: { wineId: string; updatedAt: string | null }) {
  const { apiBaseUrl, token, activeInventoryId } = useAuth();
  const [uri, setUri] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;

    const load = async () => {
      if (!token || !activeInventoryId) return;
      try {
        const response = await fetch(
          `${apiBaseUrl}/inventories/${activeInventoryId}/wines/${wineId}/label`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!response.ok) return;
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (alive) setUri(objectUrl);
      } catch {
        // A missing photo should never break the modal.
      }
    };

    void load();
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [apiBaseUrl, token, activeInventoryId, wineId, updatedAt]);

  if (!uri) return null;
  return (
    <Image
      testID="wine-label-image"
      source={{ uri }}
      style={styles.labelPhoto}
      resizeMode="contain"
      accessibilityLabel="Wine label"
    />
  );
}

function ConsumedRow({ bottle, canEdit }: { bottle: BottleSummary; canEdit: boolean }) {
  const update = useUpdateConsumedBottle();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const localDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString("en-CA") : "";
  const localTime = (iso: string | null) =>
    iso ? new Date(iso).toTimeString().slice(0, 5) : "12:00";

  const [date, setDate] = useState(localDate(bottle.consumedAt));

  const startEditing = () => {
    setDate(localDate(bottle.consumedAt));
    setError(null);
    setEditing(true);
  };

  const save = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError("Pick a date in YYYY-MM-DD form.");
      return;
    }
    setError(null);
    update.mutate(
      { bottleId: bottle.id, consumedAt: `${date}T${localTime(bottle.consumedAt)}:00` },
      {
        onSuccess: () => setEditing(false),
        onError: (err) => setError(errorMessage(err)),
      }
    );
  };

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

        {editing ? (
          <View style={styles.consumeEditRow}>
            <DateField
              label="Consumed on"
              value={date}
              onChange={setDate}
              testID="consumed-date-field"
              style={styles.flex}
            />
            <Row gap={theme.space.xs}>
              <Button
                label={update.isPending ? "Saving…" : "Save date"}
                loading={update.isPending}
                testID="save-consumed-date"
                onPress={save}
              />
              <Button label="Cancel" variant="ghost" onPress={() => setEditing(false)} />
            </Row>
            {error ? <Banner message={error} /> : null}
          </View>
        ) : null}
      </View>
      {canEdit && !editing ? (
        <Button label="Edit date" variant="ghost" testID="edit-consumed-date" onPress={startEditing} />
      ) : null}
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

function MyReviewEditor({ wineId, existing }: { wineId: string; existing?: ReviewSummary }) {
  const saveReview = useSaveReview();
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [description, setDescription] = useState(existing?.description ?? "");
  const [saved, setSaved] = useState(false);

  const submit = () => {
    setSaved(false);
    saveReview.mutate({ wineId, rating, description }, { onSuccess: () => setSaved(true) });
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

  const slots = useMemo(
    () => (units.data ?? []).flatMap((unit) => unit.slots.map((slot) => ({ ...slot, unitName: unit.name }))),
    [units.data]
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
  panel: {
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: "column",
    backgroundColor: theme.colors.background,
    borderColor: theme.colors.border,
  },
  panelScroll: { flex: 1 },
  panelDesktop: {
    width: 560,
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
    flexWrap: "wrap",
    gap: theme.space.sm,
  },
  labelPhoto: {
    width: "100%",
    height: 200,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
  },
  consumeEditRow: { gap: theme.space.sm, marginTop: theme.space.sm },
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
  notes: { minHeight: 72 },
  flex: { flexGrow: 1, flexBasis: 0, minWidth: 140 },
  narrow: { width: 110 },
  purchaseEditor: { gap: theme.space.sm, paddingVertical: theme.space.sm },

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
