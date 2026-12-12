import { delMany, get, setMany } from "idb-keyval";
import type { MfaEntry } from "../types";

const entriesKey = (userId: string) => `monifa:entries:${userId}`;
const clockKey = (userId: string) => `monifa:clock-offset:${userId}`;
const userKey = "monifa:offline-user";

export async function cacheEntries(userId: string, entries: MfaEntry[], clockOffset?: number) {
  const values: [string, unknown][] = [[entriesKey(userId), entries], [userKey, userId]];
  if (clockOffset !== undefined) values.push([clockKey(userId), clockOffset]);
  await setMany(values);
}

export async function loadCachedEntries(userId: string): Promise<MfaEntry[]> {
  return (await get<MfaEntry[]>(entriesKey(userId))) ?? [];
}

export async function loadOfflineUser(): Promise<string | undefined> {
  return get<string>(userKey);
}

export async function loadClockOffset(userId: string) {
  return (await get<number>(clockKey(userId))) ?? 0;
}

export async function clearCache(userId?: string) {
  await delMany(userId ? [entriesKey(userId), clockKey(userId), userKey] : [userKey]);
}

