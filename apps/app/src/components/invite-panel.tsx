import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import type { CreateInviteInput, CreateInviteResponse, InviteRole } from "@wine-stewart/shared";
import { errorMessage } from "../lib/api-client";
import { copyText } from "../lib/clipboard";
import { useAuth } from "../lib/auth-context";
import { formatDate } from "../lib/format";
import { useCreateInvite } from "../lib/queries";
import { theme } from "../theme";
import { Badge, Banner, Button, Card, Chip, Muted, Row, TextField } from "./ui";

export function InvitePanel() {
  const { isInstanceAdmin, activeMembership, apiBaseUrl } = useAuth();
  const canInvite = isInstanceAdmin || activeMembership?.role === "owner";

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("viewer");
  const [accountOnly, setAccountOnly] = useState(false);
  const [result, setResult] = useState<CreateInviteResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const createInvite = useCreateInvite();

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
  const needsEmail = accountOnly && !address;

  const submit = () => {
    setResult(null);
    setCopied(false);
    setCopyError(null);
    const payload: CreateInviteInput = accountOnly
      ? { email: address, expiresInDays: 7 }
      : {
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

  const copyLink = async (path: string) => {
    const ok = await copyText(shareUrl(path));
    setCopied(ok);
    setCopyError(
      ok ? null : "Your browser blocked the clipboard — select the link above and copy it manually."
    );
  };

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

      {!accountOnly ? (
        <Row>
          <Chip label="Viewer" selected={role === "viewer"} onPress={() => setRole("viewer")} />
          <Chip label="Editor" selected={role === "editor"} onPress={() => setRole("editor")} />
        </Row>
      ) : null}

      {isInstanceAdmin ? (
        <Row>
          <Chip
            label="Account only (no cellar)"
            selected={accountOnly}
            onPress={() => setAccountOnly((current) => !current)}
          />
        </Row>
      ) : null}

      {createInvite.isError ? <Banner message={errorMessage(createInvite.error)} /> : null}

      <Button
        label={createInvite.isPending ? "Creating…" : "Create invite"}
        onPress={submit}
        loading={createInvite.isPending}
        disabled={needsEmail}
      />
      {needsEmail ? <Muted>Account invites need an email address.</Muted> : null}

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
              label={copied ? "Copied" : "Copy link"}
              variant="ghost"
              testID="copy-invite-link"
              onPress={() => copyLink(result.invite.path)}
            />
          </Row>
          {copyError ? <Banner message={copyError} /> : null}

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
  tokenHeader: { justifyContent: "space-between", width: "100%" },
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
});
