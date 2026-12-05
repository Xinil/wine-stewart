import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Banner, Button, Card, Muted, SectionTitle, TextField } from "./ui";
import { errorMessage } from "../lib/api-client";
import { useClearInventoryData } from "../lib/queries";
import { theme } from "../theme";

/** Owner-only testing tools. Every action has to be armed by typing the confirmation word. */
export function DangerZone({ inventoryName }: { inventoryName: string }) {
  const clear = useClearInventoryData();
  const [confirmText, setConfirmText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const armed = confirmText.trim() === "Confirm";

  const run = () => {
    setMessage(null);
    setError(null);
    clear.mutate("Confirm", {
      onSuccess: (result) => {
        const { wines, bottles, purchases, reviews, storageUnits, storageSlots } = result.cleared;
        setMessage(
          `Cleared ${wines} wine${wines === 1 ? "" : "s"}, ${bottles} bottle${
            bottles === 1 ? "" : "s"
          }, ${purchases} purchase${purchases === 1 ? "" : "s"}, ${reviews} review${
            reviews === 1 ? "" : "s"
          }, ${storageUnits} storage unit${storageUnits === 1 ? "" : "s"} and ${storageSlots} slot${
            storageSlots === 1 ? "" : "s"
          }.`
        );
        setConfirmText("");
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <Card title="Danger zone">
      <Muted>
        Testing tools. These actions cannot be undone — export first if you want a copy.
      </Muted>

      <View style={styles.block}>
        <SectionTitle>Clear all cellar data</SectionTitle>
        <Muted>
          Deletes every wine, bottle, purchase, review, storage unit and slot in “{inventoryName}”.
          The cellar itself and its members stay, so you can start from scratch.
        </Muted>
        <TextField
          label='Type "Confirm" to arm this action'
          value={confirmText}
          onChangeText={setConfirmText}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Confirm"
        />
        <Button
          label={clear.isPending ? "Clearing…" : "Clear all cellar data"}
          variant="danger"
          disabled={!armed}
          loading={clear.isPending}
          onPress={run}
        />
      </View>

      {message ? <Banner message={message} tone="info" /> : null}
      {error ? <Banner message={error} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  block: { gap: theme.space.sm },
});
