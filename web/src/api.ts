import { viewerAccessToken } from "./cloudbase";
import type {
  Device,
  EventFilters,
  EventPatch,
  EventRevision,
  LedgerApi,
  PaymentEvent,
  Summary,
} from "./types";

const apiBase = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (!apiBase) throw new Error("尚未配置 VITE_API_BASE_URL。");
  const token = await viewerAccessToken();
  const response = await fetch(`${apiBase}${path}`, {
    ...options,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...options.headers,
    },
  });
  if (response.status === 204) return undefined as T;
  const payload = (await response.json()) as any;
  if (!response.ok) {
    throw new Error(payload?.error?.message ?? `请求失败（${response.status}）`);
  }
  return payload as T;
}

export class CloudLedgerApi implements LedgerApi {
  async listEvents(filters: EventFilters) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    return apiFetch<{ items: PaymentEvent[]; next_cursor: string | null }>(
      `/api/v1/payment-events?${query}`,
    );
  }

  async getSummary(from: string, to: string) {
    const query = new URLSearchParams({ from, to });
    return apiFetch<Summary>(`/api/v1/summary?${query}`);
  }

  async listDevices() {
    return (await apiFetch<{ items: Device[] }>("/api/v1/devices")).items;
  }

  async createPairingCode() {
    return apiFetch<{ code: string; expires_at: string }>("/api/v1/pairing-codes", {
      method: "POST",
      body: "{}",
    });
  }

  async patchEvent(id: string, patch: EventPatch) {
    return apiFetch<PaymentEvent>(`/api/v1/payment-events/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  async listRevisions(id: string) {
    return (
      await apiFetch<{ items: EventRevision[] }>(
        `/api/v1/payment-events/${id}/revisions`,
      )
    ).items;
  }

  async deleteEvent(id: string) {
    return apiFetch<void>(`/api/v1/payment-events/${id}`, { method: "DELETE" });
  }

  async renameDevice(id: string, name: string) {
    return apiFetch<Device>(`/api/v1/devices/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
  }

  async revokeDevice(id: string) {
    return apiFetch<void>(`/api/v1/devices/${id}/revoke`, {
      method: "POST",
      body: "{}",
    });
  }
}
