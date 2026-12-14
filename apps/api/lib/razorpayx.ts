import fs from 'fs';
import path from 'path';

export interface RazorpayXConfig {
  keyId: string;
  keySecret: string;
  accountNumber: string;
}

function readEnvFileValues(): Record<string, string> {
  const candidates = [
    path.resolve(process.cwd(), 'apps/api/.env'),
    path.resolve(process.cwd(), '.env'),
  ];
  const result: Record<string, string> = {};

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const content = fs.readFileSync(filePath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1).trim();
        }
        if (key && val) {
          // Last line in file wins, matching standard .env precedence
          result[key] = val;
        }
      }
      if (result.RAZORPAYX_KEY_ID) break;
    } catch {
      // ignore read errors
    }
  }
  return result;
}

/**
 * Reads RazorpayX credentials live from apps/api/.env (falling back to process.env),
 * with NO hardcoded third-party test credentials.
 */
export function getRazorpayXConfig(): RazorpayXConfig {
  const diskEnv = readEnvFileValues();
  const keyId = (diskEnv.RAZORPAYX_KEY_ID || process.env.RAZORPAYX_KEY_ID || '').trim();
  const keySecret = (diskEnv.RAZORPAYX_KEY_SECRET || process.env.RAZORPAYX_KEY_SECRET || '').trim();
  const accountNumber = (
    diskEnv.RAZORPAYX_ACCOUNT_NUMBER ||
    process.env.RAZORPAYX_ACCOUNT_NUMBER ||
    ''
  ).trim();

  return { keyId, keySecret, accountNumber };
}

export async function callRazorpayX(
  apiPath: string,
  method: string = 'GET',
  body?: any,
  idempotencyKey?: string
): Promise<{ status: number; ok: boolean; data?: any; raw?: string; error?: string }> {
  const { keyId, keySecret } = getRazorpayXConfig();

  if (!keyId || !keySecret) {
    return {
      status: 400,
      ok: false,
      data: {
        error: {
          description:
            'RazorpayX API keys (RAZORPAYX_KEY_ID / RAZORPAYX_KEY_SECRET) are not configured in apps/api/.env.',
        },
      },
    };
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const headers: Record<string, string> = {
    Authorization: `Basic ${auth}`,
    'Content-Type': 'application/json',
  };

  if (idempotencyKey) {
    headers['X-Idempotency-Key'] = idempotencyKey;
  }

  try {
    const res = await fetch(`https://api.razorpay.com${apiPath}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });

    const text = await res.text();
    try {
      return { status: res.status, ok: res.ok, data: JSON.parse(text) };
    } catch {
      return { status: res.status, ok: res.ok, raw: text };
    }
  } catch (err: any) {
    return { status: 500, ok: false, error: err?.message || 'RazorpayX network error' };
  }
}
