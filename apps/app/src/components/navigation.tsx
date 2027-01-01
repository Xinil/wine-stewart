import { usePathname, useRouter } from "expo-router";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../lib/auth-context";
import { useIsDesktop } from "../lib/use-responsive";
import { theme } from "../theme";
import { InventorySwitcher } from "./inventory-switcher";
import { scrollActiveScreenToTop } from "../lib/scroll-registry";
import { useRefreshCellar } from "../lib/queries";

type NavHref = "/home" | "/inventory" | "/ratings" | "/settings" | "/admin";

interface NavItem {
  href: NavHref;
  label: string;
  monogram: string;
}

const BASE_NAV: NavItem[] = [
  { href: "/home", label: "Home", monogram: "H" },
  { href: "/inventory", label: "Inventory", monogram: "I" },
  { href: "/ratings", label: "Ratings", monogram: "R" },
  { href: "/settings", label: "Settings", monogram: "S" },
];

/** The admin tab only exists for the single instance admin. */
function navItems(isInstanceAdmin: boolean): NavItem[] {
  return isInstanceAdmin ? [...BASE_NAV, { href: "/admin", label: "Admin", monogram: "A" }] : BASE_NAV;
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <View style={styles.brand}>
      <Image
        testID="brand-mark"
        source={require("../../assets/images/brand/logo.png")}
        style={[styles.brandMark, compact ? styles.brandMarkCompact : null]}
        accessibilityIgnoresInvertColors
      />
      <Text style={[styles.brandText, compact ? styles.brandTextCompact : null]}>Wine Stewart</Text>
    </View>
  );
}

function isActive(pathname: string, href: NavHref): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SideRail() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, activeMembership, isInstanceAdmin } = useAuth();

  return (
    <View testID="side-rail" style={styles.rail}>
      <View style={styles.railBrand}>
        <Brand />
        <Text style={styles.railTagline}>Cellar journal</Text>
      </View>

      <View style={styles.railNav}>
        {navItems(isInstanceAdmin).map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Pressable
              key={item.href}
              accessibilityRole="link"
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (isActive(pathname, item.href)) {
                  scrollActiveScreenToTop(pathname);
                  return;
                }
                router.push(item.href);
              }}
              style={({ pressed }) => [
                styles.railItem,
                active ? styles.railItemActive : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text style={[styles.railMonogram, active ? styles.railMonogramActive : null]}>
                {item.monogram}
              </Text>
              <Text style={[styles.railLabel, active ? styles.railLabelActive : null]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.railFooter}>
        <Text style={styles.railUser} numberOfLines={1}>
          {user?.displayName ?? "Signed in"}
        </Text>
        <Text style={styles.railMeta} numberOfLines={1}>
          {activeMembership ? activeMembership.inventoryName : "No cellar"}
        </Text>
      </View>
    </View>
  );
}

export function BottomBar() {
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isInstanceAdmin } = useAuth();

  return (
    <View testID="bottom-bar" style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {navItems(isInstanceAdmin).map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <Pressable
            key={item.href}
            accessibilityRole="link"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (isActive(pathname, item.href)) {
                scrollActiveScreenToTop(pathname);
                return;
              }
              router.push(item.href);
            }}
            style={({ pressed }) => [
              styles.bottomItem,
              pressed ? styles.pressed : null,
            ]}
          >
            <View style={[styles.bottomDot, active ? styles.bottomDotActive : null]} />
            <Text style={[styles.bottomLabel, active ? styles.bottomLabelActive : null]}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function AppHeader() {
  const isDesktop = useIsDesktop();
  const { refreshing, refresh } = useRefreshCellar();

  return (
    <View style={[styles.header, isDesktop ? styles.headerDesktop : null]}>
      {isDesktop ? <Text style={styles.headerLabel}>Cellar overview</Text> : <Brand compact />}
      <View style={styles.headerRight}>
        {/* Pull-to-refresh is native-only; this button is the manual refresh on web/desktop. */}
        <Pressable
          testID="refresh-button"
          accessibilityRole="button"
          accessibilityLabel="Refresh"
          hitSlop={10}
          onPress={() => void refresh()}
          style={({ pressed }) => [styles.refreshButton, pressed ? styles.pressed : null]}
        >
          <Text style={styles.refreshGlyph}>{refreshing ? "…" : "⟳"}</Text>
        </Pressable>
        <InventorySwitcher />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", gap: 8 },
  brandMark: { width: 24, height: 24, borderRadius: 7 },
  brandMarkCompact: { width: 20, height: 20, borderRadius: 6 },
  brandText: { color: theme.colors.text, fontSize: theme.font.lg, fontWeight: "700", letterSpacing: -0.3 },
  brandTextCompact: { fontSize: theme.font.md },

  rail: {
    width: 232,
    borderRightWidth: 1,
    borderRightColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.space.md,
    paddingVertical: theme.space.lg,
    gap: theme.space.lg,
  },
  railBrand: { gap: 2, paddingHorizontal: theme.space.sm },
  railTagline: { color: theme.colors.muted, fontSize: theme.font.xs },
  railNav: { gap: 4 },
  railItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    paddingVertical: 10,
    paddingHorizontal: theme.space.sm,
    borderRadius: theme.radius.md,
    borderLeftWidth: 2,
    borderLeftColor: "transparent",
  },
  railItemActive: { backgroundColor: theme.colors.surfaceAlt, borderLeftColor: theme.colors.accent },
  railMonogram: {
    width: 24,
    height: 24,
    borderRadius: 12,
    textAlign: "center",
    lineHeight: 24,
    backgroundColor: theme.colors.surfaceAlt,
    color: theme.colors.muted,
    fontSize: theme.font.xs,
    fontWeight: "700",
    overflow: "hidden",
  },
  railMonogramActive: { backgroundColor: theme.colors.accent, color: theme.colors.accentText },
  railLabel: { color: theme.colors.muted, fontSize: theme.font.sm, fontWeight: "600" },
  railLabelActive: { color: theme.colors.text },
  railFooter: {
    marginTop: "auto",
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: theme.space.md,
    paddingHorizontal: theme.space.sm,
  },
  railUser: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600" },
  railMeta: { color: theme.colors.muted, fontSize: theme.font.xs },

  pressed: { opacity: 0.8 },

  bottomBar: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    paddingTop: 8,
  },
  bottomItem: { flex: 1, alignItems: "center", gap: 4, paddingVertical: 6 },
  bottomDot: { width: 18, height: 3, borderRadius: 2, backgroundColor: "transparent" },
  bottomDotActive: { backgroundColor: theme.colors.accent },
  bottomLabel: { color: theme.colors.muted, fontSize: theme.font.xs, fontWeight: "600" },
  bottomLabelActive: { color: theme.colors.text },

  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
    paddingHorizontal: theme.space.lg,
    paddingVertical: theme.space.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.background,
  },
  headerDesktop: { paddingVertical: theme.space.md },
  headerRight: { flexDirection: "row", alignItems: "center", gap: theme.space.sm, flexShrink: 1, minWidth: 0 },
  refreshButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  refreshGlyph: { color: theme.colors.muted, fontSize: 16, lineHeight: 18 },
  headerLabel: {
    color: theme.colors.muted,
    fontSize: theme.font.xs,
    fontWeight: "700",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
});
