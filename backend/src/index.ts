import cloudbase from "@cloudbase/node-sdk";
import { createApi } from "./api";
import { CloudBaseViewerAuthenticator } from "./cloudbase-auth";
import { CloudBaseStore } from "./cloudbase-store";
import type { ApiRequest } from "./types";

const runtimeEnv = process.env.TCB_ENV ?? process.env.SCF_NAMESPACE;
const app = cloudbase.init(runtimeEnv ? { env: runtimeEnv } : {});
const auth = app.auth();
const api = createApi({
  store: new CloudBaseStore(app.database()),
  viewerAuth: new CloudBaseViewerAuthenticator(
    auth,
    app.database(),
    process.env.ALLOWED_VIEWER_UIDS ?? "",
    process.env.ALLOWED_VIEWER_EMAILS ?? "",
  ),
  pairingPepper: process.env.PAIRING_CODE_PEPPER ?? "",
  allowedOrigin: process.env.ALLOWED_ORIGIN ?? "https://invalid.local",
});

interface CloudFunctionEvent {
  httpMethod?: string;
  path?: string;
  headers?: Record<string, string>;
  queryStringParameters?: Record<string, string | undefined>;
  queryString?: Record<string, string | undefined>;
  body?: string | Record<string, unknown>;
  isBase64Encoded?: boolean;
}

function normalizeEvent(event: CloudFunctionEvent): ApiRequest {
  const headers = Object.fromEntries(
    Object.entries(event.headers ?? {}).map(([key, value]) => [
      key.toLowerCase(),
      String(value),
    ]),
  );
  let rawBody = "";
  if (typeof event.body === "string") {
    rawBody = event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf8")
      : event.body;
  } else if (event.body) {
    rawBody = JSON.stringify(event.body);
  }
  return {
    method: event.httpMethod ?? "GET",
    path: event.path ?? "/",
    headers,
    query: event.queryStringParameters ?? event.queryString ?? {},
    rawBody,
  };
}

export async function main(event: CloudFunctionEvent) {
  const result = await api(normalizeEvent(event));
  return {
    statusCode: result.status,
    headers: result.headers,
    body: result.body,
  };
}
