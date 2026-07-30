import assert from "node:assert/strict";
import test from "node:test";
import { CloudBaseViewerAuthenticator } from "../src/cloudbase-auth";
import type { ApiRequest } from "../src/types";

function request(): ApiRequest {
  return {
    method: "GET",
    path: "/api/v1/devices",
    headers: { authorization: "Bearer gateway-verified-token" },
    query: {},
    rawBody: "",
  };
}

function database(member: unknown) {
  return {
    collection() {
      return {
        doc() {
          return {
            async get() {
              return { data: member ? [member] : [] };
            },
          };
        },
      };
    },
  };
}

test("CloudBase viewer auth requires gateway identity, allowlist and active member", async () => {
  const auth = {
    getUserInfo: () => ({ uid: "viewer-uid" }),
    getEndUserInfo: async () => ({ userInfo: { email: "b@example.com" } }),
  };
  const verifier = new CloudBaseViewerAuthenticator(
    auth,
    database({
      uid: "viewer-uid",
      email: "b@example.com",
      active: true,
    }),
    "viewer-uid",
    "b@example.com",
  );
  assert.deepEqual(await verifier.authenticate(request()), {
    uid: "viewer-uid",
    email: "b@example.com",
  });
});

test("CloudBase viewer auth rejects users without an active member record", async () => {
  const auth = {
    getUserInfo: () => ({ uid: "viewer-uid" }),
    getEndUserInfo: async () => ({ userInfo: { email: "b@example.com" } }),
  };
  const verifier = new CloudBaseViewerAuthenticator(
    auth,
    database(null),
    "viewer-uid",
    "b@example.com",
  );
  assert.equal(await verifier.authenticate(request()), null);
});
