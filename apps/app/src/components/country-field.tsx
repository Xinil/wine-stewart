import { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { COUNTRIES } from "@wine-stewart/shared";
import { Chip, Muted, Row, TextField } from "./ui";
import { modalPanelHeight, theme } from "../theme";

/** Country picker: a searchable list over the shared country table, free text still allowed. */
export function CountryField({
  label = "Country",
  value,
  onChange,
  hint,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [filter, setFilter] = useState("");

  const options = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return [...COUNTRIES];
    return COUNTRIES.filter((country) => country.toLowerCase().includes(needle));
  }, [filter]);

  const choose = (country: string) => {
    onChange(country);
    setOpen(false);
    setFilter("");
  };

  return (
    <View>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)}>
        <View pointerEvents="none">
          <TextField
            label={label}
            value={value}
            onChangeText={onChange}
            placeholder="Choose a country"
            hint={hint ?? "Tap to pick from the list, or type your own."}
          />
        </View>
      </Pressable>
      <Text style={styles.chevron} pointerEvents="none">
        ▾
      </Text>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={[styles.overlay, { width: windowWidth, height: windowHeight }]}>
          <View style={styles.card}>
            <Row style={styles.header}>
              <Text style={styles.title}>Choose a country</Text>
              <Pressable accessibilityRole="button" onPress={() => setOpen(false)} hitSlop={12}>
                <Text style={styles.close}>Close</Text>
              </Pressable>
            </Row>
            <TextField
              label="Search"
              value={filter}
              onChangeText={setFilter}
              placeholder="Type to filter"
              autoCapitalize="none"
            />
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              <Row gap={6}>
                {options.map((country) => (
                  <Chip
                    key={country}
                    label={country}
                    selected={country === value}
                    onPress={() => choose(country)}
                  />
                ))}
              </Row>
              {options.length === 0 ? (
                <Muted>No country matches “{filter.trim()}” — type it in the field instead.</Muted>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  chevron: {
    position: "absolute",
    right: 14,
    bottom: 22,
    color: theme.colors.muted,
    fontSize: theme.font.sm,
  },
  overlay: {
    flex: 1,
    backgroundColor: theme.colors.overlay,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.space.lg,
  },
  card: {
    width: "100%",
    maxWidth: 520,
    height: "85%",
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.space.lg,
    gap: theme.space.md,
  },
  header: { justifyContent: "space-between", width: "100%" },
  title: { color: theme.colors.text, fontSize: theme.font.lg, fontWeight: "700" },
  close: { color: theme.colors.muted, fontSize: theme.font.sm },
  list: { maxHeight: 380 },
});
