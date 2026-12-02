import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "@eventis_findlove_intro_seen_v1:";

/** Existing FindLove members have already been introduced to the section. */
export async function claimFindLoveIntro(userId: string, hasProfile: boolean): Promise<boolean> {
  const seen = await AsyncStorage.getItem(KEY + userId);
  await AsyncStorage.setItem(KEY + userId, "true");
  return !hasProfile && seen !== "true";
}
