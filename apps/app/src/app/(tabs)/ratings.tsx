import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { WineListItem } from "@wine-stewart/shared";
import { WineDetailModal } from "../../components/wine-detail-modal";
import {
  Badge,
  Body,
  Card,
  Chip,
  Muted,
  Row,
  Screen,
  SectionTitle,
  TextField,
  Title,
} from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { formatDate, formatRating, wineLabel } from "../../lib/format";
import { useWines } from "../../lib/queries";
import { matchesSearch } from "../../lib/wine-filters";
import { theme } from "../../theme";

type Scope = "mine" | "all";

/**
 * Every wine you have an opinion about — including bottles that are long gone (a restaurant wine
 * logged with "Drank it" has no stock but still has a rating). Selecting one opens the usual wine
 * modal, which carries the review history for that vintage.
 */
export default function RatingsScreen() {
  const { activeMembership } = useAuth();
  const winesQuery = useWines();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>("mine");
  const [selectedWineId, setSelectedWineId] = useState<string | null>(null);

  const rated = useMemo(() => {
    const all = winesQuery.data ?? [];
    return all
      .filter((wine) =>
        scope === "mine"
          ? wine.myRating !== null
          : wine.myRating !== null || wine.sharedAvgRating !== null
      )
      .filter((wine) => matchesSearch(wine, query))
      .sort((left, right) => {
        const leftDate = left.myReviewDate ?? "";
        const rightDate = right.myReviewDate ?? "";
        if (leftDate !== rightDate) return rightDate.localeCompare(leftDate);
        return wineLabel(left.producer, left.name).localeCompare(wineLabel(right.producer, right.name));
      });
  }, [winesQuery.data, query, scope]);

  const total = (winesQuery.data ?? []).length;

  return (
    <Screen>
      <View style={styles.heading}>
        <SectionTitle>{activeMembership?.inventoryName ?? "Cellar"}</SectionTitle>
        <Title>Ratings</Title>
        <Muted>
          {rated.length} of {total} wine{total === 1 ? "" : "s"} · search past and present bottles
        </Muted>
      </View>

      <TextField
        label="Search"
        value={query}
        onChangeText={setQuery}
        placeholder="Producer, wine, varietal, region or slot code"
        autoCapitalize="none"
        autoCorrect={false}
        clearable
        clearLabel="Clear search"
        testID="ratings-search"
      />

      <Row gap={6}>
        <Chip label="My ratings" selected={scope === "mine"} onPress={() => setScope("mine")} />
        <Chip label="All rated" selected={scope === "all"} onPress={() => setScope("all")} />
      </Row>

      {winesQuery.isLoading ? <Muted>Loading…</Muted> : null}

      {!winesQuery.isLoading && rated.length === 0 ? (
        <Card>
          <Muted>
            {scope === "mine"
              ? "No ratings yet. Rate a wine from Home, or scan a label with “Drank it”."
              : "Nothing in this cellar has been rated yet."}
          </Muted>
        </Card>
      ) : null}

      {rated.map((wine) => (
        <RatingCard key={wine.id} wine={wine} onPress={() => setSelectedWineId(wine.id)} />
      ))}

      <WineDetailModal wineId={selectedWineId} onClose={() => setSelectedWineId(null)} />
    </Screen>
  );
}

function RatingCard({ wine, onPress }: { wine: WineListItem; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      testID="rating-card"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed ? styles.cardPressed : null]}
    >
      <View style={styles.rowBetween}>
        <View style={styles.titleBlock}>
          <Body style={styles.name}>{wineLabel(wine.producer, wine.name)}</Body>
          <Muted>
            {[wine.vintage, wine.varietal, wine.region].filter(Boolean).join(" · ")}
          </Muted>
        </View>
        {wine.myRating !== null ? (
          <Badge label={`Mine ${formatRating(wine.myRating)}`} tone="accent" />
        ) : (
          <Badge label={`Cellar ${formatRating(wine.sharedAvgRating)}`} />
        )}
      </View>

      <Row gap={theme.space.sm} style={styles.metaRow}>
        {wine.myRating !== null ? (
          <Text style={styles.meta}>
            Rated {wine.myReviewDate ? formatDate(wine.myReviewDate) : "—"}
          </Text>
        ) : null}
        {wine.myRating !== null && wine.sharedAvgRating !== null ? (
          <Text style={styles.meta}>Cellar avg {formatRating(wine.sharedAvgRating)}</Text>
        ) : null}
        <Text style={styles.meta}>
          {wine.inStockCount} in stock · {wine.consumedCount} consumed
        </Text>
      </Row>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { gap: theme.space.xs },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.md,
    gap: theme.space.xs,
  },
  cardPressed: { opacity: 0.85 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm },
  titleBlock: { flexShrink: 1, gap: 2 },
  name: { fontWeight: "600" },
  metaRow: { flexWrap: "wrap" },
  meta: { color: theme.colors.muted, fontSize: theme.font.xs },
});
