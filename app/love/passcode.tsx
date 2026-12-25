import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { FindLovePasscodeResetModal } from "@/components/love/FindLovePasscodeResetModal";
import { FindLovePasscodeScreen } from "@/components/love/FindLovePasscodeScreen";
import { LoveScreenShell } from "@/components/love/LoveScreenShell";
import { useFindLovePasscode } from "@/context/FindLovePasscodeContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useColors } from "@/hooks/useColors";
import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";

type ManageStep =
  | "overview"
  | "create"
  | "confirm"
  | "verify-change"
  | "verify-disable";

/**
 * FindLove 6-digit Privacy Passcode setup & settings screen.
 * - `mode=setup`: shown right after age verification (with an optional Skip).
 * - default (from Me tab): creates a new 6-digit passcode when off, or manages
 *   (Change / Lock now / Turn off) when already enabled.
 */
export default function FindLovePasscodeRoute() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const isPostVerifySetup = mode === "setup";

  const router = useRouter();
  const colors = useColors();
  const { onboardingStep } = useMyLoveProfile();
  const {
    hasPasscode,
    setPasscode,
    verifyPin,
    removePasscode,
    lockNow,
    dismissSetupPrompt,
  } = useFindLovePasscode();

  const [step, setStep] = useState<ManageStep>(() =>
    isPostVerifySetup || !hasPasscode ? "create" : "overview",
  );
  const [firstPin, setFirstPin] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [resetMode, setResetMode] = useState<"reset" | "disable" | null>(null);

  const handleVerifiedReset = async () => {
    const mode = resetMode;
    setResetMode(null);
    await removePasscode();
    if (mode === "disable") {
      if (router.canGoBack()) router.back();
      else router.replace("/love/(tabs)/me" as any);
      return;
    }
    setFirstPin("");
    setNotice("Old passcode cleared — set a new one below.");
    setStep("create");
  };

  const finishSetup = () => {
    if (isPostVerifySetup) {
      router.replace(loveOnboardingRoute(onboardingStep) as any);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/love/(tabs)/me" as any);
  };

  const handleSkipPostVerify = async () => {
    await dismissSetupPrompt();
    router.replace(loveOnboardingRoute(onboardingStep) as any);
  };

  const handleBackFromPad = () => {
    if (step === "confirm") {
      setFirstPin("");
      setStep("create");
      return;
    }
    if ((step === "verify-change" || step === "verify-disable" || (step === "create" && hasPasscode)) && !isPostVerifySetup) {
      setFirstPin("");
      setStep("overview");
      return;
    }
    if (isPostVerifySetup) {
      void handleSkipPostVerify();
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/love/(tabs)/me" as any);
  };

  if (step === "create") {
    return (
      <FindLovePasscodeScreen
        stepKey="create"
        icon="lock-closed"
        title={hasPasscode ? "New Passcode" : "Create Passcode"}
        backLabel={isPostVerifySetup ? undefined : "Back"}
        onBack={isPostVerifySetup ? undefined : handleBackFromPad}
        skipLabel={isPostVerifySetup ? "Skip" : undefined}
        onSkip={isPostVerifySetup ? () => void handleSkipPostVerify() : undefined}
        onComplete={(pin) => {
          setFirstPin(pin);
          setStep("confirm");
          return true;
        }}
      />
    );
  }

  if (step === "confirm") {
    return (
      <FindLovePasscodeScreen
        stepKey="confirm"
        icon="shield-checkmark"
        title="Confirm Passcode"
        backLabel="Back"
        onBack={handleBackFromPad}
        onComplete={async (pin) => {
          if (pin !== firstPin) {
            return "Passcodes don't match";
          }
          await setPasscode(pin);
          setFirstPin("");
          if (isPostVerifySetup) {
            finishSetup();
          } else {
            setNotice("6-digit passcode enabled");
            setStep("overview");
          }
          return true;
        }}
      />
    );
  }

  if (step === "verify-change") {
    return (
      <>
        <FindLovePasscodeScreen
          stepKey="verify-change"
          icon="key-outline"
          title="Current Passcode"
          backLabel="Back"
          onBack={handleBackFromPad}
          auxiliaryLabel="Forgot?"
          onAuxiliaryPress={() => setResetMode("reset")}
          onComplete={async (pin) => {
            const ok = await verifyPin(pin);
            if (!ok) return "Incorrect passcode";
            setFirstPin("");
            setStep("create");
            return true;
          }}
        />
        <FindLovePasscodeResetModal
          visible={resetMode !== null}
          mode={resetMode ?? "reset"}
          onVerified={() => void handleVerifiedReset()}
          onClose={() => setResetMode(null)}
        />
      </>
    );
  }

  if (step === "verify-disable") {
    return (
      <>
        <FindLovePasscodeScreen
          stepKey="verify-disable"
          icon="lock-open-outline"
          title="Current Passcode"
          backLabel="Back"
          onBack={handleBackFromPad}
          auxiliaryLabel="Forgot?"
          onAuxiliaryPress={() => setResetMode("disable")}
          onComplete={async (pin) => {
            const ok = await verifyPin(pin);
            if (!ok) return "Incorrect passcode";
            await removePasscode();
            if (router.canGoBack()) router.back();
            else router.replace("/love/(tabs)/me" as any);
            return true;
          }}
        />
        <FindLovePasscodeResetModal
          visible={resetMode !== null}
          mode={resetMode ?? "disable"}
          onVerified={() => void handleVerifiedReset()}
          onClose={() => setResetMode(null)}
        />
      </>
    );
  }

  // Overview screen when passcode is already enabled
  return (
    <LoveScreenShell
      title="Passcode Lock"
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace("/love/(tabs)/me" as any);
      }}
    >
      <View style={styles.content}>
        <View style={styles.statusHeader}>
          <Ionicons name="lock-closed" size={38} color={colors.primary} />
          <Text style={[styles.statusTitle, { color: colors.foreground }]}>
            Passcode Lock On
          </Text>
          {notice ? (
            <Text style={[styles.noticeText, { color: colors.primary }]}>
              {notice}
            </Text>
          ) : null}
        </View>

        <View
          style={[
            styles.group,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Pressable
            onPress={() => {
              setNotice(null);
              setStep("verify-change");
            }}
            accessibilityRole="button"
            style={styles.row}
          >
            <Ionicons name="key-outline" size={20} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>
              Change passcode
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
          </Pressable>

          <Pressable
            onPress={() => lockNow()}
            accessibilityRole="button"
            style={[
              styles.row,
              {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.border,
              },
            ]}
          >
            <Ionicons name="lock-closed-outline" size={20} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>
              Lock now
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
          </Pressable>
          <Pressable
            onPress={() => {
              setNotice(null);
              setResetMode("reset");
            }}
            accessibilityRole="button"
            style={[
              styles.row,
              {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.border,
              },
            ]}
          >
            <Ionicons name="mail-outline" size={20} color={colors.primary} />
            <Text style={[styles.rowLabel, { color: colors.foreground }]}>
              Forgot passcode? Reset via email
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
          </Pressable>
        </View>

        <Pressable
          onPress={() => {
            setNotice(null);
            setStep("verify-disable");
          }}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.group,
            styles.row,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
        >
          <Ionicons name="lock-open-outline" size={20} color={colors.destructive} />
          <Text style={[styles.rowLabel, { color: colors.destructive }]}>
            Turn off passcode
          </Text>
        </Pressable>
      </View>

      <FindLovePasscodeResetModal
        visible={resetMode !== null}
        mode={resetMode ?? "reset"}
        onVerified={() => void handleVerifiedReset()}
        onClose={() => setResetMode(null)}
      />
    </LoveScreenShell>
  );
}

const styles = StyleSheet.create({
  content: {
    width: "100%",
    gap: 14,
  },
  statusHeader: {
    alignItems: "center",
    paddingVertical: 14,
    gap: 8,
  },
  statusTitle: {
    fontSize: 19,
    fontFamily: "Inter_700Bold",
  },
  noticeText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  group: {
    borderWidth: 1,
    borderRadius: 18,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 14,
  },
  rowLabel: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
});
