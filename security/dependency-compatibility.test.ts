import { expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { createServer } from "node:http";
import type { Socket } from "node:net";
const require = createRequire(import.meta.url);

it("keeps Firebase CLI tar pack/extract compatible with the patched dual-module dependency", async () => {
  const cliRequire = createRequire(require.resolve("firebase-tools/package.json"));
  const tar = cliRequire("tar");
  const directory = mkdtempSync(resolve(tmpdir(), "sanicenter-tar-compat-"));
  try {
    writeFileSync(resolve(directory, "original.txt"), "isolated test");
    const archive = resolve(directory, "fixture.tgz");
    await tar.create({ cwd: directory, file: archive, gzip: true }, ["original.txt"]);
    mkdirSync(resolve(directory, "out"));
    await tar.extract({ cwd: resolve(directory, "out"), file: archive, strict: true });
    expect(readFileSync(resolve(directory, "out/original.txt"), "utf8")).toBe("isolated test");
  } finally {
    expect(dirname(directory)).toBe(resolve(tmpdir()));
    rmSync(directory, { recursive: true, force: true });
  }
});

it("keeps the existing faye websocket parent API compatible with the patched driver", async () => {
  const databaseRequire = createRequire(require.resolve("@firebase/database"));
  const WebSocket = databaseRequire("faye-websocket");
  const server = createServer();
  const sockets = new Set<Socket>();
  server.on("connection", (socket) => sockets.add(socket));
  server.on("upgrade", (request, socket, head) => {
    const peer = new WebSocket(request, socket, head);
    peer.on("message", (event: { data: string }) => peer.send(event.data));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Local test server unavailable");
  const client = new WebSocket.Client(`ws://127.0.0.1:${address.port}`);
  try {
    const message = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Local websocket timeout")), 5000);
      client.on("open", () => client.send("isolated message"));
      client.on("message", (event: { data: string }) => {
        clearTimeout(timer);
        resolve(event.data);
      });
      client.on("error", () => {
        clearTimeout(timer);
        reject(new Error("Local websocket failed"));
      });
    });
    expect(message).toBe("isolated message");
  } finally {
    client.close();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
