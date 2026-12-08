# Eventis Push Notifications & Lock-Screen Calls Setup (Android + iPhone)

This mobile app is pre-wired so **both Android (FCM v1)** and **iPhone (APNs + CallKit)** share a single, consistent notification & incoming-call pipeline (`services/notificationEngine.ts`, `hooks/useDevicePush.ts`, `context/CallContext.tsx`, `app.config.js`).

Once the credentials below are uploaded in EAS and `Eventis-api` sends the payloads in Section 3, locked-screen notifications, inline replies, and incoming calls work across both platforms — even when the app is completely force-closed.

---

## 1. Android Setup (Firebase Cloud Messaging v1)

**Package name:** `com.nzizaprince5.mobile`

1. In [Firebase Console](https://console.firebase.google.com), open (or create) the Eventis Firebase project and register an **Android app** with package name `com.nzizaprince5.mobile`.
2. Download **`google-services.json`**.
   - **For local dev builds:** place `google-services.json` at the repo root (it is already in `.gitignore` and auto-detected by `app.config.js`).
   - **For EAS cloud builds (recommended):** upload it as an EAS file environment variable named `GOOGLE_SERVICES_JSON`:
     ```bash
     eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment preview --environment production
     ```
     `app.config.js` automatically reads `process.env.GOOGLE_SERVICES_JSON` during EAS builds.
3. In Firebase Console → **Project Settings → Service accounts → Generate new private key** (JSON file).
4. Upload that FCM v1 service account JSON to EAS so Expo Push Service can deliver to Android devices:
   ```bash
   eas credentials --platform android
   ```
   Choose **Push Notifications (FCM V1)** → upload the service account JSON.

---

## 2. iPhone / iOS Setup (Apple APNs + CallKit)

**Bundle ID:** `today.eventis.app`  
**Apple Team ID:** `27Z4CZK4V5`

1. In **Apple Developer Portal → Certificates, Identifiers & Profiles → Identifiers → `today.eventis.app`**:
   - Ensure **Push Notifications** capability is enabled.
   - *(Optional, recommended for breaking through Focus mode on incoming calls)* Enable **Time Sensitive Notifications**.
2. Upload your **APNs Auth Key (`.p8`)** to EAS (one key works for both `testflight` and `production`):
   ```bash
   eas credentials --platform ios
   ```
   Choose **Push Notifications: Manage your Apple Push Notifications Key** → let EAS generate or upload your `.p8` key.
3. `app.config.js` already automatically configures:
   - `aps-environment: "production"` on `testflight` and `production` builds (`"development"` on `development` builds)
   - `UIBackgroundModes: ["audio", "remote-notification"]`
   - Bundled native ringtone `eventis_ringtone.wav` in the iOS app bundle (and Android `res/raw`)
   - Native Apple **CallKit** (`modules/native-call-ring/ios/NativeCallRingModule.swift`) for full-screen incoming call ringing while Eventis is active or backgrounded.

> **Optional Phase 2 (WhatsApp-style full-screen CallKit wake when iPhone app is force-killed):**
> With standard APNs above, a force-closed iPhone receives a Time-Sensitive lock-screen alert playing `eventis_ringtone.wav` with **Answer / Decline** buttons. To trigger full-screen native CallKit before the user unlocks a force-killed iPhone, add an Apple **VoIP Services Certificate**, register `PKPushRegistry` in `NativeCallRingModule.swift`, and send VoIP pushes directly from `Eventis-api`.

---

## 3. `Eventis-api` Expo Push Payload Contract

The mobile app registers Expo Push Tokens via `POST /api/v1/me/push-tokens` (`{ token, platform: "ANDROID" | "IOS" }`).
Send these exact fields via Expo Push API (`https://exp.host/--/api/v2/push/send`) so **Android channels**, **iOS categories**, **sounds**, and **lock-screen actions** align 100%:

### A. Incoming 1-on-1 or Group Call
```json
{
  "to": "ExponentPushToken[...]",
  "title": "Caller Name",
  "body": "Incoming video call",
  "sound": "eventis_ringtone.wav",
  "priority": "high",
  "channelId": "incoming_calls",
  "categoryId": "incoming_call",
  "interruptionLevel": "time-sensitive",
  "ttl": 45,
  "data": {
    "type": "incoming_call",
    "callId": "<call-uuid>",
    "conversationId": "<conversation-uuid>",
    "callType": "VIDEO",
    "isGroup": false,
    "userId": "<recipient-user-id>"
  }
}
```
- **Lock-screen Answer** opens Eventis and immediately connects without double-ringing.
- **Lock-screen Decline** calls `PATCH /api/v1/chat/calls/:callId` with `{ "status": "REJECTED" }` in the background.

### B. Direct or Group Chat Message
```json
{
  "to": "ExponentPushToken[...]",
  "title": "Group Name · Sender Name",
  "body": "Clean message preview (never raw [[EVENTIS_LIST:...]] tags)",
  "sound": "default",
  "priority": "high",
  "channelId": "messages",
  "categoryId": "chat_message",
  "threadId": "chat_<conversation-uuid>",
  "data": {
    "type": "chat_message",
    "conversationId": "<conversation-uuid>",
    "messageId": "<message-uuid>",
    "userId": "<recipient-user-id>"
  }
}
```
- **Lock-screen Reply** sends `POST /api/v1/chat/conversations/:id/messages` + marks read in the background.
- **Lock-screen Mark as read** calls `POST /api/v1/chat/conversations/:id/read` in the background.

### C. Collaborative List & Payment Update
Use the same payload as **B**, with:
- `"channelId": "lists"`
- `"data.type": "chat_list"`

### D. Events, Tickets, Live Rooms, FindLove
- `"channelId": "eventis"`
- Include `"eventId"` (deep-links to `/event/[id]`), `"type": "live_host_request"` (deep-links to `/(tabs)/live`), or `"service": "FINDLOVE"` (deep-links to `/love/...`).
