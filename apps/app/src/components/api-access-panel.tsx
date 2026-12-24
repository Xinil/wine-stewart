import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { errorMessage } from "../lib/api-client";
import { copyText } from "../lib/clipboard";
import { useAuth } from "../lib/auth-context";
import { formatDateTime } from "../lib/format";
import { useApiToken, useIssueApiToken, useRevokeApiToken } from "../lib/queries";
import { theme } from "../theme";
import { Badge, Banner, Button, Card, Muted, Row, TextField } from "./ui";

/**
 * Per-cellar, long-lived bearer token for external tools (an LLM agent, a script).
 * The token is shown once on issue; only its hash is stored, and revoking kills it immediately.
 */
export function ApiAccessPanel() {
  const { activeMembership, apiBaseUrl, isInstanceAdmin, token } = useAuth();
  const inventoryId = activeMembership?.inventoryId ?? null;
  const canManage = Boolean(token) && (isInstanceAdmin || activeMembership?.role === "owner");

  const info = useApiToken(canManage ? inventoryId : null);
  const issue = useIssueApiToken(inventoryId);
  const revoke = useRevokeApiToken(inventoryId);

  const [issued, setIssued] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  if (!canManage) {
    return (
      <Card title="API access">
        <Muted>Only cellar owners can create an API token for this cellar.</Muted>
      </Card>
    );
  }

  const base = apiBaseUrl.replace(/\/api\/?$/, "");
  const example = `curl -s ${base}/api/ext/ \\
  -H "Authorization: Bearer <TOKEN>"`;

  const copyToken = async () => {
    if (!issued) return;
    const ok = await copyText(issued);
    setCopied(ok);
    setCopyError(ok ? null : "Copying was blocked — select the token and copy it manually.");
  };

  return (
    <Card title="API access">
      <Muted>
        A long-lived bearer token for this cellar only, so an external tool — an LLM agent, a script —
        can read and write your inventory without your login. Treat it like a password.
      </Muted>

      <Row gap={theme.space.sm}>
        <Badge
          label={info.data?.exists ? "token active" : "no token"}
          tone={info.data?.exists ? "success" : "muted"}
        />
        {info.data?.createdAt ? (
          <Muted>created {formatDateTime(info.data.createdAt)}</Muted>
        ) : null}
        {info.data?.lastUsedAt ? <Muted>last used {formatDateTime(info.data.lastUsedAt)}</Muted> : null}
      </Row>

      {info.isError ? <Banner message={errorMessage(info.error)} /> : null}
      {issue.isError ? <Banner message={errorMessage(issue.error)} /> : null}
      {revoke.isError ? <Banner message={errorMessage(revoke.error)} /> : null}

      {issued ? (
        <View style={styles.tokenBox}>
          <Text style={styles.tokenLabel}>Copy this token now — it is not shown again</Text>
          <Text selectable testID="api-token-value" style={styles.token}>
            {issued}
          </Text>
          <Row gap={theme.space.sm}>
            <Button
              label={copied ? "Copied" : "Copy token"}
              variant="ghost"
              testID="copy-api-token"
              onPress={() => void copyToken()}
            />
          </Row>
          {copyError ? <Banner message={copyError} /> : null}
          <Text selectable style={styles.example}>
            {example}
          </Text>
        </View>
      ) : null}

      <Row gap={theme.space.sm} style={styles.actions}>
        <Button
          label={
            issue.isPending
              ? "Generating…"
              : info.data?.exists
                ? "Rotate token"
                : "Generate token"
          }
          loading={issue.isPending}
          testID="issue-api-token"
          onPress={() =>
            issue.mutate(undefined, {
              onSuccess: (data) => {
                setIssued(data.token);
                setCopied(false);
                setCopyError(null);
              },
            })
          }
        />
        {info.data?.exists ? (
          <Button
            label={revoke.isPending ? "Revoking…" : "Revoke"}
            variant="danger"
            loading={revoke.isPending}
            onPress={() =>
              revoke.mutate(undefined, {
                onSuccess: () => {
                  setIssued(null);
                  setCopied(false);
                },
              })
            }
          />
        ) : null}
      </Row>

      {Platform.OS === "web" ? (
        <TextField
          label="Endpoint"
          value={`${base}/api/ext`}
          onChangeText={() => undefined}
          editable={false}
          hint="GET / returns cellar info; /wines and /bottles are the write endpoints."
        />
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
  tokenLabel: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600" },
  token: {
    color: theme.colors.accent,
    fontSize: theme.font.xs,
    fontFamily: "monospace",
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.sm,
    padding: theme.space.sm,
  },
  example: { fontSize: theme.font.xs, fontFamily: "monospace" },
  actions: { flexWrap: "wrap" },
});
