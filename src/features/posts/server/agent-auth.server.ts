import { Buffer } from "node:buffer";
import { createHash, timingSafeEqual } from "node:crypto";
import type { ServerEnv } from "@/lib/env/server.env";

export function verifyAgentToken(token: string, digest?: string) {
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) return false;
  const actual = createHash("sha256").update(token).digest();
  return timingSafeEqual(actual, Buffer.from(digest, "hex"));
}

// RFC 4251 length-prefixed fields in OpenSSH's PROTOCOL.sshsig.
function uint32(value: number) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

function field(value: string | Uint8Array) {
  const data = Buffer.from(value);
  return Buffer.concat([uint32(data.length), data]);
}

export async function verifyAgentSignature(
  config: ServerEnv,
  signature: string,
  timestamp: string,
  requestId: string,
  body: Uint8Array,
) {
  const [kind, encodedKey] =
    config.AGENT_POST_SSH_PUBLIC_KEY?.trim().split(/\s+/) ?? [];
  if (
    kind !== "ssh-ed25519" ||
    !encodedKey ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
  )
    return false;

  const key = Buffer.from(encodedKey, "base64");
  const keyHeader = Buffer.concat([field(kind), uint32(32)]);
  if (
    key.length !== keyHeader.length + 32 ||
    !key.subarray(0, keyHeader.length).equals(keyHeader)
  )
    return false;

  // Accept only the exact SSHSIG v1 envelope for our pinned key, the draft
  // endpoint, an empty reserved field, SHA-512 and a 64-byte Ed25519 signature.
  const magic = Buffer.from("SSHSIG");
  const parameters = Buffer.concat([
    field(config.DOMAIN + "/api/agent/posts"),
    field(""),
    field("sha512"),
  ]);
  const signatureHeader = Buffer.concat([field(kind), uint32(64)]);
  const header = Buffer.concat([
    magic,
    uint32(1),
    field(key),
    parameters,
    uint32(signatureHeader.length + 64),
    signatureHeader,
  ]);
  const blob = Buffer.from(signature, "base64");
  if (
    blob.length !== header.length + 64 ||
    !blob.subarray(0, header.length).equals(header)
  )
    return false;

  const hash = createHash("sha512")
    .update(timestamp + "\n" + requestId + "\n")
    .update(body)
    .digest();
  const publicKey = await crypto.subtle.importKey(
    "raw",
    key.subarray(keyHeader.length),
    "Ed25519",
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "Ed25519",
    publicKey,
    blob.subarray(header.length),
    Buffer.concat([magic, parameters, field(hash)]),
  );
}
