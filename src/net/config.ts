export interface GameHubConfig {
  readonly serverUrl: string;
  readonly appId: string;
  readonly appKey: string;
  readonly access: boolean;
}

export const DEFAULT_GAMEHUB_URL = 'https://games.futuremagic.de';
export const DEFAULT_GAMEHUB_APP = 'glow';
export const DEFAULT_GAMEHUB_KEY = 'ghk_glow_5qO538EwyJ1AogHCdt3QHv4jboUtKldd';
export const CALLSIGN_STORAGE_KEY = 'glow.callsign.v1';
export const MAX_CALLSIGN_LENGTH = 24;

const ROOM_CODE_PATTERN = /^[A-Za-z0-9]{4,12}$/;
const DEFAULT_CALLSIGN_PREFIX = 'GRID-PILOT-';

type EnvRecord = Record<string, string | boolean | undefined>;

function readViteEnv(): EnvRecord {
  try {
    const meta = import.meta as unknown as { env?: EnvRecord };
    return meta.env ?? {};
  } catch {
    return {};
  }
}

function readEnvString(env: EnvRecord, key: string): string {
  const raw = env[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Reads GameHub connection configuration from Vite env vars with safe defaults
 * in Node/Vitest environments where `import.meta.env` may be empty or absent.
 * Passing `VITE_GAMEHUB_KEY=""` explicitly disables multiplayer (forces offline mode).
 */
export function readGameHubConfig(envOverride?: EnvRecord): GameHubConfig {
  const env = envOverride ?? readViteEnv();
  const serverUrl = readEnvString(env, 'VITE_GAMEHUB_URL') || DEFAULT_GAMEHUB_URL;
  const appId = readEnvString(env, 'VITE_GAMEHUB_APP') || DEFAULT_GAMEHUB_APP;
  const rawKey = env['VITE_GAMEHUB_KEY'];
  const appKey = typeof rawKey === 'string' ? rawKey.trim() : DEFAULT_GAMEHUB_KEY;
  const accessRaw = env['VITE_GAMEHUB_ACCESS'];
  const access = accessRaw === true || (typeof accessRaw === 'string' && accessRaw.trim().toLowerCase() === 'true');

  return Object.freeze({
    serverUrl,
    appId,
    appKey,
    access,
  });
}

/** Returns true when GameHub auth credentials (`appKey` or Cloudflare `access`) are configured. */
export function isMultiplayerConfigured(cfg: GameHubConfig): boolean {
  return Boolean(cfg.appKey || cfg.access);
}

/**
 * Parses a `?room=XXXXXX` query parameter (case-insensitive, 4–12 alphanumeric chars)
 * and returns the uppercased room code, or `null` if absent/invalid.
 */
export function parseRoomCodeFromSearch(search: string): string | null {
  if (!search) return null;
  const trimmed = search.trim();
  if (!trimmed) return null;
  const query = trimmed.startsWith('?') ? trimmed.slice(1) : trimmed;
  const params = new URLSearchParams(query);

  let rawCode: string | null = null;
  for (const [key, value] of params.entries()) {
    if (key.toLowerCase() === 'room') {
      rawCode = value.trim();
      break;
    }
  }
  if (!rawCode || !ROOM_CODE_PATTERN.test(rawCode)) {
    return null;
  }
  return rawCode.toUpperCase();
}

/** Normalizes a manually entered room code (uppercase 4–12 alnum) or returns `null` if invalid. */
export function normalizeRoomCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase();
  return ROOM_CODE_PATTERN.test(cleaned) ? cleaned : null;
}

/** Builds a shareable invite URL containing `?room=<CODE>` while preserving existing query params. */
export function buildInviteUrl(baseHref: string, roomCode: string): string {
  const code = normalizeRoomCode(roomCode) ?? roomCode.trim().toUpperCase();
  try {
    const url = new URL(baseHref);
    if (code) {
      url.searchParams.set('room', code);
    }
    return url.toString();
  } catch {
    const cleanBase = baseHref.split('#')[0] ?? baseHref;
    const [pathPart = '', queryPart = ''] = cleanBase.split('?');
    const params = new URLSearchParams(queryPart);
    if (code) {
      params.set('room', code);
    }
    const qs = params.toString();
    return qs ? `${pathPart}?${qs}` : pathPart;
  }
}

/**
 * Produces a deterministic 4-character hex-like pilot suffix (`GRID-PILOT-XXXX`)
 * from an integer seed using a lightweight Murmur/xorshift mix.
 */
export function generateDefaultCallsign(seed = 0x51a7): string {
  let x = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  const suffix = (x & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return `${DEFAULT_CALLSIGN_PREFIX}${suffix}`;
}

/** Sanitizes a pilot callsign to safe printable characters and max 24 characters. */
export function sanitizeCallsign(raw: string): string {
  const cleaned = raw
    .replace(/[^A-Za-z0-9 _.-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CALLSIGN_LENGTH)
    .trim();
  return cleaned;
}

function getStorageSafe(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as unknown as { localStorage?: Storage }).localStorage ?? null;
    }
  } catch {
    // Ignore restricted/private storage access errors
  }
  return null;
}

/** Loads the persisted pilot callsign from `localStorage['glow.callsign.v1']`, or a deterministic default. */
export function loadCallsign(defaultSeed?: number): string {
  const fallback = generateDefaultCallsign(defaultSeed);
  const storage = getStorageSafe();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(CALLSIGN_STORAGE_KEY);
    if (!raw) return fallback;
    const sanitized = sanitizeCallsign(raw);
    return sanitized || fallback;
  } catch {
    return fallback;
  }
}

/** Sanitizes and persists a pilot callsign into `localStorage['glow.callsign.v1']`. */
export function saveCallsign(name: string, defaultSeed?: number): string {
  const sanitized = sanitizeCallsign(name) || generateDefaultCallsign(defaultSeed);
  const storage = getStorageSafe();
  if (storage) {
    try {
      storage.setItem(CALLSIGN_STORAGE_KEY, sanitized);
    } catch {
      // Ignore quota/privacy storage errors cleanly
    }
  }
  return sanitized;
}
