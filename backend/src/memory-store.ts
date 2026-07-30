import { randomUUID } from "node:crypto";
import { sha256 } from "./security";
import { decodeCursor, encodeCursor, type Store } from "./store";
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

export class MemoryStore implements Store {
  readonly pairingCodes = new Map<string, PairingCodeRecord>();
  readonly devices = new Map<string, DeviceRecord>();
  readonly events = new Map<string, PaymentEventRecord>();
  readonly revisions: EventRevision[] = [];
  readonly nonces = new Map<string, string>();

  async createPairingCode(record: PairingCodeRecord): Promise<void> {
    this.pairingCodes.set(record.codeHash, structuredClone(record));
  }

  async consumePairingCode(
    codeHash: string,
    now: string,
  ): Promise<PairingCodeRecord | null> {
    const record = this.pairingCodes.get(codeHash);
    if (!record || record.usedAt || record.expiresAt <= now) {
      return null;
    }
    record.usedAt = now;
    return structuredClone(record);
  }

  async createDevice(device: DeviceRecord): Promise<void> {
    this.devices.set(device.id, structuredClone(device));
  }

  async getDevice(id: string): Promise<DeviceRecord | null> {
    const device = this.devices.get(id);
    return device ? structuredClone(device) : null;
  }

  async listDevices(): Promise<DeviceRecord[]> {
    return [...this.devices.values()]
      .map((item) => structuredClone(item))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async renameDevice(id: string, name: string): Promise<DeviceRecord | null> {
    const device = this.devices.get(id);
    if (!device) return null;
    device.name = name;
    return structuredClone(device);
  }

  async revokeDevice(id: string, now: string): Promise<boolean> {
    const device = this.devices.get(id);
    if (!device) return false;
    device.revokedAt = now;
    return true;
  }

  async reserveNonce(
    deviceId: string,
    nonceHash: string,
    expiresAt: string,
  ): Promise<boolean> {
    const key = `${deviceId}:${nonceHash}`;
    if (this.nonces.has(key)) return false;
    this.nonces.set(key, expiresAt);
    return true;
  }

  async upsertEvents(
    deviceId: string,
    uploads: PaymentEventUpload[],
    now: string,
  ): Promise<{ accepted: string[]; duplicates: string[] }> {
    const accepted: string[] = [];
    const duplicates: string[] = [];
    for (const upload of uploads) {
      const key = `${deviceId}:${upload.event_id}`;
      const payloadDigest = sha256(JSON.stringify(upload));
      const existing = this.events.get(key);
      if (existing) {
        if (existing.payloadDigest !== payloadDigest) {
          throw new Error(`event_conflict:${upload.event_id}`);
        }
        duplicates.push(upload.event_id);
        continue;
      }
      const occurred = Date.parse(upload.occurred_at);
      const possibleDuplicate = [...this.events.values()].some(
        (event) =>
          event.deviceId === deviceId &&
          event.platform === upload.platform &&
          event.effective.eventType === upload.event_type &&
          event.effective.amountFen === upload.amount_fen &&
          event.contentDigest !== upload.content_digest &&
          Math.abs(Date.parse(event.occurredAt) - occurred) <= 10 * 60 * 1000,
      );
      const fields = {
        eventType: upload.event_type,
        amountFen: upload.amount_fen,
        merchant: upload.merchant,
      };
      this.events.set(key, {
        id: key,
        eventId: upload.event_id,
        deviceId,
        platform: upload.platform,
        currency: "CNY",
        occurredAt: upload.occurred_at,
        receivedAt: now,
        confidence: upload.confidence,
        parserVersion: upload.parser_version,
        contentDigest: upload.content_digest,
        sourceKeyDigest: upload.source_key_digest,
        captured: structuredClone(fields),
        effective: structuredClone(fields),
        reviewStatus: upload.confidence === "low" ? "unreviewed" : "confirmed",
        possibleDuplicate,
        payloadDigest,
        deletedAt: null,
      });
      accepted.push(upload.event_id);
    }
    return { accepted, duplicates };
  }

  async listEvents(filter: EventFilter): Promise<EventPage> {
    let items = [...this.events.values()].filter((event) => !event.deletedAt);
    if (filter.from) items = items.filter((event) => event.occurredAt >= filter.from!);
    if (filter.to) items = items.filter((event) => event.occurredAt < filter.to!);
    if (filter.platform) items = items.filter((event) => event.platform === filter.platform);
    if (filter.eventType) {
      items = items.filter((event) => event.effective.eventType === filter.eventType);
    }
    if (filter.reviewStatus) {
      items = items.filter((event) => event.reviewStatus === filter.reviewStatus);
    }
    if (filter.deviceId) {
      items = items.filter((event) => event.deviceId === filter.deviceId);
    }
    items.sort(
      (a, b) =>
        b.occurredAt.localeCompare(a.occurredAt) ||
        b.eventId.localeCompare(a.eventId),
    );
    if (filter.cursor) {
      const cursor = decodeCursor(filter.cursor);
      if (cursor) {
        items = items.filter(
          (event) =>
            event.occurredAt < cursor.occurredAt ||
            (event.occurredAt === cursor.occurredAt &&
              event.eventId < cursor.eventId),
        );
      }
    }
    const page = items.slice(0, filter.limit);
    return {
      items: page.map((event) => structuredClone(event)),
      nextCursor:
        items.length > filter.limit && page.length > 0
          ? encodeCursor(page[page.length - 1]!)
          : null,
    };
  }

  async reviseEvent(
    eventId: string,
    patch: EventPatch,
    actorUid: string,
    now: string,
  ): Promise<PaymentEventRecord | null> {
    const event = [...this.events.values()].find(
      (candidate) => candidate.eventId === eventId && !candidate.deletedAt,
    );
    if (!event) return null;
    const before = {
      effective: structuredClone(event.effective),
      reviewStatus: event.reviewStatus,
      deletedAt: event.deletedAt,
    };
    if (patch.amount_fen !== undefined) event.effective.amountFen = patch.amount_fen;
    if (patch.merchant !== undefined) event.effective.merchant = patch.merchant;
    if (patch.event_type !== undefined) event.effective.eventType = patch.event_type;
    if (patch.review_status !== undefined) event.reviewStatus = patch.review_status;
    this.revisions.push({
      id: randomUUID(),
      eventId,
      actorUid,
      changedAt: now,
      before,
      after: {
        effective: structuredClone(event.effective),
        reviewStatus: event.reviewStatus,
        deletedAt: event.deletedAt,
      },
    });
    return structuredClone(event);
  }

  async deleteEvent(eventId: string, actorUid: string, now: string): Promise<boolean> {
    const event = [...this.events.values()].find(
      (candidate) => candidate.eventId === eventId && !candidate.deletedAt,
    );
    if (!event) return false;
    const before = {
      effective: structuredClone(event.effective),
      reviewStatus: event.reviewStatus,
      deletedAt: event.deletedAt,
    };
    this.revisions.push({
      id: randomUUID(),
      eventId,
      actorUid,
      changedAt: now,
      before,
      after: {
        effective: structuredClone(event.effective),
        reviewStatus: event.reviewStatus,
        deletedAt: now,
      },
    });
    this.events.delete(event.id);
    return true;
  }

  async listRevisions(eventId: string): Promise<EventRevision[]> {
    return this.revisions
      .filter((revision) => revision.eventId === eventId)
      .map((revision) => structuredClone(revision));
  }

  async getSummary(from: string, to: string): Promise<Summary> {
    const events = [...this.events.values()].filter(
      (event) =>
        !event.deletedAt &&
        event.reviewStatus !== "ignored" &&
        event.occurredAt >= from &&
        event.occurredAt < to,
    );
    const sum = (type: PaymentEventUpload["event_type"]) =>
      events
        .filter((event) => event.effective.eventType === type)
        .reduce((total, event) => total + event.effective.amountFen, 0);
    const paymentFen = sum("payment");
    const refundFen = sum("refund");
    return {
      from,
      to,
      paymentFen,
      refundFen,
      incomeFen: sum("income"),
      netExpenseFen: paymentFen - refundFen,
      recordCount: events.length,
      unreviewedCount: events.filter((event) => event.reviewStatus === "unreviewed")
        .length,
    };
  }

  async updateHeartbeat(
    deviceId: string,
    heartbeat: Heartbeat,
    now: string,
  ): Promise<void> {
    const device = this.devices.get(deviceId);
    if (!device) return;
    device.lastSeenAt = now;
    device.pendingCount = heartbeat.pending_count;
    device.listenerEnabled = heartbeat.listener_enabled;
    device.syncPaused = heartbeat.sync_paused;
    device.appVersion = heartbeat.app_version;
    device.parserVersion = heartbeat.parser_version;
    device.lastErrorCode = heartbeat.last_error_code;
    device.lastCaptureAt = heartbeat.last_capture_at;
  }
}
