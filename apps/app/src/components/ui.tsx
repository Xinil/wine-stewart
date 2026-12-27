import { useEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { usePathname } from "expo-router";
import { registerScrollToTop } from "../lib/scroll-registry";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { MemberRole } from "@wine-stewart/shared";
import { theme } from "../theme";

export function Screen({
  children,
  scroll = true,
  maxWidth = 1180,
  refreshing = false,
  onRefresh,
}: {
  children: ReactNode;
  scroll?: boolean;
  maxWidth?: number;
  /** Enables pull-to-refresh on native (and the header button everywhere). */
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (!scroll) return;
    return registerScrollToTop(pathname, () => {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    });
  }, [pathname, scroll]);

  const inner = (
    <View style={[styles.screenInner, scroll ? null : styles.screenInnerFill, { maxWidth }]}>
      {children}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {scroll ? (
        <ScrollView
          ref={scrollRef}
          testID="screen-scroll"
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={theme.colors.accent}
                colors={[theme.colors.accent]}
              />
            ) : undefined
          }
        >
          {inner}
        </ScrollView>
      ) : (
        inner
      )}
    </SafeAreaView>
  );
}

export function Card({
  children,
  title,
  action,
  style,
}: {
  children: ReactNode;
  title?: string;
  action?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.card, style]}>
      {title || action ? (
        <View style={styles.cardHeader}>
          {title ? <Text style={styles.cardTitle}>{title}</Text> : <View />}
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function Body({
  children,
  style,
  numberOfLines,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  return (
    <Text style={[styles.body, style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}

export function Muted({
  children,
  style,
  numberOfLines,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  return (
    <Text style={[styles.muted, style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}

export function Row({
  children,
  style,
  gap = theme.space.sm,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  gap?: number;
}) {
  return <View style={[styles.row, { gap }, style]}>{children}</View>;
}

export function Divider() {
  return <View style={styles.divider} />;
}

export function Spacer({ size = theme.space.md }: { size?: number }) {
  return <View style={{ height: size }} />;
}

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  label,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  style,
  testID,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const inactive = disabled || loading;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        buttonStyles[variant],
        pressed && !inactive ? styles.buttonPressed : null,
        inactive ? styles.buttonInactive : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === "primary" ? theme.colors.accentText : theme.colors.text} />
      ) : (
        <Text style={[styles.buttonLabel, buttonLabelStyles[variant]]}>{label}</Text>
      )}
    </Pressable>
  );
}

const buttonStyles: Record<ButtonVariant, ViewStyle> = {
  primary: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
  // Outline, not filled: a filled button should only ever mean "this is the primary action".
  secondary: { backgroundColor: "transparent", borderColor: theme.colors.border },
  ghost: { backgroundColor: "transparent", borderColor: theme.colors.border },
  danger: { backgroundColor: "transparent", borderColor: theme.colors.danger },
};

const buttonLabelStyles: Record<ButtonVariant, TextStyle> = {
  primary: { color: theme.colors.accentText },
  secondary: { color: theme.colors.text },
  ghost: { color: theme.colors.muted },
  danger: { color: theme.colors.danger },
};

export function TextField({
  label,
  hint,
  style,
  clearable = false,
  clearLabel = "Clear",
  ...inputProps
}: {
  label: string;
  hint?: string;
  style?: StyleProp<ViewStyle>;
  /** Shows an x that empties the field and returns focus to it, e.g. for search boxes. */
  clearable?: boolean;
  clearLabel?: string;
} & TextInputProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const hasValue = typeof inputProps.value === "string" && inputProps.value.length > 0;

  return (
    <View style={[styles.field, style]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.inputWrap}>
        <TextInput
          ref={inputRef}
          placeholderTextColor={theme.colors.muted}
          style={[styles.input, inputProps.multiline ? styles.inputMultiline : null]}
          {...inputProps}
        />
        {clearable && hasValue ? (
          <Pressable
            testID="field-clear"
            accessibilityRole="button"
            accessibilityLabel={clearLabel}
            onPress={() => {
              inputProps.onChangeText?.("");
              inputRef.current?.focus();
            }}
            style={({ pressed }) => [styles.clearButton, pressed ? styles.clearButtonPressed : null]}
          >
            <Text style={styles.clearGlyph}>×</Text>
          </Pressable>
        ) : null}
      </View>
      {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
  );
}

export function Chip({
  label,
  selected = false,
  onPress,
  disabled = false,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipSelected : null,
        pressed ? styles.chipPressed : null,
        disabled ? styles.buttonInactive : null,
      ]}
    >
      <Text style={[styles.chipLabel, selected ? styles.chipLabelSelected : null]}>{label}</Text>
    </Pressable>
  );
}

const roleTone: Record<MemberRole, { background: string; color: string }> = {
  owner: { background: "rgba(212, 88, 111, 0.18)", color: "#f0a2b1" },
  editor: { background: "rgba(224, 164, 88, 0.16)", color: "#e8c08a" },
  viewer: { background: "rgba(179, 154, 165, 0.16)", color: theme.colors.muted },
};

export function RoleBadge({ role }: { role: MemberRole }) {
  const tone = roleTone[role];
  return (
    <View style={[styles.badge, { backgroundColor: tone.background }]}>
      <Text style={[styles.badgeLabel, { color: tone.color }]}>{role}</Text>
    </View>
  );
}

export function Badge({ label, tone = "muted" }: { label: string; tone?: "muted" | "accent" | "success" }) {
  const background =
    tone === "accent"
      ? "rgba(212, 88, 111, 0.18)"
      : tone === "success"
        ? "rgba(111, 191, 139, 0.16)"
        : "rgba(179, 154, 165, 0.14)";
  const color = tone === "accent" ? "#f0a2b1" : tone === "success" ? theme.colors.success : theme.colors.muted;
  return (
    <View style={[styles.badge, { backgroundColor: background }]}>
      <Text style={[styles.badgeLabel, { color }]}>{label}</Text>
    </View>
  );
}

export function Banner({ message, tone = "error" }: { message: string; tone?: "error" | "info" }) {
  return (
    <View style={[styles.banner, tone === "info" ? styles.bannerInfo : styles.bannerError]}>
      <Text style={[styles.bannerText, tone === "info" ? styles.bannerTextInfo : null]}>{message}</Text>
    </View>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </View>
  );
}

export function ModalCard({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <Row style={styles.modalHeader}>
            <Text style={styles.cardTitle}>{title}</Text>
            <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
              <Text style={styles.modalClose}>Close</Text>
            </Pressable>
          </Row>
          {children}
        </View>
      </View>
    </Modal>
  );
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
      {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  scrollContent: { paddingBottom: 120 },
  screenInner: { width: "100%", alignSelf: "center", padding: theme.space.lg, gap: theme.space.lg },
  screenInnerFill: { flex: 1 },

  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.lg,
    gap: theme.space.md,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
  },
  cardTitle: { color: theme.colors.text, fontSize: theme.font.lg, fontWeight: "600" },

  title: { color: theme.colors.text, fontSize: theme.font.xxl, fontWeight: "700", letterSpacing: -0.5 },
  sectionTitle: {
    color: theme.colors.muted,
    fontSize: theme.font.xs,
    fontWeight: "700",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  body: { color: theme.colors.text, fontSize: theme.font.md, lineHeight: 22 },
  muted: { color: theme.colors.muted, fontSize: theme.font.sm, lineHeight: 20 },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  divider: { height: 1, backgroundColor: theme.colors.border, width: "100%" },

  button: {
    borderRadius: theme.radius.md,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
  },
  buttonPressed: { opacity: 0.82 },
  buttonInactive: { opacity: 0.45 },
  buttonLabel: { fontSize: theme.font.md, fontWeight: "600" },

  field: { gap: 6 },
  fieldLabel: {
    color: theme.colors.muted,
    fontSize: theme.font.xs,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  inputWrap: { position: "relative", justifyContent: "center" },
  clearButton: {
    position: "absolute",
    right: 6,
    top: 0,
    bottom: 0,
    width: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius.sm,
  },
  clearButtonPressed: { backgroundColor: theme.colors.surfaceAlt },
  clearGlyph: { color: theme.colors.muted, fontSize: 20, lineHeight: 22, fontWeight: "600" },
  input: {
    backgroundColor: theme.colors.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    color: theme.colors.text,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: theme.font.md,
    minHeight: 44,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: "top" },
  fieldHint: { color: theme.colors.muted, fontSize: theme.font.xs },

  chip: {
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: 8,
    paddingHorizontal: 14,
    backgroundColor: theme.colors.surfaceAlt,
  },
  chipSelected: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
  chipPressed: { opacity: 0.85 },
  chipLabel: { color: theme.colors.muted, fontSize: theme.font.sm, fontWeight: "600" },
  chipLabelSelected: { color: theme.colors.accentText },

  badge: { borderRadius: theme.radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  badgeLabel: { fontSize: theme.font.xs, fontWeight: "700", letterSpacing: 0.6 },

  banner: { borderRadius: theme.radius.md, borderWidth: 1, padding: theme.space.md },
  bannerError: { backgroundColor: "rgba(226, 104, 95, 0.12)", borderColor: "rgba(226, 104, 95, 0.4)" },
  bannerInfo: { backgroundColor: "rgba(111, 191, 139, 0.1)", borderColor: "rgba(111, 191, 139, 0.3)" },
  bannerText: { color: theme.colors.danger, fontSize: theme.font.sm },
  bannerTextInfo: { color: theme.colors.success },

  empty: {
    alignItems: "center",
    gap: theme.space.sm,
    paddingVertical: theme.space.xl,
    paddingHorizontal: theme.space.lg,
  },
  emptyTitle: { color: theme.colors.text, fontSize: theme.font.lg, fontWeight: "600" },
  emptyBody: { color: theme.colors.muted, fontSize: theme.font.sm, textAlign: "center", maxWidth: 420 },
  emptyAction: { marginTop: theme.space.sm },

  modalOverlay: {
    flex: 1,
    backgroundColor: theme.colors.overlay,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.space.lg,
  },
  modalCard: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "92%",
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.lg,
    gap: theme.space.md,
  },
  modalHeader: { justifyContent: "space-between", width: "100%" },
  modalClose: { color: theme.colors.muted, fontSize: theme.font.sm },

  stat: { gap: 2 },
  statLabel: {
    color: theme.colors.muted,
    fontSize: theme.font.xs,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  statValue: { color: theme.colors.text, fontSize: theme.font.xl, fontWeight: "700" },
  statHint: { color: theme.colors.muted, fontSize: theme.font.xs },
});
