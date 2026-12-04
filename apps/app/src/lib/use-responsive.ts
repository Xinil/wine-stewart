import { useWindowDimensions } from "react-native";
import { breakpoints } from "../theme";

/** Single source of truth for the desktop/mobile split used by the shell. */
export function useIsDesktop(): boolean {
  const { width } = useWindowDimensions();
  return width >= breakpoints.desktop;
}
