import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Link } from "expo-router";
import { DangerZone } from "../../components/danger-zone";
import { InvitePanel } from "../../components/invite-panel";
import { ApiAccessPanel } from "../../components/api-access-panel";
import { ServerUrlModal } from "../../components/server-url-modal";
import { StorageUnitBuilder } from "../../components/storage-unit-builder";
import {
  Badge,
  Body,
  Button,
  Card,
  Divider,
  Muted,
  RoleBadge,
  Row,
  Screen,
  SectionTitle,
  Title,
} from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { useRefreshCellar } from "../../lib/queries";
import { theme } from "../../theme";

export default function SettingsScreen() {
  const {
    user,
    memberships,
    activeMembership,
    apiBaseUrl,
    apiBaseUrlOverride,
    isInstanceAdmin,
    logout,
  } = useAuth();
  const [serverOpen, setServerOpen] = useState(false);
  const { refreshing, refresh } = useRefreshCellar();

  const canEdit = activeMembership?.role === "owner" || activeMembership?.role === "editor";

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <View style={styles.heading}>
        <SectionTitle>Account</SectionTitle>
        <Title>Settings & cellar setup</Title>
      </View>

      <Card title="Signed in as">
        <Row style={styles.accountRow}>
          <View style={styles.accountText}>
            <Body style={styles.name}>{user?.displayName ?? "Unknown user"}</Body>
            <Muted>{user?.email ?? ""}</Muted>
          </View>
          <Row>
            {isInstanceAdmin ? <Badge label="instance admin" tone="accent" /> : null}
            {activeMembership ? <RoleBadge role={activeMembership.role} /> : null}
          </Row>
        </Row>

        <Divider />

        <View style={styles.connection}>
          <Muted>API server</Muted>
          <Text style={styles.serverValue} selectable>
            {apiBaseUrl}
          </Text>
          <Muted>
            {apiBaseUrlOverride
              ? "Using a saved override for this device."
              : "Using the automatic default for this device."}
          </Muted>
        </View>

        <Row>
          <Button label="Change server" variant="secondary" onPress={() => setServerOpen(true)} />
          <Button label="Sign out" variant="danger" onPress={() => void logout()} />
        </Row>
      </Card>

      <Card title="Your cellars">
        {memberships.length === 0 ? (
          <Muted>
            No cellar memberships yet. An owner has to invite you before bottles appear here.
          </Muted>
        ) : (
          memberships.map((membership) => (
            <Row key={membership.inventoryId} style={styles.cellarRow}>
              <View style={styles.accountText}>
                <Body style={styles.cellarName}>{membership.inventoryName}</Body>
                <Muted>
                  {membership.memberCount} member{membership.memberCount === 1 ? "" : "s"}
                  {membership.inventoryId === activeMembership?.inventoryId ? " · active" : ""}
                </Muted>
              </View>
              <RoleBadge role={membership.role} />
            </Row>
          ))
        )}
      </Card>

      {canEdit ? (
        <StorageUnitBuilder />
      ) : (
        <Card title="Storage unit builder">
          <Muted>
            Viewers can browse the cellar and write their own reviews, but only owners and editors
            can build storage. Ask an owner for the editor role if you need to add shelves.
          </Muted>
        </Card>
      )}

      <InvitePanel />
      <ApiAccessPanel />

      {activeMembership?.role === "owner" ? (
        <DangerZone inventoryName={activeMembership.inventoryName} />
      ) : null}

      {/* AGPL section 13: network users get an offer of the corresponding source. */}
      <View style={styles.license}>
        <Muted>Wine Stewart · Beta 18 · AGPL-3.0-or-later</Muted>
        <Link href="https://github.com/Xinil/wine-stewart" style={styles.licenseLink}>
          Source code
        </Link>
      </View>

      <ServerUrlModal visible={serverOpen} onClose={() => setServerOpen(false)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: theme.space.xs, paddingTop: theme.space.sm },
  accountRow: { justifyContent: "space-between", width: "100%", gap: theme.space.md },
  accountText: { flexShrink: 1, gap: 2 },
  name: { fontSize: theme.font.lg, fontWeight: "600" },
  connection: { gap: 4 },
  serverValue: { color: theme.colors.text, fontSize: theme.font.sm, fontFamily: "monospace" },
  cellarRow: { justifyContent: "space-between", width: "100%", gap: theme.space.md },
  cellarName: { fontSize: theme.font.md, fontWeight: "600" },
  license: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.space.sm,
    paddingVertical: theme.space.md,
  },
  licenseLink: { color: theme.colors.accent, fontSize: theme.font.xs, fontWeight: "600" },
});
