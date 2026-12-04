import { useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import type { WineListItem } from "@wine-stewart/shared";
import {
  Badge,
  Banner,
  Body,
  Button,
  Card,
  Chip,
  EmptyState,
  Muted,
  Row,
  Screen,
  SectionTitle,
  TextField,
  Title,
} from "../../components/ui";
import { errorMessage } from "../../lib/api-client";
import { useAuth } from "../../lib/auth-context";
import { formatMoney, formatRating } from "../../lib/format";
import { useWines } from "../../lib/queries";
import { theme } from "../../theme";

type StatusFilter = "all" | "in_stock" | "ordered" | "consumed";

function matchesStatus(wine: WineListItem, status: StatusFilter): boolean {
  if (status === "all") return true;
  if (status === "in_stock") return wine.inStockCount > 0;
  if (status === "ordered") return wine.orderedCount > 0;
  return wine.consumedCount > 0;
}

function matchesQuery(wine: WineListItem, query: string): boolean {
  if (!query) return true;
  const haystack = [
    wine.producer,
    wine.name,
    wine.varietal,
    wine.region ?? "",
    wine.country ?? "",
    ...wine.slotBadges,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
}

export default function InventoryScreen() {
  const router = useRouter();
  const { activeMembership } = useAuth();
  const wines = useWines();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");

  const filtered = useMemo(() => {
    const list = wines.data ?? [];
    return list.filter((wine) => matchesStatus(wine, status) && matchesQuery(wine, query.trim()));
  }, [wines.data, query, status]);

  if (!activeMembership) {
    return (
      <Screen>
        <EmptyState
          title="No cellar yet"
          body="Once someone invites you to a cellar, its bottles show up here."
          action={<Button label="Open profile" onPress={() => router.push("/profile")} />}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={styles.heading}>
        <SectionTitle>{activeMembership.inventoryName}</SectionTitle>
        <Title>Inventory</Title>
      </View>

      <TextField
        label="Search"
        value={query}
        onChangeText={setQuery}
        placeholder="Producer, wine, varietal or slot code"
        autoCapitalize="none"
      />

      <Row>
        {(
          [
            ["all", "All"],
            ["in_stock", "In stock"],
            ["ordered", "Ordered"],
            ["consumed", "Consumed"],
          ] as const
        ).map(([value, label]) => (
          <Chip
            key={value}
            label={label}
            selected={status === value}
            onPress={() => setStatus(value)}
          />
        ))}
      </Row>

      {wines.isLoading ? <ActivityIndicator color={theme.colors.accent} /> : null}
      {wines.isError ? <Banner message={errorMessage(wines.error)} /> : null}

      {wines.data && filtered.length === 0 ? (
        <Card>
          <Muted>
            {wines.data.length === 0
              ? "No bottles yet. Add a storage unit from Profile, then log your first purchase."
              : "Nothing matches that search or filter."}
          </Muted>
        </Card>
      ) : null}

      {filtered.map((wine) => (
        <Card key={wine.id} style={styles.wineCard}>
          <View style={styles.wineHeader}>
            <View style={styles.wineTitle}>
              <Body style={styles.wineName}>
                {wine.producer} · {wine.name}
              </Body>
              <Muted>
                {[wine.vintage, wine.varietal, wine.region, wine.country]
                  .filter(Boolean)
                  .join(" · ")}
              </Muted>
            </View>
            <Badge label={`${wine.inStockCount} in stock`} tone={wine.inStockCount > 0 ? "success" : "muted"} />
          </View>

          <Row gap={theme.space.xs}>
            {wine.slotBadges.map((code) => (
              <Badge key={code} label={code} />
            ))}
            {wine.orderedCount > 0 ? <Badge label={`${wine.orderedCount} ordered`} tone="accent" /> : null}
            {wine.consumedCount > 0 ? <Badge label={`${wine.consumedCount} consumed`} /> : null}
          </Row>

          <Row style={styles.wineFooter}>
            <Text style={styles.meta}>Avg {formatMoney(wine.avgPrice)}</Text>
            <Text style={styles.meta}>My rating {formatRating(wine.myRating)}</Text>
            <Text style={styles.meta}>Cellar {formatRating(wine.sharedAvgRating)}</Text>
          </Row>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: theme.space.xs, paddingTop: theme.space.sm },
  wineCard: { gap: theme.space.sm },
  wineHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.space.md,
  },
  wineTitle: { flexShrink: 1, gap: 2 },
  wineName: { fontWeight: "600" },
  wineFooter: { gap: theme.space.md },
  meta: { color: theme.colors.muted, fontSize: theme.font.xs },
});
