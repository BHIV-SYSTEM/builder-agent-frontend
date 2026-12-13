/**
 * Request keys (Idempotency-Key) for document uploads and document jobs (Stage 2 part 1 contract
 * section 13, F3). A key belongs to one request identity (the API address, the scope and the
 * request's content). It is kept, in memory and in `sessionStorage`, until the server answers
 * definitely, so a retry after a lost answer is answered from the server's record instead of
 * being done twice.
 */

const storage = () => {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : undefined;
  } catch {
    return undefined;
  }
};

/** The SHA-256 of some bytes in hex, or null without Web Crypto (an insecure origin). */
export async function sha256Hex(data: BufferSource): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const digest = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * A short, stable name for a text, for request identities: its SHA-256, or without Web Crypto a
 * 53-bit non-cryptographic hash with the length (identities only group retries; they are never a
 * security boundary).
 */
export async function textIdentity(text: string): Promise<string> {
  const digest = await sha256Hex(new TextEncoder().encode(text));
  if (digest) return digest;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)}-${text.length}`;
}

/** A random version-4 UUID; `crypto.randomUUID` exists only on secure origins (HTTPS or localhost). */
export function newRequestKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface RequestTickets {
  /** The kept key of this identity, or a new one (kept from now on). */
  take: (identity: string) => string;
  /** Ends the key of this identity, unless a later request has replaced it meanwhile. */
  drop: (identity: string, key: string) => void;
}

/** One family of request keys, stored under `prefix` + identity. */
export function requestTickets(prefix: string): RequestTickets {
  const tickets = new Map<string, string>();
  return {
    take(identity) {
      const storageKey = prefix + identity;
      let key = tickets.get(storageKey);
      if (!key) {
        try {
          const saved = storage()?.getItem(storageKey);
          if (saved && /^[A-Za-z0-9-]{8,100}$/.test(saved)) key = saved;
        } catch {
          /* unavailable storage still allows the request */
        }
      }
      key ??= newRequestKey();
      tickets.set(storageKey, key);
      try {
        storage()?.setItem(storageKey, key);
      } catch {
        /* memory fallback */
      }
      return key;
    },
    drop(identity, key) {
      const storageKey = prefix + identity;
      if (tickets.get(storageKey) !== key) return;
      tickets.delete(storageKey);
      try {
        storage()?.removeItem(storageKey);
      } catch {
        /* memory fallback */
      }
    },
  };
}
