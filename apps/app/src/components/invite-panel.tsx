import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import type {
  CreateInviteInput,
  CreateInviteResponse,
  InviteHistoryItem,
  InviteRole,
} from "@wine-stewart/shared";
import { errorMessage } from "../lib/api-client";
import { copyText } from "../lib/clipboard";
import { useAuth } from "../lib/auth-context";
import { formatDate } from "../lib/format";
import { useCreateInvite, useInvites } from "../lib/queries";
import { theme } from "../theme";
import { Badge, Banner, Button, Card, Chip, Muted, Row, SectionTitle, TextField } from "./ui";

const STATUS_TONE: Record<InviteHistoryItem["status"], "accent" | "success" | "muted"> = {
  active: "accent",
  used: "success",
  expired: "muted",
};

export function InvitePanel() {
  const { isInstanceAdmin, activeMembership, apiBaseUrl } = useAuth();
  const canInvite = isInstanceAdmin || activeMembership?.role === "owner";
  const inventoryId = activeMembership?.inventoryId ?? null;

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("viewer");
  const [result, setResult] = useState<CreateInviteResponse | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const createInvite = useCreateInvite();
  const invites = useInvites(canInvite ? inventoryId : null);

  if (!canInvite) {
    return (
      <Card title="Members & invites">
        <Muted>
          Only cellar owners and instance admins can invite people. Ask an owner if someone is
          missing from this cellar.
        </Muted>
      </Card>
    );
  }

  const address = email.trim();

  const submit = () => {
    setResult(null);
    setCopiedToken(null);
    setCopyError(null);
    const payload: CreateInviteInput = {
      ...(address ? { email: address } : {}),
      inventoryId: activeMembership?.inventoryId,
      role,
      expiresInDays: 7,
    };

    createInvite.mutate(payload, { onSuccess: (data) => setResult(data) });
  };

  const shareUrl = (path: string) => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      return `${window.location.origin}${path}`;
    }
    return `${apiBaseUrl.replace(/\/api\/?$/, "")}${path}`;
  };

  const copyLink = async (item: { token: string; path: string }) => {
    const ok = await copyText(shareUrl(item.path));
    setCopiedToken(ok ? item.token : null);
    setCopyError(
      ok ? null : "Your browser blocked the clipboard — select the link above and copy it manually."
    );
  };

  const history = invites.data ?? [];

  return (
    <Card title="Members & invites">
      <Muted>
        Add an existing account to this cellar, or create a link you can share yourself — no email
        server needed. Leave the email blank and anyone holding the link can join once.
      </Muted>

      <TextField
        label="Email (optional)"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        placeholder="them@example.com"
      />

      <Row>
        <Chip label="Viewer" selected={role === "viewer"} onPress={() => setRole("viewer")} />
        <Chip label="Editor" selected={role === "editor"} onPress={() => setRole("editor")} />
      </Row>

      {createInvite.isError ? <Banner message={errorMessage(createInvite.error)} /> : null}

      <Button
        label={createInvite.isPending ? "Creating…" : "Create invite"}
        onPress={submit}
        loading={createInvite.isPending}
      />

      {result?.mode === "member_added" ? (
        <Banner
          message={`${result.member.displayName} (${result.member.email}) was added to this cellar as ${result.member.role}.`}
          tone="info"
        />
      ) : null}

      {result?.mode === "invite" ? (
        <View style={styles.tokenBox}>
          <Row style={styles.tokenHeader}>
            <Badge
              label={result.invite.role ? `${result.invite.role} invite` : "Account invite"}
              tone="accent"
            />
            <Text style={styles.expiry}>expires {formatDate(result.invite.expiresAt)}</Text>
          </Row>

          <Text style={styles.tokenLabel}>Share this link</Text>
          <Text testID="invite-link" selectable style={styles.token}>
            {shareUrl(result.invite.path)}
          </Text>
          <Row gap={theme.space.sm}>
            <Button
              label={copiedToken === result.invite.token ? "Copied" : "Copy link"}
              variant="ghost"
              testID="copy-invite-link"
              onPress={() => copyLink(result.invite)}
            />
          </Row>

          <Muted>
            {result.invite.email
              ? `They must register with ${result.invite.email} — the link is tied to that address.`
              : `Anyone with this link can register once and joins ${
                  result.invite.role === "editor" ? "as an editor" : "as a viewer"
                } of this cellar.`}
          </Muted>
          <Muted>Single use. Opening it fills in the invite token on the register screen.</Muted>
        </View>
      ) : null}

      <SectionTitle>Invite history</SectionTitle>
      {invites.isError ? <Banner message={errorMessage(invites.error)} /> : null}
      {history.length === 0 ? (
        <Muted>No invites yet for this cellar.</Muted>
      ) : (
        history.map((item) => (
          <View key={item.token} style={styles.historyRow} testID={`invite-history-${item.status}`}>
            <Row style={styles.tokenHeader}>
              <Row gap={6} style={styles.historyBadges}>
                <Badge label={item.role ?? "account"} tone="accent" />
                <Badge label={item.status} tone={STATUS_TONE[item.status]} />
              </Row>
              <Text style={styles.expiry}>created {formatDate(item.createdAt)}</Text>
            </Row>
            <Text style={styles.historyMeta}>
              {item.email ?? "Anyone with the link"} · expires {formatDate(item.expiresAt)}
              {item.usedAt ? ` · used ${formatDate(item.usedAt)}` : ""}
            </Text>
            {item.status === "active" ? (
              <Row gap={theme.space.sm} style={styles.historyActions}>
                <Button
                  label={copiedToken === item.token ? "Copied" : "Copy link"}
                  variant="ghost"
                  testID={`copy-invite-${item.token.slice(0, 6)}`}
                  onPress={() => copyLink(item)}
                />
                <Text selectable numberOfLines={1} style={styles.historyLink}>
                  {shareUrl(item.path)}
                </Text>
              </Row>
            ) : null}
          </View>
        ))
      )}
      {copyError ? <Banner message={copyError} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  tokenBox: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.md,
    gap: theme.space.sm,
  },
  tokenHeader: { justifyContent: "space-between", width: "100%", gap: theme.space.sm },
  expiry: { color: theme.colors.muted, fontSize: theme.font.xs },
  tokenLabel: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600" },
  token: {
    color: theme.colors.accent,
    fontSize: theme.font.xs,
    fontFamily: "monospace",
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.sm,
    padding: theme.space.sm,
  },
  historyRow: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    padding: theme.space.sm,
    gap: 4,
  },
  historyBadges: { flexShrink: 1 },
  historyMeta: { color: theme.colors.muted, fontSize: theme.font.xs },
  historyActions: { marginTop: 2 },
  historyLink: { color: theme.colors.muted, fontSize: theme.font.xs, flexShrink: 1 },
});
