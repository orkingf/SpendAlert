import { createServer } from "node:http";
import { createApi, type ViewerAuthenticator } from "./api";
import { MemoryStore } from "./memory-store";

const port = Number(process.env.PORT ?? "8787");
const viewerAuth: ViewerAuthenticator = {
  async authenticate(request) {
    return request.headers.authorization === "Bearer dev-viewer"
      ? { uid: "local-viewer", email: "viewer@example.com" }
      : null;
  },
};
const api = createApi({
  store: new MemoryStore(),
  viewerAuth,
  pairingPepper: "local-development-only",
  allowedOrigin: "http://localhost:5173",
});

createServer(async (request, serverResponse) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
  const result = await api({
    method: request.method ?? "GET",
    path: url.pathname,
    headers: Object.fromEntries(
      Object.entries(request.headers)
        .filter((entry): entry is [string, string | string[]] => entry[1] !== undefined)
        .map(([key, value]) => [key.toLowerCase(), Array.isArray(value) ? value.join(",") : value]),
    ),
    query: Object.fromEntries(url.searchParams.entries()),
    rawBody: Buffer.concat(chunks).toString("utf8"),
  });
  serverResponse.writeHead(result.status, result.headers);
  serverResponse.end(result.body);
}).listen(port, "127.0.0.1", () => {
  console.log(`Consume Reminder API listening on http://127.0.0.1:${port}`);
  console.log("Viewer development token: dev-viewer");
});
