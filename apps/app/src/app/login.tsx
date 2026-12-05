import { useState } from "react";
import { Link, Redirect } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ServerUrlModal } from "../components/server-url-modal";
import { Banner, Button, Card, Muted, Row, Screen, TextField, Title } from "../components/ui";
import { errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { useBootstrapStatus } from "../lib/queries";
import { theme } from "../theme";

export default function LoginScreen() {
  const { status, login, apiBaseUrl, bootstrapError } = useAuth();
  const bootstrap = useBootstrapStatus();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverOpen, setServerOpen] = useState(false);

  if (status === "authenticated") return <Redirect href="/home" />;
  if (bootstrap.data?.needsFirstUser) return <Redirect href="/register?first=1" />;

  const inviteOnly = bootstrap.data ? !bootstrap.data.allowPublicSignup : false;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen maxWidth={520}>
      <View style={styles.hero}>
        <View style={styles.heroRule} />
        <Title>Wine Stewart</Title>
        <Muted>Your cellar, poured into an app. Sign in to keep track of every bottle.</Muted>
      </View>

      <Card title="Sign in">
        {error ? <Banner message={error} /> : null}
        {!error && bootstrapError ? <Banner message={bootstrapError} /> : null}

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
          placeholder="Your password"
          returnKeyType="go"
          submitBehavior="blurAndSubmit"
          onSubmitEditing={() => {
            if (!busy && email.trim() && password) void submit();
          }}
        />

        <Button
          label="Sign in"
          onPress={() => void submit()}
          loading={busy}
          disabled={!email.trim() || !password}
        />

        <Row style={styles.footerRow}>
          <Link href="/register" style={styles.link}>
            {inviteOnly ? "Redeem an invite" : "Create an account"}
          </Link>
          <Pressable onPress={() => setServerOpen(true)} accessibilityRole="button">
            <Text style={styles.serverLink} numberOfLines={1}>
              Server · {apiBaseUrl}
            </Text>
          </Pressable>
        </Row>
      </Card>

      <Muted style={styles.hint}>
        {inviteOnly
          ? "This cellar is invite-only. You need a token from an admin or cellar owner to sign up."
          : "The first account created on a new server becomes the instance admin and gets its own cellar."}
      </Muted>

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
    maxWidth: 240,
    textDecorationLine: "underline",
  },
  hint: { textAlign: "center" },
});
