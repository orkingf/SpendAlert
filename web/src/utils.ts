export function formatFen(fen: number): string {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(fen / 100);
}

export function formatDateTime(value: string | null): string {
  if (!value) return "尚无记录";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

export function shanghaiDateParts(now = new Date()): {
  year: string;
  month: string;
  day: string;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return { year: get("year"), month: get("month"), day: get("day") };
}

export function dashboardRanges(now = new Date()) {
  const { year, month, day } = shanghaiDateParts(now);
  const monthNumber = Number(month);
  const nextYear = monthNumber === 12 ? String(Number(year) + 1) : year;
  const nextMonth = String(monthNumber === 12 ? 1 : monthNumber + 1).padStart(2, "0");
  return {
    today: {
      from: new Date(`${year}-${month}-${day}T00:00:00+08:00`).toISOString(),
      to: new Date(`${year}-${month}-${day}T23:59:59.999+08:00`).toISOString(),
    },
    month: {
      from: new Date(`${year}-${month}-01T00:00:00+08:00`).toISOString(),
      to: new Date(`${nextYear}-${nextMonth}-01T00:00:00+08:00`).toISOString(),
    },
  };
}

export function healthState(device: {
  revokedAt: string | null;
  syncPaused: boolean;
  listenerEnabled: boolean | null;
  lastSeenAt: string | null;
}) {
  if (device.revokedAt) return { label: "已撤销", tone: "muted" };
  if (device.syncPaused) return { label: "已暂停", tone: "warning" };
  if (device.listenerEnabled === false) return { label: "监听已关闭", tone: "danger" };
  if (!device.lastSeenAt) return { label: "等待首次同步", tone: "muted" };
  const age = Date.now() - Date.parse(device.lastSeenAt);
  if (age > 45 * 60 * 1000) return { label: "同步可能异常", tone: "warning" };
  return { label: "同步正常", tone: "success" };
}
