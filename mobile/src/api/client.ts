import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

const ACCESS_KEY = 'eduops_access_token';
const REFRESH_KEY = 'eduops_refresh_token';

const memoryStore: Record<string, string> = {};

export async function saveSecureValue(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    memoryStore[key] = value;
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function getSecureValue(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return memoryStore[key] ?? null;
  }
  return SecureStore.getItemAsync(key);
}

export async function deleteSecureValue(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    delete memoryStore[key];
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function tryRefreshSession(): Promise<string | null> {
  const refreshToken = await getSecureValue(REFRESH_KEY);
  if (!refreshToken) return null;

  const res = await fetch(`${API_URL}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });

  if (!res.ok) {
    await deleteSecureValue(ACCESS_KEY);
    await deleteSecureValue(REFRESH_KEY);
    return null;
  }

  const json = await res.json();
  const data = json.data;
  await saveSecureValue(ACCESS_KEY, data.accessToken);
  await saveSecureValue(REFRESH_KEY, data.refreshToken);
  return data.accessToken;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean; idempotencyKey?: string } = {},
): Promise<T> {
  const { skipAuth, idempotencyKey, ...init } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };

  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  if (!skipAuth) {
    const token = await getSecureValue(ACCESS_KEY);
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res = await fetch(`${API_URL}${path}`, { ...init, headers });

  if (res.status === 401 && !skipAuth) {
    const newAccess = await tryRefreshSession();
    if (newAccess) {
      headers.Authorization = `Bearer ${newAccess}`;
      res = await fetch(`${API_URL}${path}`, { ...init, headers });
    }
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      json?.error?.code || 'HTTP_ERROR',
      json?.error?.message || `Request failed (${res.status})`,
    );
  }

  return json.data as T;
}

export const tokenStorageKeys = { ACCESS_KEY, REFRESH_KEY };
