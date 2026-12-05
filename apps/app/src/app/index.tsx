import { Redirect } from "expo-router";
import { useAuth } from "../lib/auth-context";
import { useBootstrapStatus } from "../lib/queries";

export default function IndexRoute() {
  const { status } = useAuth();
  const bootstrap = useBootstrapStatus();

  if (status === "authenticated") return <Redirect href="/home" />;
  if (status === "loading" || bootstrap.isLoading) return null;

  // A fresh server has no users yet: send people straight to the admin sign-up instead of a
  // login form they cannot possibly satisfy.
  return <Redirect href={bootstrap.data?.needsFirstUser ? "/register?first=1" : "/login"} />;
}
