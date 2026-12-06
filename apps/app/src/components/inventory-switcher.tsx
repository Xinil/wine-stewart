import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../lib/auth-context";
import { useIsDesktop } from "../lib/use-responsive";
import { theme } from "../theme";
import { ModalCard, Muted, RoleBadge } from "./ui";

export function InventorySwitcher() {
  const { memberships, activeMembership, selectInventory } = useAuth();
  const isDesktop = useIsDesktop();
  const [open, setOpen] = useState(false);

  if (!activeMembership) {
    return (
      <View style={styles.trigger}>
        <View>
          <Text style={styles.caption}>Cellar</Text>
          <Text style={styles.name}>No cellar yet</Text>
        </View>
      </View>
    );
  }

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Active cellar ${activeMembership.inventoryName}, role ${activeMembership.role}. Switch cellar`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.trigger, pressed ? styles.triggerPressed : null]}
      >
        <View style={[styles.triggerText, !isDesktop ? styles.triggerTextMobile : null]}>
          <Text style={styles.caption}>Cellar</Text>
          <Text style={styles.name} numberOfLines={1}>
            {activeMembership.inventoryName}
          </Text>
        </View>
        {isDesktop ? <RoleBadge role={activeMembership.role} /> : null}
        <Text style={styles.chevron}>▾</Text>
      </Pressable>

      <ModalCard visible={open} title="Switch cellar" onClose={() => setOpen(false)}>
        {memberships.length === 0 ? (
          <Muted>You are not a member of any cellar yet.</Muted>
        ) : (
          memberships.map((membership) => {
            const active = membership.inventoryId === activeMembership.inventoryId;
            return (
              <Pressable
                key={membership.inventoryId}
                accessibilityRole="button"
                onPress={() => {
                  void selectInventory(membership.inventoryId);
                  setOpen(false);
                }}
                style={({ pressed }) => [
                  styles.option,
                  active ? styles.optionActive : null,
                  pressed ? styles.triggerPressed : null,
                ]}
              >
                <View style={styles.optionText}>
                  <Text style={styles.optionName}>{membership.inventoryName}</Text>
                  <Text style={styles.optionMeta}>
                    {membership.memberCount} member{membership.memberCount === 1 ? "" : "s"}
                  </Text>
                </View>
                <RoleBadge role={membership.role} />
              </Pressable>
            );
          })
        )}
      </ModalCard>
    </View>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.pill,
    paddingVertical: 8,
    paddingLeft: 14,
    paddingRight: 10,
    maxWidth: 340,
    flexShrink: 1,
    minWidth: 0,
  },
  triggerPressed: { opacity: 0.8 },
  triggerText: { maxWidth: 190, flexShrink: 1, minWidth: 0 },
  triggerTextMobile: { maxWidth: 132 },
  caption: {
    color: theme.colors.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  name: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600" },
  chevron: { color: theme.colors.muted, fontSize: theme.font.sm },
  option: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
    padding: theme.space.md,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceAlt,
  },
  optionActive: { borderColor: theme.colors.accent },
  optionText: { flexShrink: 1 },
  optionName: { color: theme.colors.text, fontSize: theme.font.md, fontWeight: "600" },
  optionMeta: { color: theme.colors.muted, fontSize: theme.font.xs },
});
