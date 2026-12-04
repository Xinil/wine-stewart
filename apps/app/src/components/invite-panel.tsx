import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { CreateInviteInput, CreateInviteResponse, InviteRole } from "@wine-stewart/shared";
import { errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDate } from "../lib/format";
import { useCreateInvite } from "../lib/queries";
import { theme } from "../theme";
import { Badge, Banner, Button, Card, Chip, Muted, Row, TextField } from "./ui";

export function InvitePanel() {
  const { isInstanceAdmin, activeMembership } = useAuth();
  const canInvite = isInstanceAdmin || activeMembership?.role === "owner";

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("viewer");
  const [accountOnly, setAccountOnly] = useState(false);
  const [result, setResult] = useState<CreateInviteResponse | null>(null);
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

  const submit = () => {
    setResult(null);
    const payload: CreateInviteInput = accountOnly
      ? { email: email.trim(), expiresInDays: 7 }
      : {
          email: email.trim(),
          inventoryId: activeMembership?.inventoryId,
          role,
          expiresInDays: 7,
        };

    createInvite.mutate(payload, {
      onSuccess: (data) => setResult(data),
    });
  };

  return (
    <Card title="Members & invites">
      <Muted>
        Invite a new person by email, or add an existing account to this cellar right away.
      </Muted>

      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        placeholder="friend@example.com"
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
        disabled={!email.trim()}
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
            <Badge label={result.invite.role ? `${result.invite.role} invite` : "Account invite"} tone="accent" />
            <Text style={styles.expiry}>expires {formatDate(result.invite.expiresAt)}</Text>
          </Row>
          <Text style={styles.tokenLabel}>Share this token with {result.invite.email}</Text>
          <Text selectable style={styles.token}>
            {result.invite.token}
          </Text>
          <Muted>It works once, is tied to that email, and is needed on the Register screen.</Muted>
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
