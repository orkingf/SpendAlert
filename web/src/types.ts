export type Platform = "alipay" | "wechat";
export type EventType = "payment" | "refund" | "income";
export type Confidence = "high" | "medium" | "low";
export type ReviewStatus = "unreviewed" | "confirmed" | "ignored";

export interface EventFields {
  eventType: EventType;
  amountFen: number;
  merchant: string | null;
}

export interface PaymentEvent {
  id: string;
  eventId: string;
  deviceId: string;
  platform: Platform;
  currency: "CNY";
  occurredAt: string;
  receivedAt: string;
  confidence: Confidence;
  parserVersion: string;
  captured: EventFields;
  effective: EventFields;
  reviewStatus: ReviewStatus;
  possibleDuplicate: boolean;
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

export interface Device {
  id: string;
  name: string;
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

export interface EventFilters {
  from?: string;
  to?: string;
  platform?: Platform | "";
  event_type?: EventType | "";
  review_status?: ReviewStatus | "";
  device_id?: string;
  cursor?: string;
  limit?: number;
}

export interface EventPatch {
  amount_fen?: number;
  merchant?: string | null;
  event_type?: EventType;
  review_status?: ReviewStatus;
}

export interface LedgerApi {
  listEvents(
    filters: EventFilters,
  ): Promise<{ items: PaymentEvent[]; next_cursor: string | null }>;
  getSummary(from: string, to: string): Promise<Summary>;
  listDevices(): Promise<Device[]>;
  createPairingCode(): Promise<{ code: string; expires_at: string }>;
  patchEvent(id: string, patch: EventPatch): Promise<PaymentEvent>;
  listRevisions(id: string): Promise<EventRevision[]>;
  deleteEvent(id: string): Promise<void>;
  renameDevice(id: string, name: string): Promise<Device>;
  revokeDevice(id: string): Promise<void>;
}
