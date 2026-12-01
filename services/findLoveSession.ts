import AsyncStorage from "@react-native-async-storage/async-storage";

/** FindLove shares Eventis authentication; signing out here only closes this section. */
const KEY = "@eventis_findlove_signed_out_v1:";

export async function isFindLoveSignedOut(userId: string): Promise<boolean> {
  const value = await AsyncStorage.getItem(KEY + userId);
  if (value !== null && value !== "true" && value !== "false") throw new Error("We couldn't restore your FindLove session. Please try again.");
  return value === "true";
}

/** Never removes Eventis credentials, unregisters push, or revokes its refresh token. */
export async function setFindLoveSignedOut(userId: string, signedOut: boolean): Promise<void> {
  await AsyncStorage.setItem(KEY + userId, String(signedOut));
}
