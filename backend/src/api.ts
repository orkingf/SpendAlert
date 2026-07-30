import { randomUUID } from "node:crypto";
import { ApiError } from "./errors";
import {
  authenticateDevice,
  generatePairingCode,
  pairingCodeHash,
  validateP256PublicKey,
} from "./security";
import type { Store } from "./store";
import {
  EVENT_TYPES,
  PLATFORMS,
  REVIEW_STATUSES,
  type ApiRequest,
  type ApiResponse,
  type EventFilter,
  type ViewerPrincipal,
} from "./types";
import {
  parseJson,
  requireObject,
  validateDeviceId,
  validateEvents,
  validateHeartbeat,
  validatePairDevice,
  validatePatch,
} from "./validation";

export interface ViewerAuthenticator {
  authenticate(request: ApiRequest): Promise<ViewerPrincipal | null>;
}

export interface ApiDependencies {
  store: Store;
  viewerAuth: ViewerAuthenticator;
  pairingPepper: string;
  allowedOrigin: string;
  now?: () => Date;
}

const pairingRateLimit = new Map<string, number>();

function response(
  status: number,
  body: unknown,
  allowedOrigin: string,
  extraHeaders: Record<string, string> = {},
): ApiResponse {
  return {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": allowedOrigin,
      "access-control-allow-headers":
        "Authorization, Content-Type, X-Device-Id, X-Timestamp, X-Nonce, X-Body-SHA256, X-Signature",
      "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
      vary: "Origin",
      ...extraHeaders,
    },
    body: body === undefined ? "" : JSON.stringify(body),
  };
}

function noContent(status: number, allowedOrigin: string): ApiResponse {
  const result = response(status, undefined, allowedOrigin);
  delete result.headers["content-type"];
  return result;
}

async function requireViewer(
  request: ApiRequest,
  deps: ApiDependencies,
): Promise<ViewerPrincipal> {
  const viewer = await deps.viewerAuth.authenticate(request);
  if (!viewer) {
    throw new ApiError(401, "viewer_unauthorized", "请使用获准的查看者账号登录。");
  }
  return viewer;
}

function isoParam(
  value: string | undefined,
  name: string,
  required = false,
): string | undefined {
  if (!value) {
    if (required) throw new ApiError(400, "missing_query", `缺少 ${name}。`);
    return undefined;
  }
  if (!Number.isFinite(Date.parse(value))) {
    throw new ApiError(400, "invalid_query", `${name} 必须是 ISO 8601 时间。`);
  }
  return new Date(value).toISOString();
}

function enumParam<T extends string>(
  value: string | undefined,
  values: readonly T[],
  name: string,
): T | undefined {
  if (!value) return undefined;
  if (!values.includes(value as T)) {
    throw new ApiError(400, "invalid_query", `${name} 无效。`);
  }
  return value as T;
}

function eventFilter(request: ApiRequest): EventFilter {
  const limitValue = Number(request.query.limit ?? "30");
  if (!Number.isInteger(limitValue) || limitValue < 1 || limitValue > 100) {
    throw new ApiError(400, "invalid_query", "limit 必须在 1 到 100 之间。");
  }
  const filter: EventFilter = { limit: limitValue };
  const from = isoParam(request.query.from, "from");
  const to = isoParam(request.query.to, "to");
  const platform = enumParam(request.query.platform, PLATFORMS, "platform");
  const eventType = enumParam(request.query.event_type, EVENT_TYPES, "event_type");
  const reviewStatus = enumParam(
    request.query.review_status,
    REVIEW_STATUSES,
    "review_status",
  );
  if (from) filter.from = from;
  if (to) filter.to = to;
  if (platform) filter.platform = platform;
  if (eventType) filter.eventType = eventType;
  if (reviewStatus) filter.reviewStatus = reviewStatus;
  if (request.query.device_id) filter.deviceId = validateDeviceId(request.query.device_id);
  if (request.query.cursor) filter.cursor = request.query.cursor;
  return filter;
}

function routeMatch(path: string, expression: RegExp): RegExpMatchArray | null {
  return path.match(expression);
}

export function createApi(deps: ApiDependencies) {
  if (!deps.pairingPepper) {
    throw new Error("pairingPepper must not be empty.");
  }
  const now = deps.now ?? (() => new Date());

  return async function handle(request: ApiRequest): Promise<ApiResponse> {
    const startedAt = Date.now();
    try {
      const method = request.method.toUpperCase();
      const path = request.path.replace(/\/+$/, "") || "/";

      if (method === "OPTIONS") {
        return noContent(204, deps.allowedOrigin);
      }
      if (method === "GET" && path === "/api/v1/health") {
        return response(
          200,
          { status: "ok", server_time: now().toISOString() },
          deps.allowedOrigin,
        );
      }

      if (method === "POST" && path === "/api/v1/pairing-codes") {
        const viewer = await requireViewer(request, deps);
        const timestamp = now().getTime();
        const previous = pairingRateLimit.get(viewer.uid) ?? 0;
        if (timestamp - previous < 30_000) {
          throw new ApiError(429, "pairing_rate_limited", "请稍后再生成新的配对码。");
        }
        pairingRateLimit.set(viewer.uid, timestamp);
        const code = generatePairingCode();
        const createdAt = new Date(timestamp).toISOString();
        const expiresAt = new Date(timestamp + 10 * 60 * 1000).toISOString();
        try {
          await deps.store.createPairingCode({
            codeHash: pairingCodeHash(code, deps.pairingPepper),
            createdBy: viewer.uid,
            createdAt,
            expiresAt,
            usedAt: null,
          });
        } catch (error) {
          if (
            error instanceof Error &&
            error.message === "pairing_rate_limited"
          ) {
            throw new ApiError(
              429,
              "pairing_rate_limited",
              "请稍后再生成新的配对码。",
            );
          }
          throw error;
        }
        return response(201, { code, expires_at: expiresAt }, deps.allowedOrigin);
      }

      if (method === "POST" && path === "/api/v1/devices/pair") {
        const input = validatePairDevice(parseJson(request.rawBody));
        validateP256PublicKey(input.publicKeyPem);
        const timestamp = now().toISOString();
        const pairing = await deps.store.consumePairingCode(
          pairingCodeHash(input.pairingCode, deps.pairingPepper),
          timestamp,
        );
        if (!pairing) {
          throw new ApiError(401, "pairing_code_invalid", "配对码无效、已使用或已过期。");
        }
        const deviceId = randomUUID();
        await deps.store.createDevice({
          id: deviceId,
          name: input.deviceName,
          publicKeyPem: input.publicKeyPem,
          createdAt: timestamp,
          revokedAt: null,
          lastSeenAt: null,
          pendingCount: 0,
          listenerEnabled: null,
          syncPaused: false,
          appVersion: input.appVersion,
          parserVersion: input.parserVersion,
          lastErrorCode: null,
          lastCaptureAt: null,
        });
        return response(
          201,
          { device_id: deviceId, server_time: timestamp },
          deps.allowedOrigin,
        );
      }

      if (method === "POST" && path === "/api/v1/payment-events:batch") {
        const device = await authenticateDevice(request, deps.store, now());
        const events = validateEvents(parseJson(request.rawBody));
        try {
          const result = await deps.store.upsertEvents(
            device.id,
            events,
            now().toISOString(),
          );
          return response(200, result, deps.allowedOrigin);
        } catch (error) {
          if (error instanceof Error && error.message.startsWith("event_conflict:")) {
            throw new ApiError(
              409,
              "event_id_conflict",
              "同一 event_id 对应了不同内容。",
            );
          }
          throw error;
        }
      }

      if (method === "POST" && path === "/api/v1/device-heartbeats") {
        const device = await authenticateDevice(request, deps.store, now());
        const heartbeat = validateHeartbeat(parseJson(request.rawBody));
        await deps.store.updateHeartbeat(device.id, heartbeat, now().toISOString());
        return noContent(204, deps.allowedOrigin);
      }

      if (method === "GET" && path === "/api/v1/payment-events") {
        await requireViewer(request, deps);
        const page = await deps.store.listEvents(eventFilter(request));
        return response(
          200,
          { items: page.items, next_cursor: page.nextCursor },
          deps.allowedOrigin,
        );
      }

      const eventRevisionMatch = routeMatch(
        path,
        /^\/api\/v1\/payment-events\/([0-9a-f-]+)\/revisions$/i,
      );
      if (method === "GET" && eventRevisionMatch) {
        await requireViewer(request, deps);
        const revisions = await deps.store.listRevisions(eventRevisionMatch[1]!);
        return response(200, { items: revisions }, deps.allowedOrigin);
      }

      const eventMatch = routeMatch(
        path,
        /^\/api\/v1\/payment-events\/([0-9a-f-]+)$/i,
      );
      if (method === "PATCH" && eventMatch) {
        const viewer = await requireViewer(request, deps);
        const updated = await deps.store.reviseEvent(
          eventMatch[1]!,
          validatePatch(parseJson(request.rawBody)),
          viewer.uid,
          now().toISOString(),
        );
        if (!updated) throw new ApiError(404, "event_not_found", "记录不存在。");
        return response(200, updated, deps.allowedOrigin);
      }
      if (method === "DELETE" && eventMatch) {
        const viewer = await requireViewer(request, deps);
        const deleted = await deps.store.deleteEvent(
          eventMatch[1]!,
          viewer.uid,
          now().toISOString(),
        );
        if (!deleted) throw new ApiError(404, "event_not_found", "记录不存在。");
        return noContent(204, deps.allowedOrigin);
      }

      if (method === "GET" && path === "/api/v1/summary") {
        await requireViewer(request, deps);
        const from = isoParam(request.query.from, "from", true)!;
        const to = isoParam(request.query.to, "to", true)!;
        if (from >= to) {
          throw new ApiError(400, "invalid_range", "from 必须早于 to。");
        }
        return response(
          200,
          await deps.store.getSummary(from, to),
          deps.allowedOrigin,
        );
      }

      if (method === "GET" && path === "/api/v1/devices") {
        await requireViewer(request, deps);
        return response(
          200,
          { items: await deps.store.listDevices() },
          deps.allowedOrigin,
        );
      }

      const revokeMatch = routeMatch(
        path,
        /^\/api\/v1\/devices\/([0-9a-f-]+)\/revoke$/i,
      );
      if (method === "POST" && revokeMatch) {
        await requireViewer(request, deps);
        const deviceId = validateDeviceId(revokeMatch[1]!);
        const revoked = await deps.store.revokeDevice(deviceId, now().toISOString());
        if (!revoked) throw new ApiError(404, "device_not_found", "设备不存在。");
        return noContent(204, deps.allowedOrigin);
      }

      const deviceMatch = routeMatch(path, /^\/api\/v1\/devices\/([0-9a-f-]+)$/i);
      if (method === "PATCH" && deviceMatch) {
        await requireViewer(request, deps);
        const object = requireObject(parseJson(request.rawBody));
        if (
          Object.keys(object).length !== 1 ||
          typeof object.name !== "string" ||
          object.name.trim().length < 1 ||
          object.name.trim().length > 40
        ) {
          throw new ApiError(400, "invalid_device_name", "设备名称无效。");
        }
        const updated = await deps.store.renameDevice(
          validateDeviceId(deviceMatch[1]!),
          object.name.trim(),
        );
        if (!updated) throw new ApiError(404, "device_not_found", "设备不存在。");
        return response(200, updated, deps.allowedOrigin);
      }

      throw new ApiError(404, "not_found", "接口不存在。");
    } catch (error) {
      const apiError =
        error instanceof ApiError
          ? error
          : new ApiError(500, "internal_error", "服务器暂时无法处理请求。");
      if (!(error instanceof ApiError)) {
        // Deliberately omit request bodies, payment data, email and merchant data.
        console.error(
          JSON.stringify({
            level: "error",
            code: apiError.code,
            deviceId: /^[0-9a-f-]{36}$/i.test(
              request.headers["x-device-id"] ?? "",
            )
              ? request.headers["x-device-id"]
              : null,
            durationMs: Date.now() - startedAt,
          }),
        );
      }
      return response(
        apiError.status,
        { error: { code: apiError.code, message: apiError.message } },
        deps.allowedOrigin,
      );
    }
  };
}
