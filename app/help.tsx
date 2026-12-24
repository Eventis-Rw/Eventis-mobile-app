import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ProfileSubHeader } from "@/components/profile/ProfileSubHeader";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsPrimitives";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { SUPPORT_EMAIL } from "@/services/supportService";

interface Faq {
  q: string;
  a: string;
}

const FAQS: Faq[] = [
  {
    q: "How do I get tickets for an event?",
    a: "Open any event and tap Buy (for paid events via MTN MoMo or Airtel Money) or Register (for free events). Your QR pass is ready right away.",
  },
  {
    q: "Where do I find my tickets?",
    a: "Open the Tickets tab at the bottom of the app or check Passes on your Profile. Show the QR code at the entrance.",
  },
  {
    q: "How do I host events on Eventis?",
    a: "Tap Become organiser on your Profile, choose Individual or Organisation, pick a plan, and submit your payment. Once approved, you can publish events and go live.",
  },
  {
    q: "How does Door Scanner work?",
    a: "Organisers generate a gate invite code or QR for their door staff. Staff enter the code in Door scanner to check in guests without needing the organiser's password.",
  },
  {
    q: "How do refunds work?",
    a: "Refunds are handled according to the event's policy. If you need help with an order, report a problem or email our support team with your order reference.",
  },
];

export default function HelpScreen() {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const [copied, setCopied] = useState(false);

  const emailSupport = async () => {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Eventis help")}`;
    try {
      if (await Linking.canOpenURL(url)) {
        await Linking.openURL(url);
        return;
      }
    } catch {}
    await Clipboard.setStringAsync(SUPPORT_EMAIL);
    setCopied(true);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ProfileSubHeader title="Help" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            COMMON QUESTIONS
          </Text>
          <View style={styles.list}>
            {FAQS.map((faq, i) => (
              <FaqItem key={faq.q} faq={faq} first={i === 0} />
            ))}
          </View>
        </View>

        <SettingsGroup
          title="Contact"
          footer={copied ? `Copied ${SUPPORT_EMAIL}` : undefined}
        >
          <SettingsRow
            icon="flag-outline"
            label="Report a problem"
            onPress={() => router.push("/report-problem" as any)}
          />
          <SettingsRow
            icon="mail-outline"
            label="Email support"
            sublabel={SUPPORT_EMAIL}
            external
            onPress={() => void emailSupport()}
          />
        </SettingsGroup>
      </ScrollView>
    </View>
  );
}

function FaqItem({ faq, first }: { faq: Faq; first: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={[!first && styles.divider]}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={styles.question}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.questionText}>{faq.q}</Text>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={17}
          color="rgba(255, 255, 255, 0.45)"
        />
      </Pressable>
      {open ? <Text style={styles.answer}>{faq.a}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 14, gap: 24 },
  section: { gap: 8 },
  sectionTitle: {
    color: "rgba(255, 255, 255, 0.45)",
    fontSize: 12,
    letterSpacing: 0.7,
    fontFamily: "Inter_600SemiBold",
    paddingHorizontal: 2,
  },
  list: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.08)",
  },
  question: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingVertical: 13,
  },
  questionText: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14.5,
    lineHeight: 20,
    fontFamily: "Inter_500Medium",
  },
  answer: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    paddingBottom: 14,
  },
});
