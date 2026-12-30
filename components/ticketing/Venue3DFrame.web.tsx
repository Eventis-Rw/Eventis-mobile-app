import React, { useEffect, useImperativeHandle, useRef } from "react";
import { StyleSheet, View } from "react-native";

import type { Venue3DHostMessage } from "@/utils/venue3dProtocol";

export interface Venue3DFrameHandle {
  send: (message: Venue3DHostMessage) => void;
}

export interface Venue3DFrameProps {
  ref?: React.Ref<Venue3DFrameHandle>;
  html: string;
  onRawMessage: (raw: string) => void;
}

/**
 * Web Three.js / WebGL host using a lightweight sandboxed iframe with postMessage sync.
 */
export function Venue3DFrame({
  ref,
  html,
  onRawMessage,
}: Venue3DFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialHtmlRef = useRef(html);
  const onRawRef = useRef(onRawMessage);
  onRawRef.current = onRawMessage;

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      // Two scenes can be mounted at once (event page + checkout); only listen to our own
      if (event.source === iframeRef.current?.contentWindow && typeof event.data === "string") {
        onRawRef.current(event.data);
      }
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, []);

  useImperativeHandle(ref, () => ({
    send: (message) => {
      iframeRef.current?.contentWindow?.postMessage(JSON.stringify(message), "*");
    },
  }), []);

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
