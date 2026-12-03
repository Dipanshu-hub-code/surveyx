"use client";

export interface OfflineSurveyPayload {
  surveyUid: string;
  campaignId: string;
  surveyAreaId: string;
  villageOrWard: string;
  ageRange: string;
  gender: string;
  occupation: string;
  educationLevel?: string;
  householdBand?: string;
  votingLikelihood: string;
  preferredParty: string;
  previousParty?: string;
  localIssues: string[];
  feedback?: string;
  customAnswers?: Record<string, string>;
  surveyorConsent: true;
  respondentConsent: true;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  collectedAt: string;
}

const STORAGE_KEY = "pb_survey_encrypted_queue_v1";
const DEVICE_SECRET_KEY = "pb_survey_device_key_v1";

async function getAesKey(): Promise<CryptoKey> {
  let rawHex = localStorage.getItem(DEVICE_SECRET_KEY);
  if (!rawHex) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    rawHex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    localStorage.setItem(DEVICE_SECRET_KEY, rawHex);
  }
  const keyBytes = new Uint8Array(
    rawHex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16))
  );
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

async function encryptQueue(items: OfflineSurveyPayload[]): Promise<string> {
  const key = await getAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(items));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const toB64 = (buf: ArrayBuffer | Uint8Array) =>
    btoa(String.fromCharCode(...new Uint8Array(buf)));
  return `${toB64(iv)}:${toB64(cipher)}`;
}

async function decryptQueue(blob: string): Promise<OfflineSurveyPayload[]> {
  if (!blob || !blob.includes(":")) return [];
  const [ivB64, dataB64] = blob.split(":");
  const fromB64 = (s: string) =>
    Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const key = await getAesKey();
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(ivB64) },
    key,
    fromB64(dataB64)
  );
  return JSON.parse(new TextDecoder().decode(plain)) as OfflineSurveyPayload[];
}

export async function getOfflineQueue(): Promise<OfflineSurveyPayload[]> {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    return await decryptQueue(raw);
  } catch {
    return [];
  }
}

export async function enqueueOfflineSurvey(item: OfflineSurveyPayload): Promise<number> {
  const current = await getOfflineQueue();
  const updated = [...current, item];
  const encrypted = await encryptQueue(updated);
  localStorage.setItem(STORAGE_KEY, encrypted);
  return updated.length;
}

export async function removeSyncedSurveys(syncedUids: string[]): Promise<number> {
  const current = await getOfflineQueue();
  const remaining = current.filter((i) => !syncedUids.includes(i.surveyUid));
  if (remaining.length === 0) {
    localStorage.removeItem(STORAGE_KEY);
  } else {
    localStorage.setItem(STORAGE_KEY, await encryptQueue(remaining));
  }
  return remaining.length;
}

export interface OfflineRoutePoint {
  pointUid: string;
  assignmentId?: string;
  surveyAreaId?: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  speedMps?: number | null;
  recordedAt: string;
}

const ROUTE_STORAGE_KEY = "pb_survey_route_queue_v1";

async function encryptGeneric<T>(items: T[]): Promise<string> {
  const key = await getAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(items));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const toB64 = (buf: ArrayBuffer | Uint8Array) =>
    btoa(String.fromCharCode(...new Uint8Array(buf)));
  return `${toB64(iv)}:${toB64(cipher)}`;
}

async function decryptGeneric<T>(blob: string): Promise<T[]> {
  if (!blob || !blob.includes(":")) return [];
  const [ivB64, dataB64] = blob.split(":");
  const fromB64 = (s: string) =>
    Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const key = await getAesKey();
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(ivB64) },
    key,
    fromB64(dataB64)
  );
  return JSON.parse(new TextDecoder().decode(plain)) as T[];
}

export async function getOfflineRouteQueue(): Promise<OfflineRoutePoint[]> {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem(ROUTE_STORAGE_KEY);
  if (!raw) return [];
  try {
    return await decryptGeneric<OfflineRoutePoint>(raw);
  } catch {
    return [];
  }
}

export async function enqueueOfflineRoutePoint(point: OfflineRoutePoint): Promise<number> {
  const current = await getOfflineRouteQueue();
  const updated = [...current, point].slice(-500);
  localStorage.setItem(ROUTE_STORAGE_KEY, await encryptGeneric(updated));
  return updated.length;
}

export async function removeSyncedRoutePoints(syncedUids: string[]): Promise<number> {
  const current = await getOfflineRouteQueue();
  const remaining = current.filter((p) => !syncedUids.includes(p.pointUid));
  if (remaining.length === 0) {
    localStorage.removeItem(ROUTE_STORAGE_KEY);
  } else {
    localStorage.setItem(ROUTE_STORAGE_KEY, await encryptGeneric(remaining));
  }
  return remaining.length;
}
