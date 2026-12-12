import '../polyfills';
import { Platform, Alert } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { router } from 'expo-router';
import { KandyApiClient, TokenStorage } from '@kandy-cabs/shared';
import Constants from 'expo-constants';

const SECURE_TOKEN_KEY = 'kandy_driver_token_v1';

// Persistent Hardware-Backed Token Storage for Driver Mobile App
class MobileTokenStorage implements TokenStorage {
  private memoryToken: string | null = null;

  async getToken(): Promise<string | null> {
    if (this.memoryToken) {
      return this.memoryToken;
    }
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.localStorage) {
          this.memoryToken = localStorage.getItem(SECURE_TOKEN_KEY);
        }
      } else {
        const stored = await SecureStore.getItemAsync(SECURE_TOKEN_KEY);
        this.memoryToken = stored;
      }
      return this.memoryToken;
    } catch (err) {
      console.warn('[TokenStorage] Failed to retrieve token from SecureStore:', err);
      return this.memoryToken;
    }
  }

  async setToken(token: string): Promise<void> {
    this.memoryToken = token;
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.localStorage) {
          localStorage.setItem(SECURE_TOKEN_KEY, token);
        }
      } else {
        await SecureStore.setItemAsync(SECURE_TOKEN_KEY, token);
      }
    } catch (err) {
      console.warn('[TokenStorage] Failed to persist token to SecureStore:', err);
    }
  }

  async removeToken(): Promise<void> {
    this.memoryToken = null;
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.localStorage) {
          localStorage.removeItem(SECURE_TOKEN_KEY);
        }
      } else {
        await SecureStore.deleteItemAsync(SECURE_TOKEN_KEY);
      }
    } catch (err) {
      console.warn('[TokenStorage] Failed to remove token from SecureStore:', err);
    }
  }
}

export const driverTokenStorage = new MobileTokenStorage();

const SECURE_API_URL_KEY = 'kandy_driver_api_url_v2';
export const PROD_API_URL = 'https://api.kandycabs.com';
export const DEFAULT_DEV_PORT = '3001';
export const DEFAULT_LAN_HOST = '192.168.1.3';
export const DEFAULT_EMULATOR_HOST = '10.0.2.2';
export const DEFAULT_LOCAL_URL = 'http://127.0.0.1:3001';

export function resolveDefaultApiUrl(): string {
  // 1. Respect explicit EXPO_PUBLIC_API_URL (e.g. https://api.kandycabs.com) in both Expo Go & APK builds
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && envUrl.startsWith('https://')) {
    return envUrl.replace(/\/+$/, '');
  }

  const isPhysicalPhone =
    Constants.isDevice ||
    (Platform.OS === 'android' &&
      Platform.constants?.Brand !== 'google' &&
      !Platform.constants?.Model?.toLowerCase().includes('sdk') &&
      !Platform.constants?.Model?.toLowerCase().includes('emulator'));

  // On Android Emulator with no HTTPS env URL, connect to host PC's local API via 10.0.2.2:3001
  if (Platform.OS === 'android' && !isPhysicalPhone) {
    return `http://${DEFAULT_EMULATOR_HOST}:3001`;
  }

  if (!__DEV__) {
    return PROD_API_URL;
  }

  // 1. In Expo dev client / Expo Go, dynamically detect the host machine IP
  const hostUri = Constants.expoConfig?.hostUri || (Constants as any)?.manifest?.debuggerHost || (Constants as any)?.expoGoConfig?.debuggerHost;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host && host !== '127.0.0.1' && host !== 'localhost') {
      return `http://${host}:3001`;
    }
  }

  // 2. EXPO_PUBLIC_API_URL from environment
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl.replace(/\/+$/, '');
  }

  // 3. Fallback for physical device
  return `http://${DEFAULT_LAN_HOST}:3001`;
}

export const DEFAULT_LAN_URL = resolveDefaultApiUrl();
export const DEFAULT_PROD_URL = PROD_API_URL;

let activeBaseUrl: string = resolveDefaultApiUrl();

// Hydrate saved custom API URL asynchronously
SecureStore.getItemAsync(SECURE_API_URL_KEY)
  .then((stored) => {
    // Purge outdated dead tunnels / Railway URLs from SecureStore
    if (stored && (stored.includes('trycloudflare.com') || stored.includes('railway.app') || stored.includes('192.168.1.'))) {
      SecureStore.deleteItemAsync(SECURE_API_URL_KEY).catch(() => {});
      stored = null;
    }
    if (stored && stored.startsWith('http')) {
      activeBaseUrl = stored.replace(/\/+$/, '');
    } else {
      activeBaseUrl = resolveDefaultApiUrl();
    }
    console.log('[driverApiClient] Active API Base URL:', activeBaseUrl);
  })
  .catch(() => {});

// Clean up any old key from previous versions
SecureStore.deleteItemAsync('kandy_driver_api_url_v1').catch(() => {});

export function getDynamicBaseUrl(): string {
  return activeBaseUrl;
}

export async function setCustomApiUrl(url: string): Promise<string> {
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
    throw new Error('Server URL must start with http:// or https://');
  }
  activeBaseUrl = clean;
  try {
    await SecureStore.setItemAsync(SECURE_API_URL_KEY, clean);
  } catch (_) {}
  return activeBaseUrl;
}

export async function resetApiUrlToLan(): Promise<string> {
  activeBaseUrl = DEFAULT_LAN_URL;
  try {
    await SecureStore.setItemAsync(SECURE_API_URL_KEY, DEFAULT_LAN_URL);
  } catch (_) {}
  return DEFAULT_LAN_URL;
}

let hasShownDriverSessionAlert = false;
export function handleDriverSessionTerminated(message?: string) {
  driverTokenStorage.removeToken();
  SecureStore.deleteItemAsync('kandy_cached_driver').catch(() => {});
  SecureStore.deleteItemAsync('kandy_cached_vehicles').catch(() => {});
  SecureStore.deleteItemAsync('kandy_cached_documents').catch(() => {});
  try {
    router.replace('/login');
  } catch {}
  if (!hasShownDriverSessionAlert) {
    hasShownDriverSessionAlert = true;
    const msg =
      message ||
      'You have been logged out because this driver account was logged into another device. Please log in again with OTP.';
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(msg);
      hasShownDriverSessionAlert = false;
    } else {
      Alert.alert(
        'Logged Out',
        msg,
        [
          {
            text: 'OK',
            onPress: () => {
              hasShownDriverSessionAlert = false;
              try {
                router.replace('/login');
              } catch {}
            },
          },
        ],
        { cancelable: false }
      );
    }
  }
}

class ResilientDriverApiClient extends KandyApiClient {
  async fetch<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const current = this.getBaseUrl();
    const isLocal = current.includes('192.168.') || current.includes('10.0.') || current.includes('localhost') || current.includes('127.0.0.1');
    const existingHeaders =
      options.headers && typeof options.headers === 'object' && !(options.headers instanceof Headers)
        ? (options.headers as Record<string, string>)
        : {};
    const reqOptions = {
      timeoutMs: isLocal ? 15000 : 25000,
      ...options,
      headers: {
        ...existingHeaders,
        'x-kandy-app': 'driver',
      },
    } as RequestInit;

    try {
      return await super.fetch<T>(endpoint, reqOptions);
    } catch (err: any) {
      const isAuthEndpoint =
        endpoint.includes('/api/auth/send-otp') ||
        endpoint.includes('/api/auth/verify-otp') ||
        endpoint.includes('/api/auth/logout');
      const isTerminated =
        err?.code === 'SESSION_TERMINATED' ||
        err?.message?.includes('logged out because this account was logged into another device') ||
        err?.message?.includes('logged into another device');

      if (!isAuthEndpoint && isTerminated) {
        handleDriverSessionTerminated(err?.message);
        throw err;
      }

      if (!isAuthEndpoint && err?.status === 401) {
        const hadToken = await driverTokenStorage.getToken().catch(() => null);
        if (hadToken) {
          handleDriverSessionTerminated(
            'You have been logged out because this driver account was logged into another device. Please log in again with OTP.'
          );
        }
        throw err;
      }

      // If local LAN server timed out on emulator, try 10.0.2.2 / 127.0.0.1 first in __DEV__, then production
      if (isLocal) {
        if (__DEV__ && !current.includes('10.0.2.2') && !current.includes('127.0.0.1')) {
          const emuUrl = `http://${DEFAULT_EMULATOR_HOST}:3001${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
          try {
            const res = await super.fetch<T>(emuUrl, { timeoutMs: 5000, ...options } as any);
            activeBaseUrl = `http://${DEFAULT_EMULATOR_HOST}:3001`;
            return res;
          } catch (_) {
            // Try adb-reversed localhost next
            const localUrl = `${DEFAULT_LOCAL_URL}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
            try {
              const res = await super.fetch<T>(localUrl, { timeoutMs: 5000, ...options } as any);
              activeBaseUrl = DEFAULT_LOCAL_URL;
              return res;
            } catch (_) {
            }
          }
        }
        console.warn(`[driverApiClient] Primary local API (${current}) failed, trying fallback to ${PROD_API_URL}...`);
        const fallbackUrl = `${PROD_API_URL}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
        try {
          const res = await super.fetch<T>(fallbackUrl, { timeoutMs: 25000, ...options } as any);
          activeBaseUrl = PROD_API_URL;
          return res;
        } catch (_) {
          throw err;
        }
      } else if (current.includes('vercel.app')) {
        // If production fails, try local LAN as fallback if available
        const localLanUrl = `http://${DEFAULT_LAN_HOST}:3001`;
        const fallbackUrl = `${localLanUrl}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
        try {
          const res = await super.fetch<T>(fallbackUrl, { ...options, timeoutMs: 3000 } as any);
          activeBaseUrl = localLanUrl;
          return res;
        } catch (_) {
          throw err;
        }
      }
      throw err;
    }
  }
}

export const driverApiClient = new ResilientDriverApiClient({
  baseUrl: getDynamicBaseUrl,
  tokenStorage: driverTokenStorage,
});
