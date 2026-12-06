import { useState } from "react";
import { Link, Redirect, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ServerUrlModal } from "../components/server-url-modal";
import { Banner, Button, Card, Muted, Row, Screen, TextField, Title } from "../components/ui";
import { errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { useBootstrapStatus } from "../lib/queries";
import { theme } from "../theme";

export default function RegisterScreen() {
  const { status, register, apiBaseUrl, bootstrapError } = useAuth();
  const params = useLocalSearchParams<{ first?: string; invite?: string }>();
  const bootstrap = useBootstrapStatus();
  const firstRun = params.first === "1" || Boolean(bootstrap.data?.needsFirstUser);
  const inviteRequired = Boolean(bootstrap.data && !bootstrap.data.needsFirstUser && !bootstrap.data.allowPublicSignup);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteToken, setInviteToken] = useState(typeof params.invite === "string" ? params.invite : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverOpen, setServerOpen] = useState(false);

  if (status === "authenticated") return <Redirect href="/home" />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await register({
        displayName: displayName.trim(),
        email: email.trim(),
        password,
        ...(inviteToken.trim() ? { inviteToken: inviteToken.trim() } : {}),
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  const canSubmit =
    displayName.trim().length > 0 &&
    email.trim().length > 0 &&
    password.length >= 8 &&
    passwordsMatch &&
    (!inviteRequired || inviteToken.trim().length > 0);

  return (
    <Screen maxWidth={520}>
      <View style={styles.hero}>
        <View style={styles.heroRule} />
        <Title>{firstRun ? "Welcome — set up this cellar" : "Create your account"}</Title>
        <Muted>
          {firstRun
            ? "No accounts exist yet, so this one becomes the instance admin. You get a cellar of your own plus an empty storage layout to start filling."
            : "Use the invite token from an admin or cellar owner to join their cellar."}
        </Muted>
      </View>

      <Card title={firstRun ? "Create the administrator account" : "Register"}>
        {error ? <Banner message={error} /> : null}
        {!error && bootstrapError ? <Banner message={bootstrapError} /> : null}

        <TextField
          label="Display name"
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="How your reviews will be signed"
          autoComplete="name"
        />
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          placeholder="you@example.com"
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          hint={password.length > 0 && password.length < 8 ? "Use at least 8 characters." : undefined}
          returnKeyType="next"
        />
        <TextField
          label="Confirm password"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          placeholder="Type it again"
          hint={
            confirmPassword.length > 0 && password !== confirmPassword
              ? "Passwords do not match."
              : undefined
          }
          returnKeyType="go"
          submitBehavior="blurAndSubmit"
          onSubmitEditing={() => {
            if (!busy && canSubmit) void submit();
          }}
        />
        {firstRun ? null : (
          <TextField
            label="Invite token"
            value={inviteToken}
            onChangeText={setInviteToken}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Paste the token from your invite"
            hint={
              inviteRequired
                ? "Required on this server — ask an admin for an invite."
                : "Optional while public sign-ups are enabled."
            }
          />
        )}

        <Button
          label={firstRun ? "Create admin account" : "Create account"}
          onPress={() => void submit()}
          loading={busy}
          disabled={!canSubmit}
        />

        <Row style={styles.footerRow}>
          <Link href="/login" style={styles.link}>
            I already have an account
          </Link>
          <Pressable onPress={() => setServerOpen(true)} accessibilityRole="button">
            <Text style={styles.serverLink} numberOfLines={1}>
              Server · {apiBaseUrl}
            </Text>
          </Pressable>
        </Row>
      </Card>

      <ServerUrlModal visible={serverOpen} onClose={() => setServerOpen(false)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: theme.space.sm, paddingTop: theme.space.xl },
  heroRule: { width: 44, height: 3, backgroundColor: theme.colors.accent, borderRadius: 2 },
  footerRow: { justifyContent: "space-between", marginTop: theme.space.xs },
  link: { color: theme.colors.accent, fontSize: theme.font.sm, fontWeight: "600" },
  serverLink: {
    color: theme.colors.muted,
    fontSize: theme.font.xs,
    maxWidth: 220,
    textDecorationLine: "underline",
  },
});
