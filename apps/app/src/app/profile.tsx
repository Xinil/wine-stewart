import { Redirect } from "expo-router";

// Older links and installed PWAs still point at /profile.
export default function LegacyProfileRoute() {
  return <Redirect href="/settings" />;
}
