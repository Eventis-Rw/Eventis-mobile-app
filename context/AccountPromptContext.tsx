import { useRouter } from "expo-router";
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { ACCOUNT_ACTION_COPY, type AccountAction } from "@/utils/guestAccess";

const AccountPromptContext = createContext<((action?: AccountAction) => boolean) | null>(null);

export function AccountPromptProvider({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const [action, setAction] = useState<AccountAction | null>(null);
  const requireAccount = useCallback((reason: AccountAction = "continue") => {
    if (user) return true;
    if (!isLoading) setAction(reason);
    return false;
  }, [user, isLoading]);
  useEffect(() => { if (user) setAction(null); }, [user]);
  const copy = ACCOUNT_ACTION_COPY[action ?? "continue"];
  const open = (destination: "/auth/login" | "/auth/register") => { setAction(null); router.push(destination); };

  return <AccountPromptContext.Provider value={requireAccount}>
    {children}
    <Modal visible={!!action && !user} transparent animationType="slide" onRequestClose={() => setAction(null)}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setAction(null)} accessibilityRole="button" accessibilityLabel="Keep exploring" />
        <View style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom, 16) + 12 }]} accessibilityViewIsModal>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <Text style={[styles.title, { color: colors.foreground }]}>{copy.title}</Text>
          <Text style={[styles.message, { color: colors.mutedForeground }]}>{copy.message}</Text>
          <Pressable onPress={() => open("/auth/register")} style={[styles.primary, { backgroundColor: colors.primary }]} accessibilityRole="button"><Text style={styles.primaryText}>Create an account</Text></Pressable>
          <Pressable onPress={() => open("/auth/login")} style={[styles.primary, { borderWidth: 1, borderColor: colors.border }]} accessibilityRole="button"><Text style={[styles.label, { color: colors.foreground }]}>Log in</Text></Pressable>
          <Pressable onPress={() => setAction(null)} style={styles.dismiss} accessibilityRole="button"><Text style={[styles.label, { color: colors.mutedForeground }]}>Keep exploring</Text></Pressable>
        </View>
      </View>
    </Modal>
  </AccountPromptContext.Provider>;
}

export function useRequireAccount() {
  const requireAccount = useContext(AccountPromptContext);
  if (!requireAccount) throw new Error("useRequireAccount must be used within AccountPromptProvider");
  return requireAccount;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: { width: "100%", maxWidth: 540, alignSelf: "center", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, gap: 12 },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 6 },
  title: { fontSize: 25, fontFamily: "Inter_700Bold" },
  message: { fontSize: 15, lineHeight: 23, marginBottom: 10 },
  primary: { minHeight: 50, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  primaryText: { color: "#FFFFFF", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  label: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  dismiss: { minHeight: 40, alignItems: "center", justifyContent: "center" },
});
