import { useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import type { ActivityItem } from "@wine-stewart/shared";
import { QuickAddModal } from "../../components/quick-add-modal";
import { QuickConsumeModal } from "../../components/quick-consume-modal";
import { RatingModal } from "../../components/rating-modal";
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
  Stat,
  Title,
} from "../../components/ui";
import { errorMessage } from "../../lib/api-client";
import { useAuth } from "../../lib/auth-context";
import { useRefreshCellar } from "../../lib/queries";
import { formatDate, formatMoney, pluralize, wineLabel } from "../../lib/format";
import { useSummary } from "../../lib/queries";
import { theme } from "../../theme";

const activityLabel: Record<ActivityItem["type"], string> = {
  bottle_added: "Added",
  bottle_consumed: "Consumed",
  review: "Reviewed",
};

type ActivityFilter = "all" | "added" | "consumed";

const ACTIVITY_FILTERS: { value: ActivityFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "added", label: "Added" },
  { value: "consumed", label: "Consumed" },
];

function matchesActivityFilter(item: ActivityItem, filter: ActivityFilter): boolean {
  if (filter === "all") return true;
  if (filter === "added") return item.type === "bottle_added";
  return item.type === "bottle_consumed";
}

export default function HomeScreen() {
  const router = useRouter();
  const { activeMembership } = useAuth();
  const summary = useSummary();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickConsumeOpen, setQuickConsumeOpen] = useState(false);
  const [ratingOpen, setRatingOpen] = useState(false);
  const { refreshing, refresh } = useRefreshCellar();
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");

  const canManageBottles =
    activeMembership?.role === "owner" || activeMembership?.role === "editor";

  const activity = useMemo(
    () =>
      (summary.data?.recentActivity ?? [])
        .filter((item) => matchesActivityFilter(item, activityFilter))
        .slice(0, 15),
    [summary.data?.recentActivity, activityFilter]
  );

  if (!activeMembership) {
    return (
      <Screen refreshing={refreshing} onRefresh={refresh}>
        <EmptyState
          title="No cellar yet"
          body="Your account is active, but no cellar has been shared with you. Ask an owner for an invite, or create your own storage once you have access."
          action={<Button label="Open settings" onPress={() => router.push("/settings")} />}
        />
      </Screen>
    );
  }

  if (summary.isLoading) {
    return (
      <Screen>
        <ActivityIndicator color={theme.colors.accent} />
      </Screen>
    );
  }

  if (summary.isError) {
    return (
      <Screen>
        <Banner message={errorMessage(summary.error)} />
        <Button label="Try again" variant="secondary" onPress={() => void summary.refetch()} />
      </Screen>
    );
  }

  const data = summary.data;
  if (!data) return null;

  const totalForBars = Math.max(
    1,
    data.byUnit.reduce((sum, entry) => sum + entry.count, 0)
  );

  return (
    <Screen>
      <View style={styles.heading}>
        <SectionTitle>{activeMembership.inventoryName}</SectionTitle>
        <Title>Cellar overview</Title>
        <Muted>
          {pluralize(data.counts.inStock, "bottle")} in stock ·{" "}
          {pluralize(activeMembership.memberCount, "member")}
        </Muted>
      </View>

      {/* Quick actions stay hidden for viewers, who cannot move stock. */}
      {canManageBottles ? (
        <Row gap={theme.space.sm} style={styles.quickActions}>
          <Button label="+ Add Wine" onPress={() => setQuickAddOpen(true)} />
          <Button label="Consume Bottle" variant="secondary" onPress={() => setQuickConsumeOpen(true)} />
          <Button label="Rate a wine" variant="secondary" onPress={() => setRatingOpen(true)} />
        </Row>
      ) : null}

      <Card>
        <Stat
          label="Total inventory valuation"
          value={formatMoney(data.valuation.total)}
          hint="Weighted average price per bottle × bottles in stock"
        />
      </Card>

      <Row gap={theme.space.md} style={styles.stats}>
        <Card style={styles.statCard}>
          <Stat label="In stock" value={String(data.counts.inStock)} hint={`${data.counts.ordered} ordered`} />
        </Card>
        <Card style={styles.statCard}>
          <Stat
            label="Ready to drink"
            value={String(data.drinkingWindow.ready)}
            hint={`Window check ${data.drinkingWindow.currentYear}`}
          />
        </Card>
        <Card style={styles.statCard}>
          <Stat label="Consumed" value={String(data.counts.consumed)} hint="All time" />
        </Card>
      </Row>

      {data.byColor.length > 0 ? (
        <Card title="By colour">
          <Row gap={6}>
            {data.byColor.map((entry) => (
              <Badge key={entry.color} label={`${entry.color.replace("_", " ")} · ${entry.count}`} />
            ))}
          </Row>
        </Card>
      ) : null}

      {data.byUnit.length > 0 ? (
        <Card title="By storage unit">
          {data.byUnit.map((entry) => (
            <View key={entry.storageUnitId ?? "unplaced"} style={styles.unitRow}>
              <View style={styles.unitText}>
                <Body style={styles.unitName}>{entry.unitName}</Body>
                <Muted>{pluralize(entry.count, "bottle")}</Muted>
              </View>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    { width: `${Math.round((entry.count / totalForBars) * 100)}%` },
                  ]}
                />
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      <Card title={`Drinking window · ${data.drinkingWindow.currentYear}`}>
        <Row gap={theme.space.md} style={styles.windowRow}>
          <Stat label="Ready" value={String(data.drinkingWindow.ready)} hint="In window or unknown" />
          <Stat label="Too young" value={String(data.drinkingWindow.tooYoung)} hint="Drink from is later" />
          <Stat label="Past peak" value={String(data.drinkingWindow.pastPeak)} hint="Drink by has passed" />
        </Row>
      </Card>

      <Card title="Recent activity">
        <Row gap={6}>
          {ACTIVITY_FILTERS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={activityFilter === option.value}
              onPress={() => setActivityFilter(option.value)}
            />
          ))}
        </Row>

        {activity.length === 0 ? (
          <Muted>
            {data.recentActivity.length === 0
              ? "Nothing has happened in this cellar yet."
              : "Nothing matches that activity filter."}
          </Muted>
        ) : (
          activity.map((item, index) => (
            <View key={`${item.type}-${item.wineId}-${index}`} style={styles.activityRow}>
              <View style={styles.activityText}>
                <Body style={styles.activityWine}>
                  {wineLabel(item.producer, item.name)}
                  {item.vintage ? ` ${item.vintage}` : ""}
                </Body>
                <Muted>
                  {activityLabel[item.type]}
                  {item.displayName ? ` by ${item.displayName}` : ""}
                  {item.detail ? ` · ${item.detail}` : ""} · {formatDate(item.at)}
                </Muted>
              </View>
              <Badge
                label={item.type.replace("bottle_", "")}
                tone={item.type === "review" ? "accent" : "muted"}
              />
            </View>
          ))
        )}
      </Card>

      <QuickAddModal visible={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
      <QuickConsumeModal visible={quickConsumeOpen} onClose={() => setQuickConsumeOpen(false)} />
      <RatingModal visible={ratingOpen} onClose={() => setRatingOpen(false)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  quickActions: { flexWrap: "wrap" },
  heading: { gap: theme.space.xs, paddingTop: theme.space.sm },
  stats: { alignItems: "stretch" },
  statCard: { flexGrow: 1, flexBasis: 200 },
  unitRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.md,
    paddingVertical: theme.space.xs,
  },
  unitText: { width: 150, gap: 2 },
  unitName: { fontSize: theme.font.sm, fontWeight: "600" },
  barTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.surfaceAlt,
    overflow: "hidden",
  },
  barFill: { height: 8, borderRadius: 4, backgroundColor: theme.colors.accent },
  windowRow: { gap: theme.space.xl },
  activityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.md,
    paddingVertical: theme.space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
  },
  activityText: { flexShrink: 1, gap: 2 },
  activityWine: { fontSize: theme.font.sm, fontWeight: "600" },
});
