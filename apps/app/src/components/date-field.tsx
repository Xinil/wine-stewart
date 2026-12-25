import { useRef } from "react";
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { TextField } from "./ui";
import { theme } from "../theme";

const STYLE_ID = "wine-stewart-flatpickr";

/** flatpickr ships its own CSS; this is a compact dark version that matches the app shell. */
const FLATPICKR_CSS = `
.flatpickr-calendar{position:absolute;z-index:9999;box-sizing:border-box;width:307px;padding:8px;
  background:${theme.colors.surface};border:1px solid ${theme.colors.border};border-radius:12px;
  box-shadow:0 24px 60px rgba(0,0,0,.55);font-family:inherit;color:${theme.colors.text};opacity:0;display:none}
.flatpickr-calendar.open{display:block;opacity:1}
.flatpickr-calendar.arrowTop:before,.flatpickr-calendar.arrowTop:after{display:none}
.flatpickr-innerContainer,.flatpickr-rContainer,.flatpickr-days{width:100%}
.flatpickr-months{display:flex;align-items:center;justify-content:space-between;padding:4px 4px 8px}
.flatpickr-month{flex:1;display:flex;align-items:center;justify-content:center;gap:6px}
.flatpickr-current-month{font-size:14px;font-weight:700;color:${theme.colors.text};display:flex;gap:6px;align-items:center}
.flatpickr-current-month .numInputWrapper{display:none}
.flatpickr-current-month select{background:${theme.colors.surfaceAlt};color:${theme.colors.text};
  border:1px solid ${theme.colors.border};border-radius:8px;padding:2px 4px;font-size:13px}
.flatpickr-prev-month,.flatpickr-next-month{color:${theme.colors.muted};cursor:pointer;padding:4px 8px;font-size:16px}
.flatpickr-prev-month:hover,.flatpickr-next-month:hover{color:${theme.colors.accent}}
.flatpickr-weekdays{display:flex;justify-content:space-around;padding:4px 0}
span.flatpickr-weekday{color:${theme.colors.muted};font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.dayContainer{display:flex;flex-wrap:wrap;justify-content:space-around;width:100%}
.flatpickr-day{display:flex;align-items:center;justify-content:center;width:40px;height:34px;margin:1px;
  border-radius:8px;color:${theme.colors.text};font-size:13px;cursor:pointer;border:1px solid transparent}
.flatpickr-day:hover{background:${theme.colors.surfaceAlt}}
.flatpickr-day.today{border-color:${theme.colors.border}}
.flatpickr-day.selected{background:${theme.colors.accent};color:${theme.colors.accentText};font-weight:700}
.flatpickr-day.flatpickr-disabled{color:${theme.colors.muted};opacity:.35;cursor:not-allowed}
.flatpickr-day.prevMonthDay,.flatpickr-day.nextMonthDay{color:${theme.colors.muted};opacity:.4}
.ws-picker-footer{display:flex;justify-content:flex-end;margin-top:6px;padding-top:6px;
  border-top:1px solid ${theme.colors.border}}
.ws-now-button{background:${theme.colors.accent};color:${theme.colors.accentText};border:0;
  border-radius:8px;padding:6px 16px;font-size:13px;font-weight:700;cursor:pointer}
.ws-now-button:hover{opacity:.9}
`;

function ensureStyles() {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = FLATPICKR_CSS;
  document.head.appendChild(style);
}

/**
 * Date input. Web gets a flatpickr calendar; native keeps the typed YYYY-MM-DD field.
 * Values are always ISO (YYYY-MM-DD), which is what the API stores.
 */
export function DateField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  style,
  minDate,
  maxDate,
  withTime = false,
  testID,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  style?: StyleProp<ViewStyle>;
  minDate?: string;
  maxDate?: string;
  /** Adds an HH:mm picker; values then read "YYYY-MM-DD HH:mm". */
  withTime?: boolean;
  testID?: string;
}) {
  const anchorRef = useRef<HTMLElement | null>(null);

  const openPicker = async () => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    try {
      ensureStyles();
      const anchor = anchorRef.current;

      const input = document.createElement("input");
      input.type = "text";
      input.tabIndex = -1;
      input.style.position = "fixed";
      input.style.opacity = "0";
      input.style.pointerEvents = "none";
      input.style.height = "1px";
      input.style.width = "1px";
      document.body.appendChild(input);

      const { default: flatpickr } = await import("flatpickr");
      let closed = false;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        instance.destroy();
        input.remove();
      };

      const instance = flatpickr(input, {
        defaultDate: value || undefined,
        dateFormat: withTime ? "Y-m-d H:i" : "Y-m-d",
        enableTime: withTime,
        time_24hr: true,
        disableMobile: true,
        closeOnSelect: true,
        positionElement: anchor ?? undefined,
        minDate: minDate ?? undefined,
        maxDate: maxDate ?? undefined,
        onChange: (_dates, dateStr) => {
          if (dateStr) onChange(dateStr);
        },
        // "Now" lives inside the calendar instead of as a separate button next to the field.
        onReady: (_dates, _str, fp) => {
          const format = withTime ? "Y-m-d H:i" : "Y-m-d";
          const footer = document.createElement("div");
          footer.className = "ws-picker-footer";
          const button = document.createElement("button");
          button.type = "button";
          button.className = "ws-now-button";
          button.textContent = "Now";
          button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            const now = new Date();
            const stamp = fp.formatDate(now, format);
            fp.setDate(now, false);
            onChange(stamp);
            fp.close();
          });
          footer.appendChild(button);
          fp.calendarContainer.appendChild(footer);
        },
        // onClose also picks up the value: some flatpickr paths write the input only on close.
        onClose: () => {
          const picked = input.value;
          if (picked) onChange(picked);
          cleanup();
        },
      });
      instance.open();
    } catch {
      // A failed picker should never block typing a date by hand.
    }
  };

  return (
    <View style={[styles.row, style]}>
      <TextField
        label={label}
        value={value}
        onChangeText={onChange}
        placeholder={
          placeholder ?? (withTime ? "YYYY-MM-DD HH:mm" : "YYYY-MM-DD")
        }
        hint={hint}
        autoCapitalize="none"
        autoCorrect={false}
        testID={testID}
        style={styles.flex}
      />
      {Platform.OS === "web" ? (
        <Pressable
          ref={(node) => {
            anchorRef.current = (node as unknown as HTMLElement) ?? null;
          }}
          accessibilityRole="button"
          accessibilityLabel={`Pick ${label}`}
          onPress={() => void openPicker()}
          style={({ pressed }) => [styles.pick, pressed ? styles.pickPressed : null]}
        >
          <Text style={styles.pickLabel}>Pick</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-end", gap: theme.space.xs },
  flex: { flexGrow: 1, flexBasis: 0 },
  pick: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  pickPressed: { opacity: 0.8 },
  pickLabel: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600" },
});
