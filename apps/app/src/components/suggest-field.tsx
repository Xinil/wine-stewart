import { useMemo, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { theme } from "../theme";
import { Chip, Row, TextField } from "./ui";

/**
 * Free-text field that also offers values already in the cellar (producers, varietals…).
 * Typing anything is allowed; the chips are shortcuts, not a closed list.
 */
export function SuggestField({
  label,
  value,
  onChangeText,
  options,
  placeholder,
  style,
  hint,
  testID,
}: {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  options: string[];
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
  hint?: string;
  testID?: string;
}) {
  const [touched, setTouched] = useState(false);

  const suggestions = useMemo(() => {
    const needle = value.trim().toLowerCase();
    if (!needle) return [];
    const seen = new Set<string>();
    return options
      .filter((option) => {
        const lower = option.toLowerCase();
        if (!lower.includes(needle) || lower === needle) return false;
        if (seen.has(lower)) return false;
        seen.add(lower);
        return true;
      })
      .sort((left, right) => left.localeCompare(right))
      .slice(0, 6);
  }, [options, value]);

  return (
    <View style={[styles.wrap, style]}>
      <TextField
        label={label}
        value={value}
        onChangeText={(next) => {
          setTouched(true);
          onChangeText(next);
        }}
        onFocus={() => setTouched(true)}
        placeholder={placeholder}
        hint={hint}
        testID={testID}
        autoCapitalize="words"
      />
      {touched && suggestions.length > 0 ? (
        <Row gap={6} style={styles.chips}>
          {suggestions.map((option) => (
            <Chip
              key={option}
              label={option}
              selected={false}
              onPress={() => onChangeText(option)}
            />
          ))}
        </Row>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.space.xs },
  chips: { flexWrap: "wrap" },
});
