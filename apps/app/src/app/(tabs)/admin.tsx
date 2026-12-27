import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import type { CreateInviteResponse, InviteRole } from "@wine-stewart/shared";
import { copyText } from "../../lib/clipboard";
import { errorMessage } from "../../lib/api-client";
import { useAuth } from "../../lib/auth-context";
import { formatDate } from "../../lib/format";
import { useAdminInventories, useCreateInventory, useCreateInvite, useInvites, useRefreshCellar } from "../../lib/queries";
import { theme } from "../../theme";
import {
  Badge,
  Banner,
  Body,
  Button,
  Card,
  Chip,
  Muted,
  Row,
  Screen,
  SectionTitle,
  TextField,
  Title,
} from "../../components/ui";

const INVITE_ROLES: InviteRole[] = ["owner", "editor", "viewer"];

/**
 * Instance-admin only. Everything here exists so the single admin can create a cellar for somebody
 * else and hand it over with a link — without gaining membership of it themselves.
 */
export default function AdminScreen() {
  const { user, isInstanceAdmin, apiBaseUrl, memberships } = useAuth();
  const inventories = useAdminInventories(Boolean(isInstanceAdmin));
  const createInventory = useCreateInventory();
  const createInvite = useCreateInvite();
  const { refreshing, refresh } = useRefreshCellar();

  const [name, setName] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("owner");
  const [result, setResult] = useState<CreateInviteResponse | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const selected = inventories.data?.find((entry) => entry.id === selectedId) ?? null;
  const history = useInvites(isInstanceAdmin && selectedId ? selectedId : null);

  if (!isInstanceAdmin) {
    return (
      <Screen refreshing={refreshing} onRefresh={refresh}>
        <Card title="Admin">
          <Muted>
            Only the instance admin — the person who set this server up — can create cellars for other
            people. Ask them if you need your own separate cellar.
          </Muted>
        </Card>
      </Screen>
    );
  }

  const shareUrl = (path: string) => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      return `${window.location.origin}${path}`;
    }
    return `${apiBaseUrl.replace(/\/api\/?$/, "")}${path}`;
  };

  const copyLink = async (item: { token: string; path: string }) => {
    const ok = await copyText(shareUrl(item.path));
    setCopiedToken(ok ? item.token : null);
    setCopyError(ok ? null : "Your browser blocked the clipboard — select the link and copy it.");
  };

  const handleCreateInventory = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    createInventory.mutate(
      { name: trimmed },
      {
        onSuccess: (created) => {
          setName("");
          setSelectedId(created.id);
          setResult(null);
        },
      }
    );
  };

  const handleInvite = () => {
    if (!selectedId) return;
    setResult(null);
    setCopiedToken(null);
    setCopyError(null);
    createInvite.mutate(
      {
        ...(email.trim() ? { email: email.trim() } : {}),
        inventoryId: selectedId,
        role,
        expiresInDays: 30,
      },
      {
        onSuccess: (data) => {
          setResult(data);
          history.refetch();
        },
      }
    );
  };

  return (
    <Screen>
      <View style={styles.heading}>
        <Muted>Instance admin · {user?.displayName}</Muted>
        <Title>Admin</Title>
        <Body>
          You are the only instance admin. Create a cellar here, then send its owner a link — they get
          their own independent cellar, not access to yours.
        </Body>
      </View>

      <Card title="New cellar">
        <TextField
          label="Cellar name"
          value={name}
          onChangeText={setName}
          placeholder="e.g. Sam's cellar"
        />
        {createInventory.isError ? <Banner message={errorMessage(createInventory.error)} /> : null}
        <Button
          label={createInventory.isPending ? "Creating…" : "Create cellar"}
          onPress={handleCreateInventory}
          loading={createInventory.isPending}
          disabled={!name.trim()}
        />
      </Card>

      <Card title="Cellars on this server">
        {inventories.isError ? <Banner message={errorMessage(inventories.error)} /> : null}
        {(inventories.data ?? []).map((entry) => {
          const mine = memberships.some((membership) => membership.inventoryId === entry.id);
          return (
            <View key={entry.id} style={styles.row} testID={`admin-cellar-${entry.id}`}>
              <View style={styles.rowText}>
                <Body>{entry.name}</Body>
                <Muted>
                  {entry.memberCount} member{entry.memberCount === 1 ? "" : "s"} · {entry.bottleCount}{" "}
                  bottles · created {formatDate(entry.createdAt)}
                </Muted>
              </View>
              <Row gap={6} style={styles.rowActions}>
                <Badge label={mine ? "you are a member" : "handed over"} tone={mine ? "muted" : "success"} />
                <Button
                  label={selectedId === entry.id ? "Selected" : "Invite"}
                  variant="ghost"
                  onPress={() => {
                    setSelectedId(entry.id);
                    setResult(null);
                    setCopiedToken(null);
                    setCopyError(null);
                  }}
                />
              </Row>
            </View>
          );
        })}
        {inventories.data?.length === 0 ? <Muted>No cellars yet.</Muted> : null}
      </Card>

      {selected ? (
        <Card title={`Invite to ${selected.name}`}>
          <Muted>
            Use “owner” to hand this cellar to somebody: they will control it and see only it. “editor”
            and “viewer” are for helpers.
          </Muted>

          <TextField
            label="Email (optional)"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="them@example.com"
          />
          <Row gap={6}>
            {INVITE_ROLES.map((entry) => (
              <Chip
                key={entry}
                label={entry}
                selected={role === entry}
                onPress={() => setRole(entry)}
              />
            ))}
          </Row>

          {createInvite.isError ? <Banner message={errorMessage(createInvite.error)} /> : null}
          <Button
            label={createInvite.isPending ? "Creating…" : "Create invite link"}
            onPress={handleInvite}
            loading={createInvite.isPending}
          />

          {result?.mode === "invite" ? (
            <View style={styles.linkBox}>
              <Text style={styles.linkLabel}>
                {result.invite.role === "owner"
                  ? "Send this to the new owner"
                  : "Share this link"}
              </Text>
              <Text testID="admin-invite-link" selectable style={styles.link}>
                {shareUrl(result.invite.path)}
              </Text>
              <Row gap={theme.space.sm}>
                <Button
                  label={copiedToken === result.invite.token ? "Copied" : "Copy link"}
                  variant="ghost"
                  testID="copy-admin-invite-link"
                  onPress={() => copyLink(result.invite)}
                />
              </Row>
              <Muted>Single use · expires {formatDate(result.invite.expiresAt)}</Muted>
            </View>
          ) : null}
          {result?.mode === "member_added" ? (
            <Banner
              message={`${result.member.displayName} was added as ${result.member.role}.`}
              tone="info"
            />
          ) : null}
          {copyError ? <Banner message={copyError} /> : null}

          <SectionTitle>Invites for this cellar</SectionTitle>
          {history.isError ? <Banner message={errorMessage(history.error)} /> : null}
          {(history.data ?? []).length === 0 ? <Muted>No invites yet.</Muted> : null}
          {(history.data ?? []).map((item) => (
            <View key={item.token} style={styles.row} testID={`admin-invite-${item.status}`}>
              <View style={styles.rowText}>
                <Row gap={6}>
                  <Badge label={item.role ?? "account"} tone="accent" />
                  <Badge label={item.status} tone={item.status === "active" ? "accent" : "muted"} />
                </Row>
                <Muted>
                  {item.email ?? "Link invite"} · expires {formatDate(item.expiresAt)}
                </Muted>
              </View>
              {item.status === "active" ? (
                <Button
                  label={copiedToken === item.token ? "Copied" : "Copy"}
                  variant="ghost"
                  onPress={() => copyLink(item)}
                />
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: theme.space.xs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
    paddingVertical: theme.space.sm,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  rowText: { flexShrink: 1, gap: 2 },
  rowActions: { flexShrink: 0 },
  linkBox: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.md,
    gap: theme.space.sm,
  },
  linkLabel: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600" },
  link: {
    color: theme.colors.accent,
    fontSize: theme.font.xs,
    fontFamily: "monospace",
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.sm,
    padding: theme.space.sm,
  },
});
