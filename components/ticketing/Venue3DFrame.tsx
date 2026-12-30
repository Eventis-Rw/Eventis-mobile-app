import React, { useImperativeHandle, useRef } from "react";
import { StyleSheet, View } from "react-native";
import {
  WebView,
  type WebViewMessageEvent,
  type WebViewProps,
} from "react-native-webview";

import type { Venue3DHostMessage } from "@/utils/venue3dProtocol";

type WebViewHandle = {
  injectJavaScript: (script: string) => void;
  reload: () => void;
};

const NativeWebView = WebView as unknown as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebViewHandle> }
>;

export interface Venue3DFrameHandle {
  send: (message: Venue3DHostMessage) => void;
}

export interface Venue3DFrameProps {
  ref?: React.Ref<Venue3DFrameHandle>;
  html: string;
  onRawMessage: (raw: string) => void;
}

/**
 * Native (iOS / Android) WebGL Three.js host using react-native-webview.
 * Syncs layout & camera updates live via injectJavaScript without reloading the WebView.
 */
export function Venue3DFrame({
  ref,
  html,
  onRawMessage,
}: Venue3DFrameProps) {
  const webViewRef = useRef<WebViewHandle | null>(null);
  const initialHtmlRef = useRef(html);

  useImperativeHandle(ref, () => ({
    send: (message) => {
      // Double-encoded so any layout text is a safe JavaScript string literal
      const literal = JSON.stringify(JSON.stringify(message));
      webViewRef.current?.injectJavaScript(
        `window.__EVENTIS_3D_RECEIVE && window.__EVENTIS_3D_RECEIVE(${literal}); true;`,
      );
    },
  }), []);

  const handleMessage = (event: WebViewMessageEvent) => {
    if (event.nativeEvent?.data) {
      onRawMessage(event.nativeEvent.data);
    }
  };

  return (
    <View style={styles.container}>
      <NativeWebView
        ref={webViewRef}
        originWhitelist={["*"]}
        source={{ html: initialHtmlRef.current }}
        onMessage={handleMessage}
        onContentProcessDidTerminate={() => webViewRef.current?.reload()}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        allowsInlineMediaPlayback
        style={styles.webview}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: "100%",
    height: "100%",
    backgroundColor: "#08080B",
  },
  webview: {
    flex: 1,
    backgroundColor: "#08080B",
  },
});
