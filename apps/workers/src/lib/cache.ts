import type { Redis } from "ioredis";

const CACHE_PREFIX = "vox:cache:";
const CACHE_TTL = 3600;

function hashKey(parts: Record<string, string | number | boolean | null | undefined>): string {
  const sorted = Object.entries(parts)
    .filter(([_, v]) => v != null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  let hash = 0;
  for (let i = 0; i < sorted.length; i++) {
    const char = sorted.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

export async function cacheGet<T>(redis: Redis, key: string): Promise<T | null> {
  try {
    const raw = await redis.get(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSet(redis: Redis, key: string, value: unknown, ttl = CACHE_TTL): Promise<void> {
  try {
    await redis.setex(`${CACHE_PREFIX}${key}`, ttl, JSON.stringify(value));
  } catch {
    // silent
  }
}

export function translationCacheKey(text: string, sourceLang: string, targetLang: string): string {
  return `trans:${hashKey({ text: text.slice(0, 200), sourceLang, targetLang })}`;
}

export function ttsCacheKey(text: string, voiceId: string, emotion: string, lang: string): string {
  return `tts:${hashKey({ text: text.slice(0, 200), voiceId, emotion, lang })}`;
}

export function referenceCacheKey(type: string, id?: string): string {
  return `ref:${type}${id ? `:${id}` : ""}`;
}
