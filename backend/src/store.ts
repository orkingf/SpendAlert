import type {
  DeviceRecord,
  EventFilter,
  EventPage,
  EventPatch,
  EventRevision,
  Heartbeat,
  PairingCodeRecord,
  PaymentEventRecord,
  PaymentEventUpload,
  Summary,
} from "./types";

export interface EventUpsertResult {
  accepted: string[];
  duplicates: string[];
}

export interface Store {
  createPairingCode(record: PairingCodeRecord): Promise<void>;
  consumePairingCode(codeHash: string, now: string): Promise<PairingCodeRecord | null>;
  createDevice(device: DeviceRecord): Promise<void>;
  getDevice(id: string): Promise<DeviceRecord | null>;
  listDevices(): Promise<DeviceRecord[]>;
  renameDevice(id: string, name: string): Promise<DeviceRecord | null>;
  revokeDevice(id: string, now: string): Promise<boolean>;
  reserveNonce(deviceId: string, nonceHash: string, expiresAt: string): Promise<boolean>;
  upsertEvents(
    deviceId: string,
    events: PaymentEventUpload[],
    now: string,
  ): Promise<EventUpsertResult>;
  listEvents(filter: EventFilter): Promise<EventPage>;
  reviseEvent(
    eventId: string,
    patch: EventPatch,
    actorUid: string,
    now: string,
  ): Promise<PaymentEventRecord | null>;
  deleteEvent(eventId: string, actorUid: string, now: string): Promise<boolean>;
  listRevisions(eventId: string): Promise<EventRevision[]>;
  getSummary(from: string, to: string): Promise<Summary>;
  updateHeartbeat(deviceId: string, heartbeat: Heartbeat, now: string): Promise<void>;
}

export function encodeCursor(event: PaymentEventRecord): string {
  return Buffer.from(
    JSON.stringify({ occurredAt: event.occurredAt, eventId: event.eventId }),
    "utf8",
  ).toString("base64url");
}

export function decodeCursor(
  cursor: string,
): { occurredAt: string; eventId: string } | null {
  try {
    const value = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as Record<string, unknown>;
    if (typeof value.occurredAt !== "string" || typeof value.eventId !== "string") {
      return null;
    }
    return { occurredAt: value.occurredAt, eventId: value.eventId };
  } catch {
    return null;
  }
}
