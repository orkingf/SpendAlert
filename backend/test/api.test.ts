import assert from "node:assert/strict";
import {
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto";
import test from "node:test";
import { createApi, type ViewerAuthenticator } from "../src/api";
import { MemoryStore } from "../src/memory-store";
import { sha256 } from "../src/security";
import type { ApiRequest } from "../src/types";

const FIXED_NOW = new Date("2026-07-29T06:30:00.000Z");
const EVENT_ID = "0198f123-4567-7abc-8def-0123456789ab";

function request(
  method: string,
  path: string,
  body: unknown = undefined,
  headers: Record<string, string> = {},
  query: Record<string, string> = {},
): ApiRequest {
  return {
    method,
    path,
    rawBody: body === undefined ? "" : JSON.stringify(body),
    headers: Object.fromEntries(
      Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
    ),
    query,
  };
}

function parse(result: { body: string }) {
  return result.body ? (JSON.parse(result.body) as any) : undefined;
}

function fixture() {
  const store = new MemoryStore();
  const viewerUid = randomUUID();
  const viewerAuth: ViewerAuthenticator = {
    async authenticate(apiRequest) {
      return apiRequest.headers.authorization === "Bearer viewer"
        ? { uid: viewerUid, email: "b@example.com" }
        : null;
    },
  };
  return {
    store,
    api: createApi({
      store,
      viewerAuth,
      pairingPepper: "test-pepper",
      allowedOrigin: "https://ledger.example",
      now: () => new Date(FIXED_NOW),
    }),
  };
}

async function pairDevice(api: ReturnType<typeof createApi>) {
  const keyPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicKeyPem = keyPair.publicKey.export({
    type: "spki",
    format: "pem",
  }) as string;
  const pairingResult = await api(
    request("POST", "/api/v1/pairing-codes", undefined, {
      authorization: "Bearer viewer",
    }),
  );
  assert.equal(pairingResult.status, 201);
  const pairingCode = parse(pairingResult).code as string;
  const result = await api(
    request("POST", "/api/v1/devices/pair", {
      pairing_code: pairingCode,
      device_name: "A 的 OPPO",
      public_key_pem: publicKeyPem,
      app_version: "0.1.0",
      parser_version: "rules-1",
    }),
  );
  assert.equal(result.status, 201);
  return {
    deviceId: parse(result).device_id as string,
    privateKey: keyPair.privateKey,
  };
}

function signedRequest(
  method: string,
  path: string,
  body: unknown,
  deviceId: string,
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
  nonce = randomBytes(18).toString("base64url"),
) {
  const apiRequest = request(method, path, body);
  const timestamp = String(Math.floor(FIXED_NOW.getTime() / 1000));
  const bodyHash = sha256(apiRequest.rawBody);
  const canonical = [method, path, timestamp, nonce, bodyHash].join("\n");
  const signature = sign("sha256", Buffer.from(canonical), privateKey).toString(
    "base64",
  );
  apiRequest.headers = {
    "x-device-id": deviceId,
    "x-timestamp": timestamp,
    "x-nonce": nonce,
    "x-body-sha256": bodyHash,
    "x-signature": signature,
  };
  return apiRequest;
}

function paymentEvent(overrides: Record<string, unknown> = {}) {
  return {
    event_id: EVENT_ID,
    platform: "alipay",
    event_type: "payment",
    amount_fen: 2850,
    currency: "CNY",
    merchant: "全家便利店",
    occurred_at: "2026-07-29T06:25:31.000Z",
    confidence: "high",
    parser_version: "rules-1",
    content_digest: randomBytes(32).toString("base64url"),
    source_key_digest: randomBytes(32).toString("base64url"),
    ...overrides,
  };
}

test("viewer endpoints reject unauthenticated callers", async () => {
  const { api } = fixture();
  const result = await api(request("GET", "/api/v1/devices"));
  assert.equal(result.status, 401);
  assert.equal(parse(result).error.code, "viewer_unauthorized");
});

test("pairing codes are single-use and P-256 device pairing succeeds", async () => {
  const { api } = fixture();
  const paired = await pairDevice(api);
  assert.match(paired.deviceId, /^[0-9a-f-]{36}$/);
  const devices = await api(
    request("GET", "/api/v1/devices", undefined, {
      authorization: "Bearer viewer",
    }),
  );
  assert.equal(parse(devices).items.length, 1);
  assert.equal(parse(devices).items[0].publicKeyPem.includes("PRIVATE"), false);
});

test("signed uploads are idempotent and replay resistant", async () => {
  const { api } = fixture();
  const paired = await pairDevice(api);
  const body = { events: [paymentEvent()] };
  const nonce = randomBytes(18).toString("base64url");
  const firstRequest = signedRequest(
    "POST",
    "/api/v1/payment-events:batch",
    body,
    paired.deviceId,
    paired.privateKey,
    nonce,
  );
  const first = await api(firstRequest);
  assert.equal(first.status, 200);
  assert.deepEqual(parse(first).accepted, [EVENT_ID]);

  const replay = await api(firstRequest);
  assert.equal(replay.status, 409);
  assert.equal(parse(replay).error.code, "replayed_request");

  const retry = await api(
    signedRequest(
      "POST",
      "/api/v1/payment-events:batch",
      body,
      paired.deviceId,
      paired.privateKey,
    ),
  );
  assert.equal(retry.status, 200);
  assert.deepEqual(parse(retry).duplicates, [EVENT_ID]);
});

test("raw notification fields are rejected even for an authenticated device", async () => {
  const { api } = fixture();
  const paired = await pairDevice(api);
  const body = { events: [{ ...paymentEvent(), raw_text: "不应上云" }] };
  const result = await api(
    signedRequest(
      "POST",
      "/api/v1/payment-events:batch",
      body,
      paired.deviceId,
      paired.privateKey,
    ),
  );
  assert.equal(result.status, 400);
  assert.equal(parse(result).error.code, "raw_content_forbidden");
});

test("low-confidence uploads cannot send an untrusted merchant", async () => {
  const { api } = fixture();
  const paired = await pairDevice(api);
  const result = await api(
    signedRequest(
      "POST",
      "/api/v1/payment-events:batch",
      {
        events: [
          paymentEvent({
            confidence: "low",
            merchant: "可能是聊天联系人",
          }),
        ],
      },
      paired.deviceId,
      paired.privateKey,
    ),
  );
  assert.equal(result.status, 400);
  assert.equal(parse(result).error.code, "unsafe_low_confidence_merchant");
});

test("viewer can review, revise and delete with an audit trail", async () => {
  const { api } = fixture();
  const paired = await pairDevice(api);
  const lowConfidence = paymentEvent({
    confidence: "low",
    merchant: null,
  });
  await api(
    signedRequest(
      "POST",
      "/api/v1/payment-events:batch",
      { events: [lowConfidence] },
      paired.deviceId,
      paired.privateKey,
    ),
  );

  const updated = await api(
    request(
      "PATCH",
      `/api/v1/payment-events/${EVENT_ID}`,
      {
        merchant: "全家便利店",
        amount_fen: 2900,
        review_status: "confirmed",
      },
      { authorization: "Bearer viewer" },
    ),
  );
  assert.equal(updated.status, 200);
  assert.equal(parse(updated).effective.amountFen, 2900);
  assert.equal(parse(updated).captured.amountFen, 2850);

  const revisions = await api(
    request(
      "GET",
      `/api/v1/payment-events/${EVENT_ID}/revisions`,
      undefined,
      { authorization: "Bearer viewer" },
    ),
  );
  assert.equal(parse(revisions).items.length, 1);

  const summary = await api(
    request(
      "GET",
      "/api/v1/summary",
      undefined,
      { authorization: "Bearer viewer" },
      {
        from: "2026-07-01T00:00:00.000Z",
        to: "2026-08-01T00:00:00.000Z",
      },
    ),
  );
  assert.equal(parse(summary).paymentFen, 2900);

  const deleted = await api(
    request(
      "DELETE",
      `/api/v1/payment-events/${EVENT_ID}`,
      undefined,
      { authorization: "Bearer viewer" },
    ),
  );
  assert.equal(deleted.status, 204);
  const events = await api(
    request("GET", "/api/v1/payment-events", undefined, {
      authorization: "Bearer viewer",
    }),
  );
  assert.equal(parse(events).items.length, 0);
  const revisionsAfterDelete = await api(
    request(
      "GET",
      `/api/v1/payment-events/${EVENT_ID}/revisions`,
      undefined,
      { authorization: "Bearer viewer" },
    ),
  );
  assert.equal(parse(revisionsAfterDelete).items.length, 2);
});

test("revoked devices can no longer upload or heartbeat", async () => {
  const { api } = fixture();
  const paired = await pairDevice(api);
  const revoke = await api(
    request(
      "POST",
      `/api/v1/devices/${paired.deviceId}/revoke`,
      undefined,
      { authorization: "Bearer viewer" },
    ),
  );
  assert.equal(revoke.status, 204);
  const heartbeat = await api(
    signedRequest(
      "POST",
      "/api/v1/device-heartbeats",
      {
        pending_count: 0,
        listener_enabled: true,
        sync_paused: false,
        app_version: "0.1.0",
        parser_version: "rules-1",
        last_error_code: null,
        last_capture_at: null,
      },
      paired.deviceId,
      paired.privateKey,
    ),
  );
  assert.equal(heartbeat.status, 401);
  assert.equal(parse(heartbeat).error.code, "device_revoked");
});
