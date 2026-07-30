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

const COLLECTIONS = {
  pairingCodes: "pairing_codes",
  devices: "devices",
  events: "payment_events",
  revisions: "event_revisions",
  nonces: "request_nonces",
} as const;

function first<T>(result: { data?: T[] } | undefined): T | null {
  return result?.data?.[0] ?? null;
}

export class CloudBaseStore implements Store {
  constructor(private readonly db: any) {}

  private async loadEvents(filter: EventFilter): Promise<PaymentEventRecord[]> {
    const where: Record<string, unknown> = { deletedAt: null };
    if (filter.from && filter.to) {
      where.occurredAt = this.db.command
        .gte(filter.from)
        .and(this.db.command.lt(filter.to));
    } else if (filter.from) {
      where.occurredAt = this.db.command.gte(filter.from);
    } else if (filter.to) {
      where.occurredAt = this.db.command.lt(filter.to);
    }
    if (filter.platform) where.platform = filter.platform;
    if (filter.eventType) where["effective.eventType"] = filter.eventType;
    if (filter.reviewStatus) where.reviewStatus = filter.reviewStatus;
    if (filter.deviceId) where.deviceId = filter.deviceId;

    const items: PaymentEventRecord[] = [];
    while (items.length < 10_000) {
      const result = await this.db
        .collection(COLLECTIONS.events)
        .where(where)
        .orderBy("occurredAt", "desc")
        .orderBy("eventId", "desc")
        .skip(items.length)
        .limit(500)
        .get();
      const batch: PaymentEventRecord[] = result.data ?? [];
      items.push(...batch);
      if (batch.length < 500) break;
    }
    if (items.length >= 10_000) {
      throw new Error("event_query_limit_exceeded");
    }
    return items;
  }

  async createPairingCode(record: PairingCodeRecord): Promise<void> {
    const active = await this.db
      .collection(COLLECTIONS.pairingCodes)
      .where({ createdBy: record.createdBy, usedAt: null })
      .orderBy("createdAt", "desc")
      .limit(6)
      .get();
    const activeCount = (active.data ?? []).filter(
      (item: PairingCodeRecord) => item.expiresAt > record.createdAt,
    ).length;
    const mostRecent = (active.data ?? [])
      .map((item: PairingCodeRecord) => item.createdAt)
      .sort()
      .at(-1);
    if (
      mostRecent &&
      Date.parse(record.createdAt) - Date.parse(mostRecent) < 30_000
    ) {
      throw new Error("pairing_rate_limited");
    }
    if (activeCount >= 5) {
      throw new Error("pairing_rate_limited");
    }
    await this.db
      .collection(COLLECTIONS.pairingCodes)
      .doc(record.codeHash)
      .set(record);
  }

  async consumePairingCode(
    codeHash: string,
    now: string,
  ): Promise<PairingCodeRecord | null> {
    return this.db.runTransaction(async (transaction: any) => {
      const ref = transaction.collection(COLLECTIONS.pairingCodes).doc(codeHash);
      const record = first<PairingCodeRecord>(await ref.get());
      if (!record || record.usedAt || record.expiresAt <= now) return null;
      await ref.update({ usedAt: now });
      return { ...record, usedAt: now };
    });
  }

  async createDevice(device: DeviceRecord): Promise<void> {
    await this.db.collection(COLLECTIONS.devices).doc(device.id).set(device);
  }

  async getDevice(id: string): Promise<DeviceRecord | null> {
    return first<DeviceRecord>(
      await this.db.collection(COLLECTIONS.devices).doc(id).get(),
    );
  }

  async listDevices(): Promise<DeviceRecord[]> {
    const result = await this.db
      .collection(COLLECTIONS.devices)
      .orderBy("createdAt", "desc")
      .limit(100)
      .get();
    return result.data ?? [];
  }

  async renameDevice(id: string, name: string): Promise<DeviceRecord | null> {
    const current = await this.getDevice(id);
    if (!current) return null;
    await this.db.collection(COLLECTIONS.devices).doc(id).update({ name });
    return { ...current, name };
  }

  async revokeDevice(id: string, now: string): Promise<boolean> {
    const current = await this.getDevice(id);
    if (!current) return false;
    await this.db
      .collection(COLLECTIONS.devices)
      .doc(id)
      .update({ revokedAt: now });
    return true;
  }

  async reserveNonce(
    deviceId: string,
    nonceHash: string,
    expiresAt: string,
  ): Promise<boolean> {
    const id = sha256(`${deviceId}:${nonceHash}`);
    const reserved = await this.db.runTransaction(async (transaction: any) => {
      const ref = transaction.collection(COLLECTIONS.nonces).doc(id);
      if (first(await ref.get())) return false;
      await ref.set({ deviceId, nonceHash, expiresAt });
      return true;
    });
    if (reserved) {
      const expiredBefore = new Date(
        Date.parse(expiresAt) - 10 * 60 * 1000,
      ).toISOString();
      try {
        await this.db
          .collection(COLLECTIONS.nonces)
          .where({ expiresAt: this.db.command.lt(expiredBefore) })
          .limit(20)
          .remove();
      } catch {
        // Cleanup is best-effort; replay protection is already committed.
      }
    }
    return reserved;
  }

  async upsertEvents(
    deviceId: string,
    uploads: PaymentEventUpload[],
    now: string,
  ): Promise<{ accepted: string[]; duplicates: string[] }> {
    const accepted: string[] = [];
    const duplicates: string[] = [];
    for (const upload of uploads) {
      const id = sha256(`${deviceId}:${upload.event_id}`);
      const payloadDigest = sha256(JSON.stringify(upload));
      const start = new Date(Date.parse(upload.occurred_at) - 10 * 60 * 1000).toISOString();
      const end = new Date(Date.parse(upload.occurred_at) + 10 * 60 * 1000).toISOString();
      const candidates = await this.db
        .collection(COLLECTIONS.events)
        .where({
          deviceId,
          platform: upload.platform,
          "effective.eventType": upload.event_type,
          "effective.amountFen": upload.amount_fen,
          occurredAt: this.db.command.gte(start).and(this.db.command.lte(end)),
          deletedAt: null,
        })
        .limit(5)
        .get();
      const possibleDuplicate = (candidates.data ?? []).some(
        (candidate: PaymentEventRecord) =>
          candidate.contentDigest !== upload.content_digest,
      );
      const fields = {
        eventType: upload.event_type,
        amountFen: upload.amount_fen,
        merchant: upload.merchant,
      };
      const record: PaymentEventRecord = {
        id,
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
        captured: { ...fields },
        effective: { ...fields },
        reviewStatus: upload.confidence === "low" ? "unreviewed" : "confirmed",
        possibleDuplicate,
        payloadDigest,
        deletedAt: null,
      };
      const outcome = await this.db.runTransaction(async (transaction: any) => {
        const ref = transaction.collection(COLLECTIONS.events).doc(id);
        const existing = first<PaymentEventRecord>(await ref.get());
        if (existing) {
          if (existing.payloadDigest !== payloadDigest) return "conflict";
          return "duplicate";
        }
        await ref.set(record);
        return "accepted";
      });
      if (outcome === "accepted") {
        accepted.push(upload.event_id);
      } else if (outcome === "duplicate") {
        duplicates.push(upload.event_id);
      } else {
        throw new Error(`event_conflict:${upload.event_id}`);
      }
    }
    return { accepted, duplicates };
  }

  async listEvents(filter: EventFilter): Promise<EventPage> {
    let items = await this.loadEvents(filter);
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
            (event.occurredAt === cursor.occurredAt && event.eventId < cursor.eventId),
        );
      }
    }
    const page = items.slice(0, filter.limit);
    return {
      items: page,
      nextCursor:
        items.length > filter.limit && page.length
          ? encodeCursor(page[page.length - 1]!)
          : null,
    };
  }

  private async findEvent(eventId: string): Promise<PaymentEventRecord | null> {
    return first<PaymentEventRecord>(
      await this.db
        .collection(COLLECTIONS.events)
        .where({ eventId })
        .limit(1)
        .get(),
    );
  }

  async reviseEvent(
    eventId: string,
    patch: EventPatch,
    actorUid: string,
    now: string,
  ): Promise<PaymentEventRecord | null> {
    const found = await this.findEvent(eventId);
    if (!found || found.deletedAt) return null;
    const revisionId = randomUUID();
    return this.db.runTransaction(async (transaction: any) => {
      const eventRef = transaction.collection(COLLECTIONS.events).doc(found.id);
      const event = first<PaymentEventRecord>(await eventRef.get());
      if (!event || event.deletedAt) return null;
      const before = {
        effective: { ...event.effective },
        reviewStatus: event.reviewStatus,
        deletedAt: event.deletedAt,
      };
      const updated: PaymentEventRecord = {
        ...event,
        effective: {
          eventType: patch.event_type ?? event.effective.eventType,
          amountFen: patch.amount_fen ?? event.effective.amountFen,
          merchant:
            patch.merchant !== undefined ? patch.merchant : event.effective.merchant,
        },
        reviewStatus: patch.review_status ?? event.reviewStatus,
      };
      await eventRef.update({
        effective: updated.effective,
        reviewStatus: updated.reviewStatus,
      });
      const revision: EventRevision = {
        id: revisionId,
        eventId,
        actorUid,
        changedAt: now,
        before,
        after: {
          effective: { ...updated.effective },
          reviewStatus: updated.reviewStatus,
          deletedAt: updated.deletedAt,
        },
      };
      await transaction
        .collection(COLLECTIONS.revisions)
        .doc(revision.id)
        .set(revision);
      return updated;
    });
  }

  async deleteEvent(eventId: string, actorUid: string, now: string): Promise<boolean> {
    const found = await this.findEvent(eventId);
    if (!found || found.deletedAt) return false;
    const revisionId = randomUUID();
    return this.db.runTransaction(async (transaction: any) => {
      const eventRef = transaction.collection(COLLECTIONS.events).doc(found.id);
      const event = first<PaymentEventRecord>(await eventRef.get());
      if (!event || event.deletedAt) return false;
      await eventRef.remove();
      const revision: EventRevision = {
        id: revisionId,
        eventId,
        actorUid,
        changedAt: now,
        before: {
          effective: { ...event.effective },
          reviewStatus: event.reviewStatus,
          deletedAt: null,
        },
        after: {
          effective: { ...event.effective },
          reviewStatus: event.reviewStatus,
          deletedAt: now,
        },
      };
      await transaction
        .collection(COLLECTIONS.revisions)
        .doc(revision.id)
        .set(revision);
      return true;
    });
  }

  async listRevisions(eventId: string): Promise<EventRevision[]> {
    const result = await this.db
      .collection(COLLECTIONS.revisions)
      .where({ eventId })
      .orderBy("changedAt", "desc")
      .limit(100)
      .get();
    return result.data ?? [];
  }

  async getSummary(from: string, to: string): Promise<Summary> {
    const events = (await this.loadEvents({ from, to, limit: 100 }))
      .filter((event) => event.reviewStatus !== "ignored");
    const total = (type: PaymentEventUpload["event_type"]) =>
      events
        .filter((event) => event.effective.eventType === type)
        .reduce((sum, event) => sum + event.effective.amountFen, 0);
    const paymentFen = total("payment");
    const refundFen = total("refund");
    return {
      from,
      to,
      paymentFen,
      refundFen,
      incomeFen: total("income"),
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
    await this.db.collection(COLLECTIONS.devices).doc(deviceId).update({
      lastSeenAt: now,
      pendingCount: heartbeat.pending_count,
      listenerEnabled: heartbeat.listener_enabled,
      syncPaused: heartbeat.sync_paused,
      appVersion: heartbeat.app_version,
      parserVersion: heartbeat.parser_version,
      lastErrorCode: heartbeat.last_error_code,
      lastCaptureAt: heartbeat.last_capture_at,
    });
  }
}
