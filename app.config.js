const fs = require("fs");

// OAuth client IDs are public identifiers. Provider secrets belong on the API.
module.exports = ({ config }) => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const iosUrlScheme = iosClientId?.endsWith(".apps.googleusercontent.com")
    ? `com.googleusercontent.apps.${iosClientId.slice(0, -".apps.googleusercontent.com".length)}`
    : undefined;

  // Match Apple APNs environment to the active EAS build profile (TestFlight/App Store -> production).
  const buildProfile = (process.env.EAS_BUILD_PROFILE || "").toLowerCase();
  const iosPushMode =
    buildProfile === "production" ||
    buildProfile === "testflight" ||
    process.env.APP_ENV === "production"
      ? "production"
      : "development";

  const androidGoogleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ??
    (fs.existsSync("./google-services.json")
      ? "./google-services.json"
      : config.android?.googleServicesFile);

  const iosGoogleServicesFile =
    process.env.GOOGLE_SERVICE_INFO_PLIST ??
    (fs.existsSync("./GoogleService-Info.plist")
      ? "./GoogleService-Info.plist"
      : config.ios?.googleServicesFile);

  // Deduplicate managed plugins so app.config.js is the single source of truth across Android & iOS.
  const basePlugins = (config.plugins ?? []).filter((entry) => {
    const name = Array.isArray(entry) ? entry[0] : entry;
    return (
      name !== "expo-notifications" &&
      name !== "expo-apple-authentication" &&
      name !== "@react-native-google-signin/google-signin"
    );
  });

  return {
    ...config,
    android: {
      ...config.android,
      ...(androidGoogleServicesFile
        ? { googleServicesFile: androidGoogleServicesFile }
        : {}),
    },
    ios: {
      ...config.ios,
      usesAppleSignIn: true,
      ...(iosGoogleServicesFile
        ? { googleServicesFile: iosGoogleServicesFile }
        : {}),
    },
    plugins: [
      ...basePlugins,
      "expo-apple-authentication",
      [
        "expo-notifications",
        {
          color: "#F5B82E",
          defaultChannel: "messages",
          mode: iosPushMode,
          enableRemoteNotifications: true,
          enableBackgroundRemoteNotifications: true,
          sounds: ["./assets/sounds/eventis_ringtone.wav"],
        },
      ],
      ...(iosUrlScheme
        ? [["@react-native-google-signin/google-signin", { iosUrlScheme }]]
        : []),
    ],
  };
};
