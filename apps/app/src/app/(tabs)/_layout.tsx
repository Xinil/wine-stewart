import { Redirect, Tabs } from "expo-router";
import { StyleSheet, View } from "react-native";
import { AppHeader, BottomBar, SideRail } from "../../components/navigation";
import { useAuth } from "../../lib/auth-context";
import { useIsDesktop } from "../../lib/use-responsive";
import { theme } from "../../theme";

export default function TabsLayout() {
  const { status } = useAuth();
  const isDesktop = useIsDesktop();

  if (status !== "authenticated") return <Redirect href="/login" />;

  return (
    <View style={[styles.root, isDesktop ? styles.rootDesktop : null]}>
      {isDesktop ? <SideRail /> : null}

      <View style={styles.main}>
        <AppHeader />
        <View style={styles.content}>
          <Tabs
            screenOptions={{
              headerShown: false,
              sceneStyle: { backgroundColor: theme.colors.background },
            }}
            tabBar={() => null}
          >
            <Tabs.Screen name="home" options={{ title: "Home" }} />
            <Tabs.Screen name="inventory" options={{ title: "Inventory" }} />
            <Tabs.Screen name="ratings" options={{ title: "Ratings" }} />
            <Tabs.Screen name="settings" options={{ title: "Settings" }} />
            <Tabs.Screen name="admin" options={{ title: "Admin" }} />
          </Tabs>
        </View>
      </View>

      {!isDesktop ? <BottomBar /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  rootDesktop: { flexDirection: "row" },
  main: { flex: 1 },
  content: { flex: 1 },
});
