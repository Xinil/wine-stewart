import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import type { ActivityItem } from "@wine-stewart/shared";
import {
  Badge,
  Banner,
  Body,
  Button,
  Card,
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
import { formatDate, formatMoney, pluralize } from "../../lib/format";
import { useSummary } from "../../lib/queries";
import { theme } from "../../theme";

const activityLabel: Record<ActivityItem["type"], string> = {
  bottle_added: "Added",
  bottle_consumed: "Consumed",
  review: "Reviewed",
};

export default function HomeScreen() {
  const router = useRouter();
  const { activeMembership } = useAuth();
  const summary = useSummary();

  if (!activeMembership) {
    return (
      <Screen>
        <EmptyState
          title="No cellar yet"
          body="Your account is active, but no cellar has been shared with you. Ask an owner for an invite, or create your own storage once you have access."
          action={<Button label="Open profile" onPress={() => router.push("/profile")} />}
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

      <Row gap={theme.space.md} style={styles.stats}>
        <Card style={styles.statCard}>
          <Stat label="Valuation" value={formatMoney(data.valuation.total)} hint="Weighted average" />
        </Card>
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
      </Row>

      {data.byColor.length > 0 ? (
        <Card title="By colour">
          <Row>
            {data.byColor.map((entry) => (
              <Badge key={entry.color} label={`${entry.color.replace("_", " ")} · ${entry.count}`} />
            ))}
          </Row>
        </Card>
      ) : null}

      <Card title="Recent activity">
        {data.recentActivity.length === 0 ? (
          <Muted>Nothing has happened in this cellar yet.</Muted>
        ) : (
          data.recentActivity.map((item, index) => (
            <View key={`${item.type}-${item.wineId}-${index}`} style={styles.activityRow}>
              <View style={styles.activityText}>
                <Body style={styles.activityWine}>
                  {item.producer} · {item.name}
                  {item.vintage ? ` ${item.vintage}` : ""}
                </Body>
                <Muted>
                  {activityLabel[item.type]}
                  {item.displayName ? ` by ${item.displayName}` : ""}
                  {item.detail ? ` · ${item.detail}` : ""} · {formatDate(item.at)}
                </Muted>
              </View>
              <Badge label={item.type.replace("bottle_", "")} tone={item.type === "review" ? "accent" : "muted"} />
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: theme.space.xs, paddingTop: theme.space.sm },
  stats: { alignItems: "stretch" },
  statCard: { flexGrow: 1, flexBasis: 200 },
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
  mono: { fontVariant: ["tabular-nums"] },
});
