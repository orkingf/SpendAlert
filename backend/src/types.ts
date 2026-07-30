export const PLATFORMS = ["alipay", "wechat"] as const;
export const EVENT_TYPES = ["payment", "refund", "income"] as const;
export const CONFIDENCES = ["high", "medium", "low"] as const;
export const REVIEW_STATUSES = ["unreviewed", "confirmed", "ignored"] as const;

export type Platform = (typeof PLATFORMS)[number];
export type EventType = (typeof EVENT_TYPES)[number];
export type Confidence = (typeof CONFIDENCES)[number];
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface ApiRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  query: Record<string, string | undefined>;
  rawBody: string;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface ViewerPrincipal {
  uid: string;
  email?: string;
}

export interface PairingCodeRecord {
  codeHash: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface DeviceRecord {
  id: string;
  name: string;
  publicKeyPem: string;
  createdAt: string;
  revokedAt: string | null;
  lastSeenAt: string | null;
  pendingCount: number;
  listenerEnabled: boolean | null;
  syncPaused: boolean;
  appVersion: string;
  parserVersion: string;
  lastErrorCode: string | null;
  lastCaptureAt: string | null;
}

export interface PaymentEventUpload {
  event_id: string;
  platform: Platform;
  event_type: EventType;
  amount_fen: number;
  currency: "CNY";
  merchant: string | null;
  occurred_at: string;
  confidence: Confidence;
  parser_version: string;
  content_digest: string;
  source_key_digest: string;
}

export interface EventFields {
  eventType: EventType;
  amountFen: number;
  merchant: string | null;
}

export interface PaymentEventRecord {
  id: string;
  eventId: string;
  deviceId: string;
  platform: Platform;
  currency: "CNY";
  occurredAt: string;
  receivedAt: string;
  confidence: Confidence;
  parserVersion: string;
  contentDigest: string;
  sourceKeyDigest: string;
  captured: EventFields;
  effective: EventFields;
  reviewStatus: ReviewStatus;
  possibleDuplicate: boolean;
  payloadDigest: string;
  deletedAt: string | null;
}

export interface EventRevision {
  id: string;
  eventId: string;
  actorUid: string;
  changedAt: string;
  before: {
    effective: EventFields;
    reviewStatus: ReviewStatus;
    deletedAt: string | null;
  };
  after: {
    effective: EventFields;
    reviewStatus: ReviewStatus;
    deletedAt: string | null;
  };
}

export interface Heartbeat {
  pending_count: number;
  listener_enabled: boolean;
  sync_paused: boolean;
  app_version: string;
  parser_version: string;
  last_error_code: string | null;
  last_capture_at: string | null;
}

export interface EventPatch {
  amount_fen?: number;
  merchant?: string | null;
  event_type?: EventType;
  review_status?: ReviewStatus;
}

export interface EventFilter {
  from?: string;
  to?: string;
  platform?: Platform;
  eventType?: EventType;
  reviewStatus?: ReviewStatus;
  deviceId?: string;
  cursor?: string;
  limit: number;
}

export interface EventPage {
  items: PaymentEventRecord[];
  nextCursor: string | null;
}

export interface Summary {
  from: string;
  to: string;
  paymentFen: number;
  refundFen: number;
  incomeFen: number;
  netExpenseFen: number;
  recordCount: number;
  unreviewedCount: number;
}
