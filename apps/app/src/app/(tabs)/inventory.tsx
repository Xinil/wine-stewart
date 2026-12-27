import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import type { WineColor, WineListItem } from "@wine-stewart/shared";
import { QuickAddModal } from "../../components/quick-add-modal";
import { QuickConsumeModal } from "../../components/quick-consume-modal";
import { WineDetailModal } from "../../components/wine-detail-modal";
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
import { formatMoney, formatRating, wineLabel } from "../../lib/format";
import { useRefreshCellar, useStorageUnits, useWines } from "../../lib/queries";
import { useIsDesktop } from "../../lib/use-responsive";
import { registerScrollToTop } from "../../lib/scroll-registry";
import { usePathname } from "expo-router";
import {
  COLOR_OPTIONS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  filterWines,
  quantityFor,
  sortWines,
  toggleDirection,
  type SortDirection,
  type SortKey,
  type StatusFilter,
} from "../../lib/wine-filters";
import { theme } from "../../theme";

export default function InventoryScreen() {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const { activeMembership, apiBaseUrl, token } = useAuth();
  const winesQuery = useWines();
  const unitsQuery = useStorageUnits();

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("in_stock");
  const [colors, setColors] = useState<WineColor[]>([]);
  const [unitId, setUnitId] = useState<string | null>(null);
  const [readyOnly, setReadyOnly] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [selectedWineId, setSelectedWineId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [consumeOpen, setConsumeOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);

  const canWrite = activeMembership ? activeMembership.role !== "viewer" : false;
  const { refreshing, refresh } = useRefreshCellar();

  const listRef = useRef<FlatList<WineListItem>>(null);
  const pathname = usePathname();

  useEffect(() => {
    return registerScrollToTop(pathname, () => {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    });
  }, [pathname]);

  const exportCsv = async () => {
    if (!token || !activeMembership) return;
    setExporting(true);
    setExportNote(null);
    try {
      const response = await fetch(
        `${apiBaseUrl}/inventories/${activeMembership.inventoryId}/export.csv`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!response.ok) throw new Error(`Export failed (${response.status})`);
      const csv = await response.text();
      const stamp = new Date().toISOString().slice(0, 10);

      if (Platform.OS === "web" && typeof document !== "undefined") {
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `wine-stewart-${stamp}.csv`;
        anchor.click();
        URL.revokeObjectURL(url);
        setExportNote(`Exported ${activeMembership.inventoryName} to CSV.`);
      } else {
        await Share.share({ message: csv, title: `Wine Stewart ${stamp}.csv` });
        setExportNote("Share sheet opened with the CSV.");
      }
    } catch (err) {
      setExportNote(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const currentYear = new Date().getFullYear();
  const wines = winesQuery.data ?? [];

  const unitSlotCodes = useMemo(() => {
    if (!unitId) return null;
    const unit = unitsQuery.data?.find((entry) => entry.id === unitId);
    return unit ? unit.slots.map((slot) => slot.displayCode) : [];
  }, [unitId, unitsQuery.data]);

  const availableColors = useMemo(
    () => COLOR_OPTIONS.filter((option) => wines.some((wine) => wine.color === option.value)),
    [wines]
  );

  const visible = useMemo(() => {
    const filtered = filterWines(wines, {
      query,
      status,
      colors,
      unitSlotCodes,
      readyOnly,
      currentYear,
    });
    return sortWines(filtered, sortKey, sortDirection, status);
  }, [wines, query, status, colors, unitSlotCodes, readyOnly, currentYear, sortKey, sortDirection]);

  if (!activeMembership) {
    return (
      <Screen>
        <EmptyState
          title="No cellar yet"
          body="Once someone invites you to a cellar, its bottles show up here."
          action={<Button label="Open settings" onPress={() => router.push("/settings")} />}
        />
      </Screen>
    );
  }

  if (winesQuery.isLoading) {
    return (
      <Screen>
        <ActivityIndicator color={theme.colors.accent} />
      </Screen>
    );
  }

  if (winesQuery.isError) {
    return (
      <Screen>
        <Banner message={errorMessage(winesQuery.error)} />
        <Button label="Try again" variant="secondary" onPress={() => void winesQuery.refetch()} />
      </Screen>
    );
  }

  const toggleColor = (color: WineColor) =>
    setColors((current) =>
      current.includes(color) ? current.filter((value) => value !== color) : [...current, color]
    );

  const clearFilters = () => {
    setQuery("");
    setStatus("in_stock");
    setColors([]);
    setUnitId(null);
    setReadyOnly(false);
  };

  const filtersActive =
    query.trim().length > 0 ||
    colors.length > 0 ||
    unitId !== null ||
    readyOnly ||
    status !== "in_stock";

  function selectSort(key: SortKey) {
    if (sortKey === key) {
      setSortDirection((current) => toggleDirection(current));
    } else {
      setSortKey(key);
      setSortDirection(key === "name" ? "asc" : "desc");
    }
  }

  const statusLabel = STATUS_OPTIONS.find((option) => option.value === status)?.label ?? "";
  const header = (
    <View style={styles.header}>
      <View style={styles.heading}>
        <SectionTitle>{activeMembership.inventoryName}</SectionTitle>
        <Title>Inventory</Title>
        <Muted>
          {visible.length} of {wines.length} wine{wines.length === 1 ? "" : "s"}
          {status !== "all" ? ` · ${statusLabel}` : ""}
        </Muted>
        <View style={styles.actions}>
          {canWrite ? (
            <>
              <Button label="+ Add Wine" style={styles.actionButton} onPress={() => setAddOpen(true)} />
              <Button
                label="Consume Bottle"
                variant="secondary"
                style={styles.actionButton}
                onPress={() => setConsumeOpen(true)}
              />
            </>
          ) : null}
        </View>
      </View>

      <TextField
        label="Search"
        value={query}
        onChangeText={setQuery}
        placeholder="Producer, wine, varietal, region or slot code (K 3)"
        autoCapitalize="none"
        autoCorrect={false}
        clearable
        clearLabel="Clear search"
      />

      <View style={styles.group}>
        <SectionTitle>Status</SectionTitle>
        <Row gap={6}>
          {STATUS_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={status === option.value}
              onPress={() => setStatus(option.value)}
            />
          ))}
        </Row>
      </View>

      {availableColors.length > 1 ? (
        <View style={styles.group}>
          <SectionTitle>Colour</SectionTitle>
          <Row gap={6}>
            {availableColors.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                selected={colors.includes(option.value)}
                onPress={() => toggleColor(option.value)}
              />
            ))}
          </Row>
        </View>
      ) : null}

      {(unitsQuery.data ?? []).length > 0 ? (
        <View style={styles.group}>
          <SectionTitle>Storage unit</SectionTitle>
          <Row gap={6}>
            <Chip label="Any" selected={unitId === null} onPress={() => setUnitId(null)} />
            {(unitsQuery.data ?? []).map((unit) => (
              <Chip
                key={unit.id}
                label={unit.name}
                selected={unitId === unit.id}
                onPress={() => setUnitId(unitId === unit.id ? null : unit.id)}
              />
            ))}
          </Row>
        </View>
      ) : null}

      <Row gap={6}>
        <Chip
          label="Ready to drink"
          selected={readyOnly}
          onPress={() => setReadyOnly((current) => !current)}
        />
        {filtersActive ? (
          <Chip label="Clear filters" selected={false} onPress={clearFilters} />
        ) : null}
      </Row>

      <View style={styles.group}>
        <SectionTitle>Sort by</SectionTitle>
        <Row gap={6}>
          {SORT_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={sortKey === option.value}
              onPress={() => selectSort(option.value)}
            />
          ))}
          <Chip
            label={sortDirection === "asc" ? "Ascending ↑" : "Descending ↓"}
            selected={false}
            onPress={() => setSortDirection((current) => toggleDirection(current))}
          />
        </Row>
      </View>

      {isDesktop ? (
        <View style={styles.tableHeader}>
          <Pressable style={styles.nameCell} onPress={() => selectSort("name")}>
            <Text style={[styles.tableHeaderLabel, sortKey === "name" ? styles.tableHeaderActive : null]}>
              Producer / Name
            </Text>
          </Pressable>
          <HeaderCell
            label="Vintage"
            width={78}
            align="right"
            active={sortKey === "vintage"}
            onPress={() => selectSort("vintage")}
          />
          <HeaderCell
            label="Qty"
            width={56}
            align="right"
            active={sortKey === "qty"}
            onPress={() => selectSort("qty")}
          />
          <HeaderCell
            label="Cost"
            width={90}
            align="right"
            active={sortKey === "avgPrice"}
            onPress={() => selectSort("avgPrice")}
          />
          <HeaderCell
            label="Rating"
            width={76}
            align="right"
            active={sortKey === "rating"}
            onPress={() => selectSort("rating")}
          />
          <View style={styles.slotsCell}>
            <Text style={styles.tableHeaderLabel}>Slots</Text>
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen scroll={false}>
      <FlatList
        ref={listRef}
        testID="inventory-list"
        data={visible}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) =>
          isDesktop ? (
            <DesktopRow wine={item} status={status} onPress={() => setSelectedWineId(item.id)} />
          ) : (
            <MobileCard wine={item} status={status} onPress={() => setSelectedWineId(item.id)} />
          )
        }
        ListHeaderComponent={header}
        ListHeaderComponentStyle={styles.headerWrap}
        ListEmptyComponent={
          <Card>
            <Muted>
              {wines.length === 0
                ? "No bottles yet. Add a storage unit from Settings, then log your first purchase."
                : "Nothing matches those filters. Try clearing the search or status."}
            </Muted>
          </Card>
        }
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListFooterComponent={
          <View style={styles.dataFooter} testID="data-actions">
            <Muted>Data</Muted>
            <Row gap={theme.space.sm}>
              {canWrite ? (
                <Button
                  label="Import"
                  variant="ghost"
                  onPress={() => router.push("/import")}
                />
              ) : null}
              <Button
                label={exporting ? "Exporting…" : "Export"}
                variant="ghost"
                loading={exporting}
                onPress={() => void exportCsv()}
              />
            </Row>
            {exportNote ? <Muted>{exportNote}</Muted> : null}
          </View>
        }
        contentContainerStyle={styles.listContent}
        style={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={theme.colors.accent}
            colors={[theme.colors.accent]}
          />
        }
        keyboardShouldPersistTaps="handled"
      />

      <WineDetailModal wineId={selectedWineId} onClose={() => setSelectedWineId(null)} />
      <QuickAddModal visible={addOpen} onClose={() => setAddOpen(false)} />
      <QuickConsumeModal visible={consumeOpen} onClose={() => setConsumeOpen(false)} />
    </Screen>
  );
}

function HeaderCell({
  label,
  width,
  active,
  align = "left",
  onPress,
}: {
  label: string;
  width: number;
  active: boolean;
  align?: "left" | "right";
  onPress: () => void;
}) {
  return (
    <Pressable style={{ width }} onPress={onPress}>
      <Text
        style={[
          styles.tableHeaderLabel,
          align === "right" ? styles.alignRight : null,
          active ? styles.tableHeaderActive : null,
        ]}
      >
        {label}
        {active ? " ⇅" : ""}
      </Text>
    </Pressable>
  );
}

function Cell({
  children,
  width,
  align = "left",
}: {
  children: ReactNode;
  width: number;
  align?: "left" | "right";
}) {
  return (
    <Text style={[styles.cell, align === "right" ? styles.alignRight : null, { width }]}>
      {children}
    </Text>
  );
}

function DesktopRow({
  wine,
  status,
  onPress,
}: {
  wine: WineListItem;
  status: StatusFilter;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.desktopRow, pressed ? styles.rowPressed : null]}
    >
      <View style={styles.nameCell}>
        <Text style={styles.wineName} numberOfLines={1}>
          {wineLabel(wine.producer, wine.name)}
        </Text>
        <Muted numberOfLines={1}>
          {[wine.varietal, wine.region, wine.country].filter(Boolean).join(" · ")}
        </Muted>
      </View>
      <Cell width={78} align="right">
        {wine.vintage ?? "—"}
      </Cell>
      <Cell width={56} align="right">
        {String(quantityFor(wine, status))}
      </Cell>
      <Cell width={90} align="right">
        {formatMoney(wine.avgPrice)}
      </Cell>
      <Cell width={76} align="right">
        {formatRating(wine.sharedAvgRating)}
      </Cell>
      <View style={styles.slotsCell}>
        <Row gap={4}>
          {wine.slotBadges.slice(0, 3).map((code) => (
            <Badge key={code} label={code} />
          ))}
          {wine.slotBadges.length > 3 ? <Badge label={`+${wine.slotBadges.length - 3}`} /> : null}
          {wine.slotBadges.length === 0 ? <Muted>—</Muted> : null}
        </Row>
      </View>
    </Pressable>
  );
}

function MobileCard({
  wine,
  status,
  onPress,
}: {
  wine: WineListItem;
  status: StatusFilter;
  onPress: () => void;
}) {
  const quantity = quantityFor(wine, status);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.mobileCard, pressed ? styles.rowPressed : null]}
    >
      <View style={styles.rowBetween}>
        <View style={styles.mobileTitle}>
          <Body style={styles.wineName}>
            {wineLabel(wine.producer, wine.name)}
          </Body>
          <Muted>{[wine.vintage, wine.varietal, wine.region].filter(Boolean).join(" · ")}</Muted>
        </View>
        <Badge label={String(quantity)} tone={quantity > 0 ? "success" : "muted"} />
      </View>

      <Row gap={4}>
        {wine.slotBadges.slice(0, 4).map((code) => (
          <Badge key={code} label={code} />
        ))}
        {wine.slotBadges.length > 4 ? <Badge label={`+${wine.slotBadges.length - 4}`} /> : null}
      </Row>

      <Row style={styles.mobileFooter} gap={theme.space.md}>
        <Text style={styles.meta}>Cost {formatMoney(wine.avgPrice)}</Text>
        <Text style={styles.meta}>Rating {formatRating(wine.sharedAvgRating)}</Text>
      </Row>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, width: "100%", maxWidth: 1180, alignSelf: "center" },
  listContent: { padding: theme.space.lg, paddingBottom: 120 },
  header: { gap: theme.space.md },
  headerWrap: { marginBottom: theme.space.md },
  heading: { gap: theme.space.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  actionButton: { flexGrow: 1, flexBasis: 0, minWidth: 140 },
  group: { gap: 6 },
  dataFooter: {
    marginTop: theme.space.lg,
    paddingTop: theme.space.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    gap: theme.space.sm,
  },
  separator: { height: theme.space.sm },

  tableHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    paddingHorizontal: theme.space.md,
    paddingVertical: theme.space.sm,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  tableHeaderLabel: {
    color: theme.colors.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  tableHeaderActive: { color: theme.colors.accent },

  desktopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    paddingHorizontal: theme.space.md,
    paddingVertical: theme.space.sm,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  rowPressed: { opacity: 0.85 },
  nameCell: { flex: 1, minWidth: 200, gap: 2 },
  slotsCell: { paddingLeft: theme.space.sm, flex: 1, minWidth: 140 },
  wineName: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600" },
  alignRight: { textAlign: "right", width: "100%" },
  // keeps a right-aligned number from touching the next column
  cell: {
    color: theme.colors.text,
    fontSize: theme.font.sm,
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },

  mobileCard: {
    gap: theme.space.sm,
    padding: theme.space.md,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.space.sm,
  },
  mobileTitle: { flexShrink: 1, gap: 2 },
  mobileFooter: { gap: theme.space.md },
  meta: { color: theme.colors.muted, fontSize: theme.font.xs },
});
