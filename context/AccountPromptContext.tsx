import { GoogleIcon } from "@/components/GoogleIcon";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { ACCOUNT_ACTION_COPY, type AccountAction } from "@/utils/guestAccess";
import { openEventisWebPage } from "@/utils/openEventisWeb";

const AccountPromptContext = createContext<((action?: AccountAction) => boolean) | null>(null);

export function AccountPromptProvider({ children }: { children: React.ReactNode }) {
  const { user, isLoading, signInWithSocial, sendEmailCode } = useAuth();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const [action, setAction] = useState<AccountAction | null>(null);
  const [step, setStep] = useState<"methods" | "email">("methods");
  const [emailMode, setEmailMode] = useState<"login" | "register">("register");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [focusedField, setFocusedField] = useState<"username" | "email" | null>(null);
  const [emailLoading, setEmailLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<"google" | "apple" | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [missingAccount, setMissingAccount] = useState(false);
  const [existingAccount, setExistingAccount] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const submitting = useRef(false);

  const resetForm = useCallback(() => {
    setStep("methods");
    setErrorMessage(null);
    setMissingAccount(false);
    setExistingAccount(false);
    setFocusedField(null);
    setEmailLoading(false);
    setSocialLoading(null);
    setKeyboardHeight(0);
    submitting.current = false;
  }, []);

  const requireAccount = useCallback((reason: AccountAction = "continue") => {
    if (user) return true;
    if (!isLoading) {
      resetForm();
      setEmailMode(reason === "login" ? "login" : "register");
      setAction(reason);
    }
    return false;
  }, [user, isLoading, resetForm]);

  useEffect(() => {
    if (user) {
      setAction(null);
      resetForm();
    }
  }, [user, resetForm]);

  // Track exact native keyboard height inside the Modal so the sheet rests flush above the keyboard without jumping.
  useEffect(() => {
    if (!action || Platform.OS === "web" || typeof Keyboard?.addListener !== "function") {
      setKeyboardHeight(0);
      return;
    }
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, (event) => {
      const h = event?.endCoordinates?.height ?? 0;
      setKeyboardHeight(h > 0 ? h : 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [action]);

  const copy = ACCOUNT_ACTION_COPY[action ?? "continue"];
  const busy = emailLoading || Boolean(socialLoading);

  const close = () => {
    if (busy) return;
    Keyboard?.dismiss?.();
    setAction(null);
    resetForm();
  };

  const openLegal = (destination: "/legal/terms" | "/legal/privacy") => {
    if (busy) return;
    Keyboard?.dismiss?.();
    void openEventisWebPage(destination === "/legal/privacy" ? "privacy" : "terms");
  };

  const handleSocial = async (provider: "google" | "apple") => {
    if (busy || !signInWithSocial) return;
    setErrorMessage(null);
    setSocialLoading(provider);
    try {
      await signInWithSocial(provider);
      setAction(null);
      resetForm();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not complete sign in. Please try again.",
      );
    } finally {
      setSocialLoading(null);
    }
  };

  const handleEmailContinue = async () => {
    if (busy || submitting.current) return;
    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = username.trim();
    setErrorMessage(null);
    setMissingAccount(false);
    setExistingAccount(false);

    if (emailMode === "register" && cleanUsername.length < 2) {
      setErrorMessage("Enter a name or username with at least 2 characters.");
      return;
    }
    if (!cleanEmail) {
      setErrorMessage("Please enter your email address.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 255) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    if (!sendEmailCode) {
      Keyboard?.dismiss?.();
      setAction(null);
      resetForm();
      router.push(emailMode === "login" ? "/auth/login" : "/auth/register");
      return;
    }

    submitting.current = true;
    setEmailLoading(true);
    try {
      const challenge = await sendEmailCode(
        emailMode === "register"
          ? { email: cleanEmail, purpose: "register", username: cleanUsername }
          : { email: cleanEmail, purpose: "login" },
      );
      Keyboard?.dismiss?.();
      setAction(null);
      resetForm();
      router.push({
        pathname: "/auth/otp",
        params: {
          email: cleanEmail,
          purpose: emailMode,
          ...(emailMode === "register" ? { username: cleanUsername } : {}),
          challengeId: challenge.challengeId,
        },
      } as any);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : "";
      if (emailMode === "login" && status === 404) {
        setMissingAccount(true);
        setErrorMessage("No account found with this email yet.");
      } else if (
        emailMode === "register" &&
        (status === 409 || (status === 400 && msg.toLowerCase().includes("already")))
      ) {
        setExistingAccount(true);
        setErrorMessage("An account with this email already exists.");
      } else if (status === 429) {
        setErrorMessage("Too many attempts. Please wait a moment and try again.");
      } else {
        setErrorMessage(msg || "Could not continue with email. Please try again.");
      }
    } finally {
      submitting.current = false;
      setEmailLoading(false);
    }
  };

  const showApple = Platform.OS === "ios";
  const keyboardOpen = keyboardHeight > 0;

  return (
    <AccountPromptContext.Provider value={requireAccount}>
      {children}
      <Modal
        visible={!!action && !user}
        transparent
        presentationStyle="overFullScreen"
        statusBarTranslucent
        animationType="slide"
        onRequestClose={close}
      >
        <View style={[styles.overlay, { paddingBottom: keyboardHeight }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (keyboardOpen) Keyboard?.dismiss?.();
              else close();
            }}
            accessibilityRole="button"
            accessibilityLabel="Keep exploring"
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                minHeight: keyboardOpen ? undefined : 455,
                maxHeight: keyboardOpen ? "88%" : "92%",
                paddingBottom: keyboardOpen ? 16 : Math.max(insets.bottom, 20) + 18,
              },
            ]}
            accessibilityViewIsModal
          >
            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                styles.sheetScrollContent,
                !keyboardOpen && styles.sheetScrollSpaced,
              ]}
            >
              <View style={styles.sheetTop}>
                <View style={[styles.handle, { backgroundColor: colors.border }]} />

                {step === "methods" ? (
                  <>
                    <View style={styles.headerRow}>
                      <Text style={[styles.title, { color: colors.foreground }]}>{copy.title}</Text>
                      <Pressable
                        onPress={close}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel="Close login sheet"
                        style={[styles.circleBtn, { backgroundColor: colors.secondary }]}
                      >
                        <Ionicons name="close" size={18} color={colors.foreground} />
                      </Pressable>
                    </View>

                    <Text style={[styles.message, { color: colors.mutedForeground }]}>{copy.message}</Text>

                    {errorMessage ? (
                      <Text style={[styles.errorText, { color: colors.destructive }]} accessibilityRole="alert">
                        {errorMessage}
                      </Text>
                    ) : null}

                    <View style={styles.actions}>
                      <Pressable
                        onPress={() => void handleSocial("google")}
                        disabled={busy}
                        accessibilityRole="button"
                        accessibilityLabel="Continue with Google"
                        style={({ pressed }) => [
                          styles.googleBtn,
                          {
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                            opacity: pressed || socialLoading === "google" ? 0.8 : 1,
                          },
                        ]}
                      >
                        {socialLoading === "google" ? (
                          <ActivityIndicator size="small" color={colors.foreground} />
                        ) : (
                          <View style={styles.btnInner}>
                            <GoogleIcon size={19} />
                            <Text style={[styles.label, { color: colors.foreground }]}>
                              Continue with Google
                            </Text>
                          </View>
                        )}
                      </Pressable>

                      {showApple ? (
                        <Pressable
                          onPress={() => void handleSocial("apple")}
                          disabled={busy}
                          accessibilityRole="button"
                          accessibilityLabel="Sign in with Apple"
                          style={({ pressed }) => [
                            styles.appleBtn,
                            { opacity: pressed || socialLoading === "apple" ? 0.8 : 1 },
                          ]}
                        >
                          {socialLoading === "apple" ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <View style={styles.btnInner}>
                              <Ionicons name="logo-apple" size={20} color="#FFFFFF" />
                              <Text style={styles.appleBtnText}>Sign in with Apple</Text>
                            </View>
                          )}
                        </Pressable>
                      ) : null}

                      <Pressable
                        onPress={() => {
                          setErrorMessage(null);
                          setMissingAccount(false);
                          setExistingAccount(false);
                          setStep("email");
                        }}
                        disabled={busy}
                        accessibilityRole="button"
                        accessibilityLabel="Continue with email"
                        style={({ pressed }) => [
                          styles.emailBtn,
                          { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
                        ]}
                      >
                        <Text style={styles.emailBtnText}>Continue with email</Text>
                      </Pressable>
                    </View>
                  </>
                ) : (
                  <>
                    <View style={styles.headerRow}>
                      <View style={styles.emailHeaderLeft}>
                        <Pressable
                          onPress={() => {
                            Keyboard?.dismiss?.();
                            setErrorMessage(null);
                            setMissingAccount(false);
                            setExistingAccount(false);
                            setStep("methods");
                          }}
                          hitSlop={10}
                          accessibilityRole="button"
                          accessibilityLabel="Back to sign in options"
                          style={[styles.circleBtn, { backgroundColor: colors.secondary }]}
                        >
                          <Ionicons name="chevron-back" size={18} color={colors.foreground} />
                        </Pressable>
                        <Text style={[styles.title, { color: colors.foreground }]}>
                          {emailMode === "login" ? "Log in with email" : "Sign up with email"}
                        </Text>
                      </View>
                      <Pressable
                        onPress={close}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel="Close login sheet"
                        style={[styles.circleBtn, { backgroundColor: colors.secondary }]}
                      >
                        <Ionicons name="close" size={18} color={colors.foreground} />
                      </Pressable>
                    </View>

                    <Text style={[styles.message, { color: colors.mutedForeground }]}>
                      {emailMode === "login"
                        ? "Enter your email and we'll send you a quick sign-in code."
                        : "Enter your name and email to get started with a verification code."}
                    </Text>

                    <View style={styles.actions}>
                      {emailMode === "register" ? (
                        <View
                          style={[
                            styles.inputPill,
                            {
                              backgroundColor: colors.input,
                              borderColor:
                                focusedField === "username" ? colors.primary : colors.border,
                            },
                          ]}
                        >
                          <Ionicons
                            name="person-outline"
                            size={18}
                            color={focusedField === "username" ? colors.primary : colors.mutedForeground}
                          />
                          <TextInput
                            value={username}
                            onChangeText={(value) => {
                              setUsername(value);
                              if (errorMessage) setErrorMessage(null);
                            }}
                            onFocus={() => setFocusedField("username")}
                            onBlur={() => setFocusedField(null)}
                            placeholder="Full name or username"
                            placeholderTextColor={colors.mutedForeground}
                            autoCapitalize="words"
                            autoCorrect={false}
                            returnKeyType="next"
                            accessibilityLabel="Full name or username"
                            style={[styles.inputText, { color: colors.foreground }]}
                          />
                        </View>
                      ) : null}

                      <View
                        style={[
                          styles.inputPill,
                          {
                            backgroundColor: colors.input,
                            borderColor: errorMessage
                              ? colors.destructive
                              : focusedField === "email"
                                ? colors.primary
                                : colors.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="mail-outline"
                          size={18}
                          color={focusedField === "email" ? colors.primary : colors.mutedForeground}
                        />
                        <TextInput
                          value={email}
                          onChangeText={(value) => {
                            setEmail(value);
                            if (errorMessage) setErrorMessage(null);
                            if (missingAccount) setMissingAccount(false);
                            if (existingAccount) setExistingAccount(false);
                          }}
                          onFocus={() => setFocusedField("email")}
                          onBlur={() => setFocusedField(null)}
                          placeholder="Email address"
                          placeholderTextColor={colors.mutedForeground}
                          keyboardType="email-address"
                          autoCapitalize="none"
                          autoCorrect={false}
                          returnKeyType="done"
                          onSubmitEditing={() => void handleEmailContinue()}
                          accessibilityLabel="Email address"
                          style={[styles.inputText, { color: colors.foreground }]}
                        />
                      </View>

                      {errorMessage ? (
                        <Text style={[styles.errorText, { color: colors.destructive }]} accessibilityRole="alert">
                          {errorMessage}
                        </Text>
                      ) : null}

                      {missingAccount ? (
                        <Pressable
                          onPress={() => {
                            setMissingAccount(false);
                            setErrorMessage(null);
                            setEmailMode("register");
                          }}
                          accessibilityRole="button"
                          style={styles.inlineSwitchBtn}
                        >
                          <Text style={[styles.inlineSwitchText, { color: colors.primary }]}>
                            Create an account with this email →
                          </Text>
                        </Pressable>
                      ) : null}

                      {existingAccount ? (
                        <Pressable
                          onPress={() => {
                            setExistingAccount(false);
                            setErrorMessage(null);
                            setEmailMode("login");
                          }}
                          accessibilityRole="button"
                          style={styles.inlineSwitchBtn}
                        >
                          <Text style={[styles.inlineSwitchText, { color: colors.primary }]}>
                            Log in with this email instead →
                          </Text>
                        </Pressable>
                      ) : null}

                      <Pressable
                        onPress={() => void handleEmailContinue()}
                        disabled={busy}
                        accessibilityRole="button"
                        accessibilityLabel={emailMode === "login" ? "Send login code" : "Send signup code"}
                        style={({ pressed }) => [
                          styles.emailBtn,
                          {
                            backgroundColor: colors.primary,
                            opacity: busy ? 0.65 : pressed ? 0.86 : 1,
                          },
                        ]}
                      >
                        {emailLoading ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.emailBtnText}>Continue</Text>
                        )}
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          setErrorMessage(null);
                          setMissingAccount(false);
                          setExistingAccount(false);
                          setEmailMode((current) => (current === "login" ? "register" : "login"));
                        }}
                        accessibilityRole="button"
                        style={styles.modeToggleRow}
                      >
                        <Text style={[styles.modeToggleMuted, { color: colors.mutedForeground }]}>
                          {emailMode === "login"
                            ? "Don't have an account? "
                            : "Already have an account? "}
                        </Text>
                        <Text style={[styles.modeToggleAction, { color: colors.primary }]}>
                          {emailMode === "login" ? "Sign up" : "Log in"}
                        </Text>
                      </Pressable>
                    </View>
                  </>
                )}
              </View>

              <Text style={[styles.legalText, { color: colors.mutedForeground }]}>
                By proceeding, you agree to Eventis&apos;s{" "}
                <Text
                  onPress={() => openLegal("/legal/terms")}
                  accessibilityRole="link"
                  style={[styles.legalLink, { color: colors.foreground }]}
                >
                  Terms and Conditions
                </Text>
                {" "}and{" "}
                <Text
                  onPress={() => openLegal("/legal/privacy")}
                  accessibilityRole="link"
                  style={[styles.legalLink, { color: colors.foreground }]}
                >
                  Privacy Policy
                </Text>
                .
              </Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </AccountPromptContext.Provider>
  );
}

export function useRequireAccount() {
  const requireAccount = useContext(AccountPromptContext);
  if (!requireAccount) throw new Error("useRequireAccount must be used within AccountPromptProvider");
  return requireAccount;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.52)" },
  sheet: {
    width: "100%",
    maxWidth: 540,
    alignSelf: "center",
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 24,
    paddingTop: 14,
  },
  sheetScrollContent: {
    gap: 18,
  },
  sheetScrollSpaced: {
    flexGrow: 1,
    justifyContent: "space-between",
  },
  sheetTop: {
    gap: 14,
  },
  handle: { alignSelf: "center", width: 42, height: 4, borderRadius: 2, marginBottom: 8 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  emailHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexShrink: 1,
  },
  title: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.4 },
  circleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  message: { fontSize: 15, lineHeight: 22, marginBottom: 6 },
  errorText: { fontSize: 12.5, fontFamily: "Inter_500Medium" },
  actions: { gap: 13 },
  btnInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  googleBtn: {
    minHeight: 54,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  appleBtn: {
    minHeight: 54,
    borderRadius: 999,
    backgroundColor: "#000000",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  appleBtnText: { color: "#FFFFFF", fontSize: 15.5, fontFamily: "Inter_600SemiBold" },
  emailBtn: {
    minHeight: 54,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  emailBtnText: { color: "#FFFFFF", fontSize: 15.5, fontFamily: "Inter_600SemiBold" },
  label: { fontSize: 15.5, fontFamily: "Inter_600SemiBold" },
  inputPill: {
    minHeight: 54,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  inputText: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    paddingVertical: 10,
  },
  inlineSwitchBtn: { paddingVertical: 2 },
  inlineSwitchText: { fontSize: 13.5, fontFamily: "Inter_600SemiBold" },
  modeToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
  },
  modeToggleMuted: { fontSize: 13.5, fontFamily: "Inter_400Regular" },
  modeToggleAction: { fontSize: 13.5, fontFamily: "Inter_600SemiBold" },
  legalText: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 6,
    paddingHorizontal: 8,
    fontFamily: "Inter_400Regular",
  },
  legalLink: {
    fontFamily: "Inter_600SemiBold",
    textDecorationLine: "underline",
  },
});
