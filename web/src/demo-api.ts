import type {
  Device,
  EventFilters,
  EventPatch,
  EventRevision,
  LedgerApi,
  PaymentEvent,
  Summary,
} from "./types";

const now = Date.now();

const demoDevices: Device[] = [
  {
    id: "4d4af1dc-705c-4c96-9488-e4d56a14ec7f",
    name: "A 的 OPPO Find X",
    createdAt: new Date(now - 15 * 86400000).toISOString(),
    revokedAt: null,
    lastSeenAt: new Date(now - 4 * 60000).toISOString(),
    pendingCount: 0,
    listenerEnabled: true,
    syncPaused: false,
    appVersion: "0.1.0",
    parserVersion: "rules-1",
    lastErrorCode: null,
    lastCaptureAt: new Date(now - 38 * 60000).toISOString(),
  },
];

const demoEvents: PaymentEvent[] = [
  {
    id: "1",
    eventId: "0198f123-4567-7abc-8def-0123456789ab",
    deviceId: demoDevices[0]!.id,
    platform: "alipay",
    currency: "CNY",
    occurredAt: new Date(now - 38 * 60000).toISOString(),
    receivedAt: new Date(now - 36 * 60000).toISOString(),
    confidence: "high",
    parserVersion: "rules-1",
    captured: { eventType: "payment", amountFen: 2850, merchant: "全家便利店" },
    effective: { eventType: "payment", amountFen: 2850, merchant: "全家便利店" },
    reviewStatus: "confirmed",
    possibleDuplicate: false,
  },
  {
    id: "2",
    eventId: "0198f124-4567-7abc-8def-0123456789ab",
    deviceId: demoDevices[0]!.id,
    platform: "wechat",
    currency: "CNY",
    occurredAt: new Date(now - 4 * 3600000).toISOString(),
    receivedAt: new Date(now - 4 * 3600000 + 72000).toISOString(),
    confidence: "low",
    parserVersion: "rules-1",
    captured: { eventType: "payment", amountFen: 1680, merchant: null },
    effective: { eventType: "payment", amountFen: 1680, merchant: null },
    reviewStatus: "unreviewed",
    possibleDuplicate: false,
  },
  {
    id: "3",
    eventId: "0198f125-4567-7abc-8def-0123456789ab",
    deviceId: demoDevices[0]!.id,
    platform: "alipay",
    currency: "CNY",
    occurredAt: new Date(now - 86400000).toISOString(),
    receivedAt: new Date(now - 86300000).toISOString(),
    confidence: "high",
    parserVersion: "rules-1",
    captured: { eventType: "refund", amountFen: 990, merchant: "滴滴出行" },
    effective: { eventType: "refund", amountFen: 990, merchant: "滴滴出行" },
    reviewStatus: "confirmed",
    possibleDuplicate: false,
  },
  {
    id: "4",
    eventId: "0198f126-4567-7abc-8def-0123456789ab",
    deviceId: demoDevices[0]!.id,
    platform: "wechat",
    currency: "CNY",
    occurredAt: new Date(now - 2 * 86400000).toISOString(),
    receivedAt: new Date(now - 2 * 86400000 + 80000).toISOString(),
    confidence: "medium",
    parserVersion: "rules-1",
    captured: { eventType: "income", amountFen: 5200, merchant: "微信收款" },
    effective: { eventType: "income", amountFen: 5200, merchant: "微信收款" },
    reviewStatus: "confirmed",
    possibleDuplicate: true,
  },
];

export class DemoLedgerApi implements LedgerApi {
  private events = structuredClone(demoEvents);
  private devices = structuredClone(demoDevices);
  private revisions: EventRevision[] = [];

  async listEvents(filters: EventFilters) {
    let items = [...this.events];
    if (filters.from) items = items.filter((item) => item.occurredAt >= filters.from!);
    if (filters.to) items = items.filter((item) => item.occurredAt < filters.to!);
    if (filters.platform) items = items.filter((item) => item.platform === filters.platform);
    if (filters.event_type) {
      items = items.filter((item) => item.effective.eventType === filters.event_type);
    }
    if (filters.review_status) {
      items = items.filter((item) => item.reviewStatus === filters.review_status);
    }
    if (filters.device_id) {
      items = items.filter((item) => item.deviceId === filters.device_id);
    }
    return { items, next_cursor: null };
  }

  async getSummary(from: string, to: string): Promise<Summary> {
    const events = this.events.filter(
      (item) =>
        item.occurredAt >= from &&
        item.occurredAt < to &&
        item.reviewStatus !== "ignored",
    );
    const total = (type: string) =>
      events
        .filter((item) => item.effective.eventType === type)
        .reduce((sum, item) => sum + item.effective.amountFen, 0);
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
      unreviewedCount: events.filter((item) => item.reviewStatus === "unreviewed")
        .length,
    };
  }

  async listDevices() {
    return structuredClone(this.devices);
  }

  async createPairingCode() {
    return {
      code: "4826 1935".replace(" ", ""),
      expires_at: new Date(Date.now() + 10 * 60000).toISOString(),
    };
  }

  async patchEvent(id: string, patch: EventPatch) {
    const event = this.events.find((item) => item.eventId === id);
    if (!event) throw new Error("记录不存在。");
    const before = {
      effective: structuredClone(event.effective),
      reviewStatus: event.reviewStatus,
      deletedAt: null,
    };
    if (patch.amount_fen !== undefined) event.effective.amountFen = patch.amount_fen;
    if (patch.merchant !== undefined) event.effective.merchant = patch.merchant;
    if (patch.event_type !== undefined) event.effective.eventType = patch.event_type;
    if (patch.review_status !== undefined) event.reviewStatus = patch.review_status;
    this.revisions.unshift({
      id: crypto.randomUUID(),
      eventId: event.eventId,
      actorUid: "demo-viewer",
      changedAt: new Date().toISOString(),
      before,
      after: {
        effective: structuredClone(event.effective),
        reviewStatus: event.reviewStatus,
        deletedAt: null,
      },
    });
    return structuredClone(event);
  }

  async listRevisions(id: string) {
    return structuredClone(
      this.revisions.filter((revision) => revision.eventId === id),
    );
  }

  async deleteEvent(id: string) {
    this.events = this.events.filter((item) => item.eventId !== id);
  }

  async renameDevice(id: string, name: string) {
    const device = this.devices.find((item) => item.id === id);
    if (!device) throw new Error("设备不存在。");
    device.name = name;
    return structuredClone(device);
  }

  async revokeDevice(id: string) {
    const device = this.devices.find((item) => item.id === id);
    if (device) device.revokedAt = new Date().toISOString();
  }
}
