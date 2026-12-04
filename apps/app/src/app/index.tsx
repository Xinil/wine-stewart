import { Redirect } from "expo-router";
import { useAuth } from "../lib/auth-context";

export default function IndexRoute() {
  const { status } = useAuth();
  return <Redirect href={status === "authenticated" ? "/home" : "/login"} />;
}
