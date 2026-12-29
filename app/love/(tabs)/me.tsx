import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useMemo, useRef, useState } from "react";
import {
  Animated,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { LoveVerifiedBadge } from "@/components/love/MembershipBadge";
import { PrivateFeaturePrompt } from "@/components/love/UpgradePrompt";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useFindLovePasscode } from "@/context/FindLovePasscodeContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { USE_FINDLOVE_API } from "@/services/findLoveService";
import { ageOn, countryName, formatDateOfBirth } from "@/utils/findLoveProfile";
import { openEventisWebPage } from "@/utils/openEventisWeb";

type IconName = keyof typeof Ionicons.glyphMap;
type MeTab = "profile" | "settings";

const OBSIDIAN = "#07070B";
const ROSE = "#FF1F6B";
const ROSE_SOFT = "#FF5C93";
const GOLD = "#F5B82E";
const HAIRLINE = "rgba(255, 255, 255, 0.08)";
const TEXT_PRIMARY = "#FFFFFF";
const TEXT_SECONDARY = "rgba(255, 255, 255, 0.74)";
const TEXT_MUTED = "rgba(255, 255, 255, 0.50)";
const DESTRUCTIVE = "#FF4D6D";

interface CompletenessInfo {
  percent: number;
  nextHint: string;
}

function getCompleteness(profile: ReturnType<typeof useMyLoveProfile>["myProfile"]): CompletenessInfo {
  const checks: { done: boolean; hint: string }[] = [
    { done: Boolean(profile?.photoUrls?.[0]), hint: "Add a profile photo" },
    { done: Boolean(profile?.photoUrls?.[1]), hint: "Add a cover photo" },
    { done: Boolean(profile?.bio?.trim()), hint: "Add a short bio" },
    { done: Boolean(profile?.relationshipGoal), hint: "Choose your intent" },
    { done: (profile?.interests?.length ?? 0) >= 3, hint: "Pick 3+ interests" },
  ];
  const doneCount = checks.filter((c) => c.done).length;
  const firstMissing = checks.find((c) => !c.done);
  return {
    percent: Math.round((doneCount / checks.length) * 100),
    nextHint: firstMissing?.hint ?? "Profile complete",
  };
}

/** FindLove "Me" tab: compact identity header + Profile / Settings tabs with zero long scroll. */
export default function LoveMeScreen() {
  const insets = useAppSafeAreaInsets();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { myProfile, accountType, verification, requiresPayment, signOut } = useMyLoveProfile();
  const { hasPasscode, lockNow } = useFindLovePasscode();

  const [activeTab, setActiveTab] = useState<MeTab>("profile");
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const [failedCover, setFailedCover] = useState<string | null>(null);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [lockedFeature, setLockedFeature] = useState<{ title: string; description: string } | null>(null);

  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<any>(null);

  const doLogout = async () => {
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await signOut();
      setConfirmingLogout(false);
      router.replace("/love/onboarding");
    } catch {
      setConfirmingLogout(false);
      setLogoutError("Couldn't log out. Try again.");
    } finally {
      setLoggingOut(false);
    }
  };

  const avatar = myProfile?.photoUrls[0];
  const cover = myProfile?.photoUrls[1];
  const photos = (myProfile?.photoUrls ?? []).filter(Boolean);
  const showAvatar = Boolean(avatar && failedAvatar !== avatar);
  const showCover = Boolean(cover && failedCover !== cover);
  const age = myProfile?.dateOfBirth ? ageOn(myProfile.dateOfBirth) : null;
  const isVerified = verification.status === "verified";
  const isPrivate = accountType === "private";
  const expiresAt = myProfile?.membership.expiresAt;

  const planMeta = requiresPayment
    ? "Payment required"
    : expiresAt
      ? `Active until ${formatDateOfBirth(expiresAt.slice(0, 10))}`
      : isPrivate
        ? "Active Private VIP"
        : "Active Public plan";

  const locationLine = [myProfile?.neighborhood, countryName(myProfile?.country)]
    .filter(Boolean)
    .join(", ");
  const tierText = isPrivate ? "Private VIP" : "Public";
  const subtitleLine = [locationLine, tierText].filter(Boolean).join(" · ");

  const completeness = useMemo(() => getCompleteness(myProfile), [myProfile]);

  const interests = myProfile?.interests ?? [];
  const visibleInterests = interests.slice(0, 6);
  const extraInterests = Math.max(0, interests.length - visibleInterests.length);
  const hasAboutContent = Boolean(
    myProfile?.bio?.trim() ||
      myProfile?.lookingFor?.trim() ||
      myProfile?.relationshipGoal ||
      interests.length > 0,
  );

  const openMembership = () =>
    router.push(
      isPrivate
        ? ({ pathname: "/love/membership" } as any)
        : ({ pathname: "/love/membership", params: { from: "upgrade", accountType: "private" } } as any),
    );

  const settingsRows: {
    icon: IconName;
    label: string;
    value?: string;
    valueAccent?: boolean;
    onPress: () => void;
  }[] = [
    {
      icon: isPrivate ? "diamond" : "diamond-outline",
      label: isPrivate ? "Private VIP plan" : "Upgrade to Private VIP",
      value: requiresPayment ? "Required" : isPrivate ? "Active" : "Public",
      valueAccent: isPrivate || requiresPayment,
      onPress: openMembership,
    },
    {
      icon: hasPasscode ? "lock-closed" : "lock-closed-outline",
      label: "Passcode lock",
      value: isPrivate ? (hasPasscode ? "On" : "Off") : "Private VIP",
      valueAccent: isPrivate ? hasPasscode : true,
      onPress: () => {
        if (!isPrivate) {
          setLockedFeature({
            title: "Passcode lock is Private VIP",
            description:
              "Upgrade to Private VIP to lock FindLove with a private passcode, stay hidden from Public accounts, and unlock calls & advanced filters.",
          });
          return;
        }
        router.push("/love/passcode" as any);
      },
    },
    {
      icon: "shield-checkmark-outline",
      label: "Verification",
      value: isVerified ? "Verified" : "Pending",
      valueAccent: isVerified,
      onPress: () => router.push({ pathname: "/love/verify", params: { from: "profile" } } as any),
    },
    ...(USE_FINDLOVE_API
      ? [
          {
            icon: "receipt-outline" as const,
            label: "Payments",
            onPress: () => router.push("/love/payments" as any),
          },
        ]
      : []),
    {
      icon: "document-text-outline",
      label: "Privacy & terms",
      onPress: () => void openEventisWebPage("findloveTerms"),
    },
  ];

  const coverHeight = insets.top + 112;
  const stickyOpacity = scrollY.interpolate({
    inputRange: [110, 175],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const stickyTranslateY = scrollY.interpolate({
    inputRange: [110, 175],
    outputRange: [8, 0],
    extrapolate: "clamp",
  });

  const contentMaxWidth = Math.min(width, 720);
  const photoGap = 8;
  const photoTileSize = Math.floor((contentMaxWidth - 36 - photoGap * 3) / 4);

  const selectTab = (next: MeTab) => {
    if (activeTab === next) return;
    if (Platform.OS !== "web") void Haptics.selectionAsync();
    setActiveTab(next);
  };

  return (
    <View style={styles.root}>
      {/* Soft Top Feather Veil + Floating Liquid-Glass Profile Pill on Scroll */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.stickyVeil,
          { height: insets.top + 76, opacity: stickyOpacity },
        ]}
      >
        <LinearGradient
          colors={["rgba(7, 7, 11, 0.78)", "rgba(7, 7, 11, 0.36)", "rgba(7, 7, 11, 0)"]}
          locations={[0, 0.56, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.stickyPillOverlay,
          {
            top: insets.top + 8,
            opacity: stickyOpacity,
            transform: [{ translateY: stickyTranslateY }],
          },
        ]}
      >
        <Pressable
          onPress={() => {
            const scroller = scrollRef.current?.getNode?.() ?? scrollRef.current;
            scroller?.scrollTo?.({ y: 0, animated: true });
          }}
          accessibilityRole="button"
          accessibilityLabel="Scroll to top of your profile"
          style={({ pressed }) => [
            styles.stickyMePill,
            pressed && { opacity: 0.82 },
          ]}
        >
          {Platform.OS !== "web" ? (
            <BlurView tint="dark" intensity={64} style={StyleSheet.absoluteFill} pointerEvents="none" />
          ) : null}
          {showAvatar ? (
            <Image source={{ uri: avatar }} style={styles.stickyMeAvatar} />
          ) : (
            <View style={[styles.stickyMeAvatar, styles.avatarFallback]}>
              <Text style={styles.stickyMeInitials}>
                {(myProfile?.username ?? "?").slice(0, 2).toUpperCase()}
              </Text>
            </View>
          )}
          <Text style={styles.stickyMeName} numberOfLines={1}>
            {myProfile?.username ?? "Member"}
          </Text>
          {isVerified ? <LoveVerifiedBadge type={accountType} size="sm" /> : null}
        </Pressable>
      </Animated.View>

      <Animated.ScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: Platform.OS !== "web" },
        )}
        contentContainerStyle={{ paddingBottom: mainTabBarHeight(insets.bottom) + 24 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Slim Cover Banner fading smoothly into Midnight Obsidian */}
        <View style={[styles.heroBanner, { height: coverHeight }]}>
          {showCover ? (
            <Image
              source={{ uri: cover }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              onError={() => setFailedCover(cover ?? null)}
              accessibilityLabel="Your cover photo"
            />
          ) : (
            <LinearGradient
              colors={["rgba(184, 20, 78, 0.42)", "rgba(92, 12, 42, 0.22)", OBSIDIAN]}
              locations={[0, 0.52, 1]}
              style={StyleSheet.absoluteFill}
            />
          )}
          <LinearGradient
            colors={["rgba(7,7,11,0.54)", "rgba(7,7,11,0.0)"]}
            style={styles.topScrim}
          />
          <LinearGradient
            colors={["rgba(7,7,11,0.0)", "rgba(7,7,11,0.72)", OBSIDIAN]}
            locations={[0, 0.58, 1]}
            style={styles.bottomScrim}
          />
        </View>

        {/* Centered Compact Identity */}
        <View style={styles.container}>
          <View style={styles.identityBlock}>
            <Pressable
              onPress={() => router.push("/love/edit" as any)}
              accessibilityRole="button"
              accessibilityLabel="Edit profile photo"
              style={({ pressed }) => [
                styles.avatarWrap,
                isPrivate && styles.avatarWrapPrivate,
                { opacity: pressed ? 0.88 : 1 },
              ]}
            >
              {showAvatar ? (
                <Image
                  source={{ uri: avatar }}
                  style={styles.avatar}
                  onError={() => setFailedAvatar(avatar ?? null)}
                  accessibilityLabel="Your profile photo"
                />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.initials}>
                    {(myProfile?.username ?? "?").slice(0, 2).toUpperCase()}
                  </Text>
                </View>
              )}
            </Pressable>

            <View style={styles.nameRow}>
              <Text style={styles.username} numberOfLines={1}>
                {myProfile?.username ?? "Member"}
                {age !== null ? `, ${age}` : ""}
              </Text>
              {isVerified ? <LoveVerifiedBadge type={accountType} size="md" /> : null}
            </View>

            <Text style={styles.metaText} numberOfLines={1}>
              {subtitleLine}
            </Text>

            {/* Equal-Size Quick Action Row */}
            <View style={styles.actionRow}>
              <Pressable
                onPress={() => router.push("/love/edit" as any)}
                accessibilityRole="button"
                accessibilityLabel="Edit profile"
                style={({ pressed }) => [
                  styles.actionBtn,
                  styles.actionBtnSecondary,
                  { opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Ionicons name="create-outline" size={15} color="#FFFFFF" />
                <Text style={styles.actionBtnText} numberOfLines={1}>Edit profile</Text>
              </Pressable>

              <Pressable
                onPress={openMembership}
                accessibilityRole="button"
                accessibilityLabel={isPrivate ? "Manage Private VIP" : "Upgrade to Private VIP"}
                style={({ pressed }) => [
                  styles.actionBtn,
                  isPrivate ? styles.actionBtnPrivate : styles.actionBtnPrimary,
                  { opacity: pressed ? 0.84 : 1 },
                ]}
              >
                <Ionicons
                  name="diamond"
                  size={14}
                  color={isPrivate ? GOLD : "#FFFFFF"}
                />
                <Text
                  style={[
                    styles.actionBtnText,
                    isPrivate && { color: "#FDE68A" },
                  ]}
                  numberOfLines={1}
                >
                  {isPrivate ? "Private VIP" : "Upgrade VIP"}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Clean Underline Switcher: Profile · Settings */}
          <View style={styles.tabBarWrap}>
            <View accessibilityRole="tablist" style={styles.tabBar}>
              {(
                [
                  { id: "profile", label: "Profile" },
                  { id: "settings", label: "Settings" },
                ] as const
              ).map((item) => {
                const selected = activeTab === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => selectTab(item.id)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    style={styles.tabItem}
                  >
                    <Text
                      style={[
                        styles.tabLabel,
                        {
                          color: selected ? TEXT_PRIMARY : TEXT_MUTED,
                          fontFamily: selected ? "Inter_700Bold" : "Inter_500Medium",
                        },
                      ]}
                    >
                      {item.label}
                    </Text>
                    <View
                      style={[
                        styles.tabIndicator,
                        selected && { backgroundColor: ROSE },
                      ]}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>

          {activeTab === "profile" ? (
            <View style={styles.tabBody}>
              {/* Completeness strip (only when incomplete) */}
              {completeness.percent < 100 ? (
                <Pressable
                  onPress={() => router.push("/love/edit" as any)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.completenessBlock,
                    { opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  <View style={styles.completenessHead}>
                    <Text style={styles.completenessTitle}>
                      Profile {completeness.percent}%
                    </Text>
                    <Text style={styles.completenessHint} numberOfLines={1}>
                      {completeness.nextHint} →
                    </Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${completeness.percent}%` }]} />
                  </View>
                </Pressable>
              ) : null}

              {/* About & Interests */}
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.eyebrow}>ABOUT</Text>
                  <Pressable onPress={() => router.push("/love/edit" as any)} hitSlop={8}>
                    <Text style={styles.sectionAction}>Edit</Text>
                  </Pressable>
                </View>

                {hasAboutContent ? (
                  <>
                    {myProfile?.bio?.trim() ? (
                      <Text style={styles.bioText} numberOfLines={3}>
                        {myProfile.bio.trim()}
                      </Text>
                    ) : null}

                    {myProfile?.lookingFor?.trim() ? (
                      <Text style={styles.lookingForText} numberOfLines={2}>
                        Looking for: {myProfile.lookingFor.trim()}
                      </Text>
                    ) : null}

                    {(myProfile?.relationshipGoal || visibleInterests.length > 0) ? (
                      <View style={styles.chipsRow}>
                        {myProfile?.relationshipGoal ? (
                          <View style={styles.goalChip}>
                            <Text style={styles.goalChipText}>
                              {myProfile.relationshipGoal}
                            </Text>
                          </View>
                        ) : null}
                        {visibleInterests.map((item) => (
                          <View key={item} style={styles.interestChip}>
                            <Text style={styles.interestChipText}>{item}</Text>
                          </View>
                        ))}
                        {extraInterests > 0 ? (
                          <View style={styles.interestChip}>
                            <Text style={styles.interestChipText}>+{extraInterests}</Text>
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </>
                ) : (
                  <Pressable
                    onPress={() => router.push("/love/edit" as any)}
                    style={({ pressed }) => [{ opacity: pressed ? 0.72 : 1 }]}
                  >
                    <Text style={styles.emptyPrompt}>
                      Add a short bio and interests so people get to know you.
                    </Text>
                  </Pressable>
                )}
              </View>

              {/* Compact 4-per-row Photos Strip */}
              <View style={[styles.sectionBlock, styles.sectionDivider]}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.eyebrow}>PHOTOS ({photos.length}/4)</Text>
                  <Pressable onPress={() => router.push("/love/edit" as any)} hitSlop={8}>
                    <Text style={styles.sectionAction}>Manage</Text>
                  </Pressable>
                </View>

                <View style={[styles.photoRow, { gap: photoGap }]}>
                  {photos.slice(0, 4).map((uri, idx) => (
                    <Pressable
                      key={`${uri}-${idx}`}
                      onPress={() => router.push("/love/edit" as any)}
                      style={({ pressed }) => [
                        styles.photoTile,
                        {
                          width: photoTileSize,
                          height: photoTileSize,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Image source={{ uri }} style={styles.photoImg} resizeMode="cover" />
                    </Pressable>
                  ))}
                  {photos.length < 4 ? (
                    <Pressable
                      onPress={() => router.push("/love/edit" as any)}
                      accessibilityRole="button"
                      accessibilityLabel="Add photo"
                      style={({ pressed }) => [
                        styles.photoAddTile,
                        {
                          width: photoTileSize,
                          height: photoTileSize,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Ionicons name="add" size={22} color={TEXT_MUTED} />
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {/* Compact Membership Status Row */}
              <Pressable
                onPress={openMembership}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.planRow,
                  styles.sectionDivider,
                  { opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <Ionicons
                  name={isPrivate ? "diamond" : "diamond-outline"}
                  size={19}
                  color={isPrivate ? GOLD : ROSE}
                />
                <View style={styles.planCopy}>
                  <Text style={styles.planTitle}>
                    {isPrivate ? "Private VIP Member" : "Public Plan"}
                  </Text>
                  <Text style={styles.planMeta} numberOfLines={1}>
                    {planMeta}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={TEXT_MUTED} />
              </Pressable>
            </View>
          ) : (
            <View style={styles.settingsList}>
              {settingsRows.map((row, index) => (
                <Pressable
                  key={row.label}
                  onPress={row.onPress}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.row,
                    index > 0 && styles.rowDivider,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name={row.icon} size={19} color={ROSE} />
                  <Text style={styles.rowLabel}>{row.label}</Text>
                  {row.value ? (
                    <Text
                      style={[
                        styles.rowValue,
                        row.valueAccent && { color: ROSE_SOFT },
                      ]}
                    >
                      {row.value}
                    </Text>
                  ) : null}
                  <Ionicons name="chevron-forward" size={16} color={TEXT_MUTED} />
                </Pressable>
              ))}

              {hasPasscode ? (
                <Pressable
                  onPress={() => lockNow()}
                  accessibilityRole="button"
                  accessibilityLabel="Lock FindLove"
                  style={({ pressed }) => [
                    styles.row,
                    styles.rowDivider,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name="lock-closed" size={19} color={ROSE} />
                  <Text style={[styles.rowLabel, { color: ROSE_SOFT }]}>
                    Lock FindLove
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => setConfirmingLogout(true)}
                accessibilityRole="button"
                accessibilityLabel="Log out"
                style={({ pressed }) => [
                  styles.row,
                  styles.rowDivider,
                  { opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <Ionicons name="log-out-outline" size={19} color={DESTRUCTIVE} />
                <Text style={[styles.rowLabel, { color: DESTRUCTIVE }]}>Log out</Text>
              </Pressable>

              {logoutError ? <Text style={styles.error}>{logoutError}</Text> : null}
            </View>
          )}
        </View>
      </Animated.ScrollView>

      <ChatConfirmDialog
        visible={confirmingLogout}
        title="Log out of FindLove?"
        description="You'll stay signed in to Eventis."
        confirmLabel="Log out"
        destructive
        busy={loggingOut}
        onConfirm={() => void doLogout()}
        onClose={() => setConfirmingLogout(false)}
      />
      <PrivateFeaturePrompt
        feature={lockedFeature}
        onClose={() => setLockedFeature(null)}
        onUpgrade={() => {
          setLockedFeature(null);
          router.push({ pathname: "/love/membership", params: { from: "upgrade", accountType: "private" } } as any);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: OBSIDIAN,
  },
  stickyVeil: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 18,
  },
  stickyPillOverlay: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 20,
    alignItems: "center",
  },
  stickyMePill: {
    maxWidth: "80%",
    height: 40,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    backgroundColor: Platform.OS === "ios" ? "rgba(18, 19, 28, 0.46)" : "rgba(18, 19, 28, 0.76)",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 5,
    paddingRight: 13,
    overflow: "hidden",
  },
  stickyMeAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  stickyMeInitials: {
    color: ROSE_SOFT,
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  stickyMeName: {
    flexShrink: 1,
    color: TEXT_PRIMARY,
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  heroBanner: {
    width: "100%",
    position: "relative",
    overflow: "hidden",
  },
  topScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 70,
  },
  bottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 84,
  },
  container: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: 18,
    marginTop: -44,
  },
  identityBlock: {
    alignItems: "center",
  },
  avatarWrap: {
    width: 88,
    height: 88,
    borderRadius: 44,
    padding: 3,
    backgroundColor: OBSIDIAN,
    borderWidth: 1.5,
    borderColor: "rgba(255, 31, 107, 0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarWrapPrivate: {
    borderColor: "rgba(245, 184, 46, 0.78)",
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  avatarFallback: {
    backgroundColor: "rgba(255, 31, 107, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  initials: {
    color: ROSE_SOFT,
    fontSize: 24,
    fontFamily: "Inter_700Bold",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 10,
    maxWidth: "100%",
  },
  username: {
    color: TEXT_PRIMARY,
    fontSize: 21,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
  },
  metaText: {
    color: TEXT_MUTED,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    marginTop: 3,
    textAlign: "center",
  },
  actionRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
  },
  actionBtn: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  actionBtnSecondary: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  actionBtnPrimary: {
    backgroundColor: ROSE,
    borderColor: "rgba(255, 145, 185, 0.36)",
  },
  actionBtnPrivate: {
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderColor: "rgba(245, 184, 46, 0.36)",
  },
  actionBtnText: {
    color: TEXT_PRIMARY,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  tabBarWrap: {
    marginTop: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HAIRLINE,
  },
  tabBar: {
    flexDirection: "row",
    alignItems: "center",
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingTop: 6,
  },
  tabLabel: {
    fontSize: 14,
    letterSpacing: -0.1,
    paddingBottom: 9,
  },
  tabIndicator: {
    width: 38,
    height: 2.5,
    borderRadius: 1.5,
    backgroundColor: "transparent",
  },
  tabBody: {
    paddingTop: 14,
    gap: 14,
  },
  completenessBlock: {
    gap: 7,
  },
  completenessHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  completenessTitle: {
    color: TEXT_PRIMARY,
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  completenessHint: {
    flex: 1,
    textAlign: "right",
    color: ROSE_SOFT,
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  progressTrack: {
    height: 3.5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
    backgroundColor: ROSE,
  },
  sectionBlock: {
    gap: 9,
  },
  sectionDivider: {
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HAIRLINE,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  eyebrow: {
    color: TEXT_MUTED,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.0,
  },
  sectionAction: {
    color: ROSE_SOFT,
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  bioText: {
    color: TEXT_SECONDARY,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
  },
  lookingForText: {
    color: TEXT_MUTED,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },
  emptyPrompt: {
    color: TEXT_MUTED,
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    marginTop: 2,
  },
  goalChip: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 31, 107, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 31, 107, 0.30)",
  },
  goalChipText: {
    color: ROSE_SOFT,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  interestChip: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  interestChipText: {
    color: TEXT_SECONDARY,
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  photoRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  photoTile: {
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#14151E",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  photoImg: {
    width: "100%",
    height: "100%",
  },
  photoAddTile: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: "dashed",
    borderColor: "rgba(255, 255, 255, 0.22)",
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    alignItems: "center",
    justifyContent: "center",
  },
  planRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  planCopy: {
    flex: 1,
    minWidth: 0,
  },
  planTitle: {
    color: TEXT_PRIMARY,
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  planMeta: {
    color: TEXT_MUTED,
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  settingsList: {
    paddingTop: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 50,
    paddingVertical: 4,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HAIRLINE,
  },
  rowLabel: {
    flex: 1,
    color: TEXT_PRIMARY,
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  rowValue: {
    color: TEXT_MUTED,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  error: {
    color: DESTRUCTIVE,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    marginTop: 8,
  },
});
