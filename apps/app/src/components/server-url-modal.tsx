import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { defaultApiBaseUrl } from "../lib/api-base";
import { errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { theme } from "../theme";
import { Banner, Button, ModalCard, Muted, Row, TextField } from "./ui";

export function ServerUrlModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { apiBaseUrl, apiBaseUrlOverride, updateApiBaseUrl } = useAuth();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setValue(apiBaseUrlOverride ?? "");
      setError(null);
    }
  }, [visible, apiBaseUrlOverride]);

  const save = async (next: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await updateApiBaseUrl(next);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalCard visible={visible} title="Server URL" onClose={onClose}>
      <Muted>
        Point the app at your Wine Stewart API. Use the LAN address of your Unraid host (for
        example http://192.168.1.20:4000/api) so phones and other browsers can reach it.
      </Muted>

      <View style={styles.current}>
        <Muted>Currently using</Muted>
        <Muted style={styles.currentValue}>{apiBaseUrl}</Muted>
      </View>

      <TextField
        label="API base URL"
        value={value}
        onChangeText={setValue}
        placeholder={defaultApiBaseUrl()}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        hint="Leave blank to use the automatic default for this device."
      />

      {error ? <Banner message={error} /> : null}

      <Row gap={theme.space.sm}>
        <Button label="Save" onPress={() => void save(value.trim() ? value : null)} loading={busy} />
        <Button
          label="Use default"
          variant="secondary"
          onPress={() => void save(null)}
          disabled={busy}
        />
        <Button label="Cancel" variant="ghost" onPress={onClose} disabled={busy} />
      </Row>
    </ModalCard>
  );
}

const styles = StyleSheet.create({
  current: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.md,
    gap: 2,
  },
  currentValue: { color: theme.colors.text, fontSize: theme.font.sm },
});
