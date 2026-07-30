import { ApiError } from "./errors";
import {
  CONFIDENCES,
  EVENT_TYPES,
  PLATFORMS,
  REVIEW_STATUSES,
  type EventPatch,
  type Heartbeat,
  type PaymentEventUpload,
} from "./types";

const EVENT_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEVICE_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DIGEST_RE = /^[A-Za-z0-9_-]{32,64}$/;
const FORBIDDEN_KEYS = new Set([
  "raw",
  "raw_text",
  "title",
  "text",
  "body",
  "extras",
  "notification_content",
  "notification_title",
  "notification_text",
]);

export function parseJson(rawBody: string): unknown {
  if (!rawBody) {
    return {};
  }
  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    throw new ApiError(400, "invalid_json", "请求体不是有效 JSON。");
  }
}

export function requireObject(
  value: unknown,
  name = "request",
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "invalid_request", `${name} 必须是对象。`);
  }
  return value as Record<string, unknown>;
}

function assertNoForbiddenKeys(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(assertNoForbiddenKeys);
    return;
  }
  if (!value || typeof value !== "object") {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key.toLowerCase())) {
      throw new ApiError(
        400,
        "raw_content_forbidden",
        "云端接口禁止接收通知原文或自由文本字段。",
      );
    }
    assertNoForbiddenKeys(child);
  }
}

function assertOnlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
): void {
  const allowedSet = new Set(allowed);
  const unknown = Object.keys(value).filter((key) => !allowedSet.has(key));
  if (unknown.length > 0) {
    throw new ApiError(
      400,
      "unknown_fields",
      `包含不支持的字段：${unknown.join(", ")}`,
    );
  }
}

function stringField(
  object: Record<string, unknown>,
  key: string,
  maxLength: number,
): string {
  const value = object[key];
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
    throw new ApiError(400, "invalid_field", `${key} 无效。`);
  }
  return value;
}

function nullableStringField(
  object: Record<string, unknown>,
  key: string,
  maxLength: number,
): string | null {
  const value = object[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string" || value.length > maxLength) {
    throw new ApiError(400, "invalid_field", `${key} 无效。`);
  }
  return value.trim() || null;
}

function validIso(value: unknown, key: string): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new ApiError(400, "invalid_field", `${key} 必须是 ISO 8601 时间。`);
  }
  return new Date(value).toISOString();
}

export interface PairDeviceInput {
  pairingCode: string;
  deviceName: string;
  publicKeyPem: string;
  appVersion: string;
  parserVersion: string;
}

export function validatePairDevice(value: unknown): PairDeviceInput {
  const object = requireObject(value);
  assertOnlyKeys(object, [
    "pairing_code",
    "device_name",
    "public_key_pem",
    "app_version",
    "parser_version",
  ]);
  const pairingCode = stringField(object, "pairing_code", 8);
  if (!/^\d{8}$/.test(pairingCode)) {
    throw new ApiError(400, "invalid_pairing_code", "配对码必须为 8 位数字。");
  }
  const deviceName = stringField(object, "device_name", 40).trim();
  if (!deviceName) {
    throw new ApiError(400, "invalid_device_name", "设备名称不能为空。");
  }
  return {
    pairingCode,
    deviceName,
    publicKeyPem: stringField(object, "public_key_pem", 1024),
    appVersion: stringField(object, "app_version", 24),
    parserVersion: stringField(object, "parser_version", 24),
  };
}

export function validateEvents(value: unknown): PaymentEventUpload[] {
  assertNoForbiddenKeys(value);
  const object = requireObject(value);
  assertOnlyKeys(object, ["events"]);
  if (!Array.isArray(object.events) || object.events.length < 1 || object.events.length > 50) {
    throw new ApiError(400, "invalid_events", "events 数量必须在 1 到 50 之间。");
  }
  return object.events.map((candidate, index) => {
    const event = requireObject(candidate, `events[${index}]`);
    assertOnlyKeys(event, [
      "event_id",
      "platform",
      "event_type",
      "amount_fen",
      "currency",
      "merchant",
      "occurred_at",
      "confidence",
      "parser_version",
      "content_digest",
      "source_key_digest",
    ]);
    const eventId = stringField(event, "event_id", 36);
    const platform = event.platform;
    const eventType = event.event_type;
    const confidence = event.confidence;
    const amountFen = event.amount_fen;
    const contentDigest = stringField(event, "content_digest", 64);
    const sourceKeyDigest = stringField(event, "source_key_digest", 64);
    if (!EVENT_ID_RE.test(eventId)) {
      throw new ApiError(400, "invalid_event_id", `events[${index}].event_id 必须是 UUIDv7。`);
    }
    if (!PLATFORMS.includes(platform as never)) {
      throw new ApiError(400, "invalid_platform", `events[${index}].platform 无效。`);
    }
    if (!EVENT_TYPES.includes(eventType as never)) {
      throw new ApiError(400, "invalid_event_type", `events[${index}].event_type 无效。`);
    }
    if (!CONFIDENCES.includes(confidence as never)) {
      throw new ApiError(400, "invalid_confidence", `events[${index}].confidence 无效。`);
    }
    if (
      !Number.isSafeInteger(amountFen) ||
      (amountFen as number) < 1 ||
      (amountFen as number) > 999_999_999_999
    ) {
      throw new ApiError(400, "invalid_amount", `events[${index}].amount_fen 无效。`);
    }
    if (event.currency !== "CNY") {
      throw new ApiError(400, "invalid_currency", "首版仅接受 CNY。");
    }
    if (!DIGEST_RE.test(contentDigest) || !DIGEST_RE.test(sourceKeyDigest)) {
      throw new ApiError(400, "invalid_digest", `events[${index}] 摘要格式无效。`);
    }
    const merchant = nullableStringField(event, "merchant", 80);
    if (confidence === "low" && merchant !== null) {
      throw new ApiError(
        400,
        "unsafe_low_confidence_merchant",
        `events[${index}] 低置信记录的商户必须为空。`,
      );
    }
    return {
      event_id: eventId,
      platform: platform as PaymentEventUpload["platform"],
      event_type: eventType as PaymentEventUpload["event_type"],
      amount_fen: amountFen as number,
      currency: "CNY",
      merchant,
      occurred_at: validIso(event.occurred_at, "occurred_at"),
      confidence: confidence as PaymentEventUpload["confidence"],
      parser_version: stringField(event, "parser_version", 24),
      content_digest: contentDigest,
      source_key_digest: sourceKeyDigest,
    };
  });
}

export function validateHeartbeat(value: unknown): Heartbeat {
  const object = requireObject(value);
  assertOnlyKeys(object, [
    "pending_count",
    "listener_enabled",
    "sync_paused",
    "app_version",
    "parser_version",
    "last_error_code",
    "last_capture_at",
  ]);
  if (!Number.isSafeInteger(object.pending_count) || (object.pending_count as number) < 0) {
    throw new ApiError(400, "invalid_heartbeat", "pending_count 无效。");
  }
  if (typeof object.listener_enabled !== "boolean" || typeof object.sync_paused !== "boolean") {
    throw new ApiError(400, "invalid_heartbeat", "监听器或暂停状态无效。");
  }
  return {
    pending_count: object.pending_count as number,
    listener_enabled: object.listener_enabled,
    sync_paused: object.sync_paused,
    app_version: stringField(object, "app_version", 24),
    parser_version: stringField(object, "parser_version", 24),
    last_error_code: nullableStringField(object, "last_error_code", 40),
    last_capture_at:
      object.last_capture_at == null
        ? null
        : validIso(object.last_capture_at, "last_capture_at"),
  };
}

export function validatePatch(value: unknown): EventPatch {
  const object = requireObject(value);
  assertOnlyKeys(object, ["amount_fen", "merchant", "event_type", "review_status"]);
  if (Object.keys(object).length === 0) {
    throw new ApiError(400, "empty_patch", "至少提供一个修改字段。");
  }
  const patch: EventPatch = {};
  if ("amount_fen" in object) {
    if (
      !Number.isSafeInteger(object.amount_fen) ||
      (object.amount_fen as number) < 1 ||
      (object.amount_fen as number) > 999_999_999_999
    ) {
      throw new ApiError(400, "invalid_amount", "amount_fen 无效。");
    }
    patch.amount_fen = object.amount_fen as number;
  }
  if ("merchant" in object) {
    patch.merchant = nullableStringField(object, "merchant", 80);
  }
  if ("event_type" in object) {
    if (!EVENT_TYPES.includes(object.event_type as never)) {
      throw new ApiError(400, "invalid_event_type", "event_type 无效。");
    }
    patch.event_type = object.event_type as NonNullable<EventPatch["event_type"]>;
  }
  if ("review_status" in object) {
    if (!REVIEW_STATUSES.includes(object.review_status as never)) {
      throw new ApiError(400, "invalid_review_status", "review_status 无效。");
    }
    patch.review_status = object.review_status as NonNullable<
      EventPatch["review_status"]
    >;
  }
  return patch;
}

export function validateDeviceId(value: string): string {
  if (!DEVICE_ID_RE.test(value)) {
    throw new ApiError(400, "invalid_device_id", "设备 ID 无效。");
  }
  return value;
}
