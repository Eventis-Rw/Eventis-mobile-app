import React, { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import {
  WebView,
  type WebViewMessageEvent,
  type WebViewProps,
} from "react-native-webview";

import type { Venue3DHostMessage } from "@/utils/venue3dProtocol";

type WebViewHandle = {
  injectJavaScript: (script: string) => void;
};

const NativeWebView = WebView as unknown as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebViewHandle> }
>;

export interface Venue3DFrameProps {
  html: string;
  outgoingMessage: Venue3DHostMessage | null;
  onRawMessage: (raw: string) => void;
}

/**
 * Native (iOS / Android) WebGL Three.js host using react-native-webview.
 * Syncs layout & camera updates live via injectJavaScript without reloading the WebView.
 */
export function Venue3DFrame({
  html,
  outgoingMessage,
  onRawMessage,
}: Venue3DFrameProps) {
  const webViewRef = useRef<WebViewHandle | null>(null);
  const initialHtmlRef = useRef(html);

  useEffect(() => {
    if (!outgoingMessage || !webViewRef.current) return;
    const serialized = JSON.stringify(outgoingMessage)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'");
    webViewRef.current.injectJavaScript(
      `window.__EVENTIS_3D_RECEIVE && window.__EVENTIS_3D_RECEIVE('${serialized}'); true;`,
    );
  }, [outgoingMessage]);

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
