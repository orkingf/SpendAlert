import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { ApiError } from "../src/errors";
import { validateP256PublicKey } from "../src/security";

test("only P-256 public keys are accepted", () => {
  const p256 = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  assert.doesNotThrow(() =>
    validateP256PublicKey(
      p256.publicKey.export({ type: "spki", format: "pem" }) as string,
    ),
  );

  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  assert.throws(
    () =>
      validateP256PublicKey(
        rsa.publicKey.export({ type: "spki", format: "pem" }) as string,
      ),
    (error: unknown) =>
      error instanceof ApiError && error.code === "invalid_public_key",
  );
});
