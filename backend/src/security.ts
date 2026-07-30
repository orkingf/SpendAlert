import {
  createHash,
  createPublicKey,
  randomInt,
  timingSafeEqual,
  verify,
} from "node:crypto";
import { ApiError } from "./errors";
import type { ApiRequest, DeviceRecord } from "./types";

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function pairingCodeHash(code: string, pepper: string): string {
  if (!pepper) {
    throw new Error("PAIRING_CODE_PEPPER is required.");
  }
  return sha256(`${pepper}:${code}`);
}

export function generatePairingCode(): string {
  return randomInt(0, 100_000_000).toString().padStart(8, "0");
}

export function validateP256PublicKey(publicKeyPem: string): void {
  try {
    const key = createPublicKey(publicKeyPem);
    const details = key.asymmetricKeyDetails;
    if (key.asymmetricKeyType !== "ec" || details?.namedCurve !== "prime256v1") {
      throw new Error("not P-256");
    }
  } catch {
    throw new ApiError(400, "invalid_public_key", "设备公钥必须为 P-256 SPKI PEM。");
  }
}

export interface SignatureStore {
  getDevice(id: string): Promise<DeviceRecord | null>;
  reserveNonce(deviceId: string, nonceHash: string, expiresAt: string): Promise<boolean>;
}

function header(headers: Record<string, string>, name: string): string {
  const value = headers[name.toLowerCase()];
  if (!value) {
    throw new ApiError(401, "missing_signature", `缺少 ${name}。`);
  }
  return value;
}

export async function authenticateDevice(
  request: ApiRequest,
  store: SignatureStore,
  now: Date,
): Promise<DeviceRecord> {
  const deviceId = header(request.headers, "x-device-id");
  const timestamp = header(request.headers, "x-timestamp");
  const nonce = header(request.headers, "x-nonce");
  const claimedBodyHash = header(request.headers, "x-body-sha256").toLowerCase();
  const signature = header(request.headers, "x-signature");

  if (!/^\d{10}$/.test(timestamp)) {
    throw new ApiError(401, "invalid_timestamp", "签名时间戳无效。");
  }
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce)) {
    throw new ApiError(401, "invalid_nonce", "签名随机数无效。");
  }
  if (!/^[a-f0-9]{64}$/.test(claimedBodyHash)) {
    throw new ApiError(401, "invalid_body_hash", "正文摘要无效。");
  }

  const bodyHash = sha256(request.rawBody);
  if (
    !timingSafeEqual(
      Buffer.from(bodyHash, "hex"),
      Buffer.from(claimedBodyHash, "hex"),
    )
  ) {
    throw new ApiError(401, "body_hash_mismatch", "正文摘要不匹配。");
  }

  const requestTime = Number(timestamp) * 1000;
  if (Math.abs(now.getTime() - requestTime) > 5 * 60 * 1000) {
    throw new ApiError(401, "signature_expired", "签名时间超出五分钟窗口。");
  }

  const device = await store.getDevice(deviceId);
  if (!device || device.revokedAt) {
    throw new ApiError(401, "device_revoked", "设备不存在或已撤销。");
  }

  const canonical = [
    request.method.toUpperCase(),
    request.path,
    timestamp,
    nonce,
    claimedBodyHash,
  ].join("\n");
  let signatureBytes: Buffer;
  try {
    signatureBytes = Buffer.from(signature, "base64");
  } catch {
    throw new ApiError(401, "invalid_signature", "设备签名格式无效。");
  }
  const valid = verify(
    "sha256",
    Buffer.from(canonical, "utf8"),
    createPublicKey(device.publicKeyPem),
    signatureBytes,
  );
  if (!valid) {
    throw new ApiError(401, "invalid_signature", "设备签名校验失败。");
  }

  const nonceHash = sha256(`${deviceId}:${nonce}`);
  const reserved = await store.reserveNonce(
    deviceId,
    nonceHash,
    new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
  );
  if (!reserved) {
    throw new ApiError(409, "replayed_request", "检测到重复请求。");
  }
  return device;
}
