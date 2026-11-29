import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createVapidJwt, encryptWebPushPayload, sendWebPush } from "../kuro-push-d1.js";

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
}

const encoder = new TextEncoder();

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const base64 = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function makeVapidConfig() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const publicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return {
    pair,
    env: {
      VAPID_PUBLIC_KEY: toBase64Url(publicBytes),
      VAPID_PRIVATE_KEY: privateJwk.d,
      VAPID_SUBJECT: "mailto:admin@kurolab.cc.cd"
    }
  };
}

async function makeSubscription() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const publicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/test-endpoint",
    keys: {
      p256dh: toBase64Url(publicBytes),
      auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16)))
    }
  };
}

test("VAPID JWT uses the push endpoint origin and a verifiable ES256 signature", async () => {
  const { pair, env } = await makeVapidConfig();
  const endpoint = "https://fcm.googleapis.com/fcm/send/test-endpoint";
  const token = await createVapidJwt(endpoint, env, 1_800_000_000_000);
  const [headerPart, payloadPart, signaturePart] = token.split(".");
  const header = JSON.parse(new TextDecoder().decode(fromBase64Url(headerPart)));
  const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadPart)));
  assert.equal(header.alg, "ES256");
  assert.equal(header.typ, "JWT");
  assert.equal(payload.aud, "https://fcm.googleapis.com");
  assert.equal(payload.sub, "mailto:admin@kurolab.cc.cd");
  assert.equal(payload.exp, 1_800_000_000 + 12 * 60 * 60);
  assert.equal(
    await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pair.publicKey,
      fromBase64Url(signaturePart),
      encoder.encode(headerPart + "." + payloadPart)
    ),
    true
  );
});

test("Web Push encryption creates an aes128gcm record with the expected header", async () => {
  const subscription = await makeSubscription();
  const first = await encryptWebPushPayload(subscription, JSON.stringify({ title: "KURO", body: "テスト" }));
  const second = await encryptWebPushPayload(subscription, JSON.stringify({ title: "KURO", body: "テスト" }));
  assert.ok(first instanceof Uint8Array);
  assert.ok(first.length > 16 + 4 + 1 + 65 + 16);
  assert.equal(first[20], 65);
  assert.equal(first[16], 0);
  assert.equal(first[17], 0);
  assert.equal(first[18], 16);
  assert.equal(first[19], 0);
  assert.notDeepEqual(first.slice(0, 16), second.slice(0, 16));
});

test("sendWebPush signs the provider request and sends encrypted binary content", async () => {
  const { pair, env } = await makeVapidConfig();
  const subscription = await makeSubscription();
  let captured = null;
  const status = await sendWebPush(
    subscription,
    JSON.stringify({ title: "KURO", body: "通知テスト", url: "/sns/mobile/" }),
    env,
    async (url, options) => {
      captured = { url: String(url), options };
      return new Response(null, { status: 201 });
    }
  );
  assert.equal(status, 201);
  assert.equal(captured.url, subscription.endpoint);
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.headers["Content-Encoding"], "aes128gcm");
  assert.equal(captured.options.headers.TTL, "86400");
  assert.ok(captured.options.body instanceof Uint8Array);
  const authorization = captured.options.headers.Authorization;
  assert.match(authorization, /^vapid t=/);
  const token = authorization.match(/^vapid t=([^,]+), k=/)[1];
  const [header, payload, signature] = token.split(".");
  assert.equal(
    await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pair.publicKey,
      fromBase64Url(signature),
      encoder.encode(header + "." + payload)
    ),
    true
  );
});

test("Web Push encryption rejects malformed subscription keys", async () => {
  await assert.rejects(
    encryptWebPushPayload({
      keys: { p256dh: "bad", auth: "bad" }
    }, "test"),
    /Invalid base64url|invalid/i
  );
});
