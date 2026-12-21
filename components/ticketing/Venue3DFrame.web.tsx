import React, { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";

import type { Venue3DHostMessage } from "@/utils/venue3dProtocol";

export interface Venue3DFrameProps {
  html: string;
  outgoingMessage: Venue3DHostMessage | null;
  onRawMessage: (raw: string) => void;
}

/**
 * Web Three.js / WebGL host using a lightweight sandboxed iframe with postMessage sync.
 */
export function Venue3DFrame({
  html,
  outgoingMessage,
  onRawMessage,
}: Venue3DFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialHtmlRef = useRef(html);
  const onRawRef = useRef(onRawMessage);
  onRawRef.current = onRawMessage;

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (typeof event.data === "string") {
        onRawRef.current(event.data);
      }
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, []);

  useEffect(() => {
    if (!outgoingMessage || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage(JSON.stringify(outgoingMessage), "*");
  }, [outgoingMessage]);

  return (
    <View style={styles.container}>
      <iframe
        ref={iframeRef}
        title="Eventis 3D Venue Visualizer"
        srcDoc={initialHtmlRef.current}
        style={{
          width: "100%",
          height: "100%",
          border: "none",
          backgroundColor: "#08080B",
          display: "block",
        }}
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
});
