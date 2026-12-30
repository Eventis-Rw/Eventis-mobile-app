/**
 * Development only. Lets the web build use the shared test API without running the backend.
 *
 * The app calls localhost:3000 by default, and the test API sends no CORS headers, so browsers
 * block direct calls to it. This listens on this computer only, forwards requests (and
 * Socket.IO) to the test API, and adds the headers for pages served from localhost.
 *
 *   pnpm dev:api                                   target from the eas.json preview profile
 *   API_PROXY_TARGET=http://host:3000 pnpm dev:api another backend
 *
 * Data is real shared test data: accounts and events created through it are visible to the team.
 */
const http = require("node:http");
const https = require("node:https");

const target = new URL(
  process.env.API_PROXY_TARGET || require("../eas.json").build.preview.env.EXPO_PUBLIC_API_URL,
);
const port = Number(process.env.API_PROXY_PORT || 3000);
const client = target.protocol === "https:" ? https : http;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function upstreamOptions(req) {
  const headers = { ...req.headers, host: target.host };
  delete headers.origin;
  delete headers.referer;
  return {
    hostname: target.hostname,
    port: target.port || (target.protocol === "https:" ? 443 : 80),
    path: req.url,
    method: req.method,
    headers,
  };
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    "access-control-expose-headers": "*",
    vary: "Origin",
  };
}

const blocked = (req) => Boolean(req.headers.origin) && !LOCAL_ORIGIN.test(req.headers.origin);

const server = http.createServer((req, res) => {
  if (blocked(req)) {
    res.writeHead(403).end();
    return;
  }
  const cors = corsHeaders(req);
  if (req.method === "OPTIONS" && req.headers["access-control-request-method"]) {
    res
      .writeHead(204, {
        ...cors,
        "access-control-allow-methods": "GET,HEAD,POST,PUT,PATCH,DELETE",
        "access-control-allow-headers": req.headers["access-control-request-headers"] || "*",
        "access-control-max-age": "600",
      })
      .end();
    return;
  }
  const upstream = client.request(upstreamOptions(req), (reply) => {
    res.writeHead(reply.statusCode, { ...reply.headers, ...cors });
    reply.pipe(res);
  });
  upstream.on("error", (error) => {
    console.error(`[dev-api] ${req.method} ${req.url.split("?")[0]}: ${error.message}`);
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { "content-type": "application/json", ...cors });
    res.end(JSON.stringify({ message: "The test API could not be reached." }));
  });
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
});

// Socket.IO (chat, calls, live seat availability)
server.on("upgrade", (req, socket, head) => {
  socket.on("error", () => socket.destroy());
  if (blocked(req)) return socket.destroy();
  const upstream = client.request(upstreamOptions(req));
  const relayHead = (reply) => {
    const lines = [`HTTP/1.1 ${reply.statusCode} ${reply.statusMessage}`];
    for (let i = 0; i < reply.rawHeaders.length; i += 2) {
      lines.push(`${reply.rawHeaders[i]}: ${reply.rawHeaders[i + 1]}`);
    }
    socket.write(`${lines.join("\r\n")}\r\n\r\n`);
  };
  upstream.on("upgrade", (reply, remote, remoteHead) => {
    relayHead(reply);
    if (remoteHead.length) socket.write(remoteHead);
    if (head.length) remote.write(head);
    remote.on("error", () => socket.destroy());
    remote.on("close", () => socket.destroy());
    socket.on("close", () => remote.destroy());
    remote.pipe(socket).pipe(remote);
  });
  upstream.on("response", () => socket.destroy());
  upstream.on("error", () => socket.destroy());
  upstream.end();
});

server.on("error", (error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `[dev-api] Port ${port} is already in use. If that is your own backend, you do not need this.`
      : `[dev-api] ${error.message}`,
  );
  process.exit(1);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[dev-api] http://localhost:${port} -> ${target.origin} (shared test data)`);
});
