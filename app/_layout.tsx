import AsyncStorage from "@react-native-async-storage/async-storage";
import { LAST_ACTIVE_AT_KEY } from "@/constants/onboarding";
import { AccountPromptProvider, useRequireAccount } from "@/context/AccountPromptContext";
import { isGuestRoute } from "@/utils/guestAccess";
import { useFonts } from "expo-font";
import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import { NavigationBar } from "expo-navigation-bar";
import * as SplashScreen from "expo-splash-screen";
import * as SystemUI from "expo-system-ui";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useRef } from "react";
import { AppState, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { KeyboardProvider } from "@/components/KeyboardCompat";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { ChatProvider } from "@/context/ChatContext";
import { CallProvider } from "@/context/CallContext";
import { ThemeProvider, useTheme } from "@/context/ThemeContext";
import { BookingsProvider } from "@/context/BookingsContext";
import { EventsProvider } from "@/context/EventsContext";
import { StoriesProvider } from "@/context/StoriesContext";
import { AnalyticsProvider } from "@/context/AnalyticsContext";
import { FindLoveChatProvider } from "@/context/FindLoveChatContext";
import { FindLoveDemoProvider } from "@/context/FindLoveDemoContext";
import { FindLoveNotificationsProvider } from "@/context/FindLoveNotificationsContext";
import { LoveProfilesProvider } from "@/context/LoveProfilesContext";
import { MyLoveProfileProvider } from "@/context/MyLoveProfileContext";
import { NotificationsProvider } from "@/context/NotificationsContext";
import { NotificationPopupHost } from "@/components/NotificationPopup";
import { AppBlurTargetProvider } from "@/components/BlurredSheet";
import { FIND_LOVE_ENABLED } from "@/services/findLoveService";
import { useDevicePush } from "@/hooks/useDevicePush";
import { useLocationEventNotifications } from "@/hooks/useLocationEventNotifications";
import { useColors } from "@/hooks/useColors";
import { loadHapticsEnabled } from "@/utils/haptics";

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

function ThemedStatusBar() {
  const { scheme } = useTheme();
  const colors = useColors();

  useEffect(() => {
    if (Platform.OS === "web") return;
    void SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});
    if (Platform.OS === "android") {
      NavigationBar.setStyle(scheme === "dark" ? "dark" : "light");
    }
  }, [colors.background, scheme]);

  return <StatusBar style={scheme === "dark" ? "light" : "dark"} />;
}

function RootLayoutNav() {
  const { user, isAuthenticated, isLoading } = useAuth();
  useEffect(() => {
    void loadHapticsEnabled();
    const recordActive = () => {
      void AsyncStorage.setItem(LAST_ACTIVE_AT_KEY, String(Date.now())).catch(() => {});
    };
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "background" || nextState === "inactive") {
        recordActive();
      }
    });
    return () => {
      recordActive();
      sub.remove();
    };
  }, []);
  useDevicePush(isAuthenticated && !user?.isDemo ? user?.id : undefined);
  useLocationEventNotifications(isAuthenticated && !user?.isDemo);
  const segments = useSegments();
  const requireAccount = useRequireAccount();
  const router = useRouter();
  const colors = useColors();
  const wasAuthenticated = useRef(isAuthenticated);

  useEffect(() => {
    if (isLoading) return;
    const signedOut = wasAuthenticated.current && !isAuthenticated;
    wasAuthenticated.current = isAuthenticated;
    const inAuthGroup = segments[0] === "auth";

    if (isAuthenticated && inAuthGroup) {
      router.replace("/(tabs)" as any);
    } else if (!isAuthenticated && !isGuestRoute(segments)) {
      router.replace("/(tabs)" as any);
      if (!signedOut) requireAccount("continue");
    }
  }, [isAuthenticated, isLoading, segments, router, requireAccount]);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
      <Stack.Screen name="presentation-splash" options={{ gestureEnabled: false, animation: "fade" }} />
      <Stack.Screen name="(tabs)" options={{ animation: "none" }} />
      <Stack.Screen name="profile/index" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="profile/edit" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="settings" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="tickets" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="notifications" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="search" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="auth" options={{ animation: "none" }} />
      <Stack.Screen
        name="event/[id]"
        options={{ animation: "slide_from_right" }}
      />
      <Stack.Screen name="love" options={{ animation: "fade", gestureEnabled: false }} />
      <Stack.Screen name="chat" dangerouslySingular options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="invite/[token]" options={{ animation: "fade" }} />
      <Stack.Screen
        name="booking/[id]"
        options={{ presentation: "modal", animation: "slide_from_bottom" }}
      />
      <Stack.Screen name="ticket/[id]" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="saved-events" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="preferences" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="verify-phone" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="security" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="privacy-visibility" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="delete-account" options={{ animation: "slide_from_right", gestureEnabled: false }} />
      <Stack.Screen
        name="assistant"
        options={{
          presentation: "modal",
          animation: "slide_from_bottom",
        }}
      />
      <Stack.Screen name="help" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="report-problem" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="legal/[doc]" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="about" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="organiser-profile/[id]" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="business" />
      <Stack.Screen name="organiser" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="scanner" options={{ animation: "slide_from_bottom" }} />
    </Stack>
  );
}

export default function RootLayout() {
  // Force SF-Pro-Rounded-style Nunito across iPhone, Android & Web.
  // Aliasing the existing Inter_* family keys updates every screen cleanly in one place.
  const nunito400 = require("../assets/fonts/Nunito_400Regular.ttf");
  const nunito500 = require("../assets/fonts/Nunito_500Medium.ttf");
  const nunito600 = require("../assets/fonts/Nunito_600SemiBold.ttf");
  const nunito700 = require("../assets/fonts/Nunito_700Bold.ttf");
  const nunito800 = require("../assets/fonts/Nunito_800ExtraBold.ttf");
  const nunito900 = require("../assets/fonts/Nunito_900Black.ttf");

  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
    ...Feather.font,
    ...MaterialCommunityIcons.font,
    Inter_400Regular: nunito400,
    Inter_500Medium: nunito500,
    Inter_600SemiBold: nunito600,
    Inter_700Bold: nunito700,
    Inter_800ExtraBold: nunito800,
    Inter_900Black: nunito900,
    Nunito_400Regular: nunito400,
    Nunito_500Medium: nunito500,
    Nunito_600SemiBold: nunito600,
    Nunito_700Bold: nunito700,
    Nunito_800ExtraBold: nunito800,
    Nunito_900Black: nunito900,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ThemedAppSurface />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

// Keep FindLove state out of the app until the launch switch is enabled.
function FindLoveProviders({ children }: { children: React.ReactNode }) {
  if (!FIND_LOVE_ENABLED) return <>{children}</>;
  return (
    <MyLoveProfileProvider>
      <LoveProfilesProvider>
        <FindLoveDemoProvider>
          <FindLoveNotificationsProvider>
            <FindLoveChatProvider>{children}</FindLoveChatProvider>
          </FindLoveNotificationsProvider>
        </FindLoveDemoProvider>
      </LoveProfilesProvider>
    </MyLoveProfileProvider>
  );
}

function ThemedAppSurface() {
  const colors = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ThemedStatusBar />
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <GestureHandlerRootView
            style={{ flex: 1, backgroundColor: colors.background }}
          >
            <KeyboardProvider
              statusBarTranslucent
              navigationBarTranslucent
              preserveEdgeToEdge
            >
              <AuthProvider>
                <AccountPromptProvider>
                  <NotificationsProvider>
                    <ChatProvider>
                      <View style={{ flex: 1 }}>
                        <CallProvider>
                          <EventsProvider>
                            <AnalyticsProvider>
                              <FindLoveProviders>
                                <BookingsProvider>
                                  <StoriesProvider>
                                    <AppBlurTargetProvider overlay={<NotificationPopupHost />}>
                                      <RootLayoutNav />
                                    </AppBlurTargetProvider>
                                  </StoriesProvider>
                                </BookingsProvider>
                              </FindLoveProviders>
                            </AnalyticsProvider>
                          </EventsProvider>
                        </CallProvider>
                      </View>
                    </ChatProvider>
                  </NotificationsProvider>
                </AccountPromptProvider>
              </AuthProvider>
            </KeyboardProvider>
          </GestureHandlerRootView>
        </QueryClientProvider>
      </ErrorBoundary>
    </View>
  );
}
