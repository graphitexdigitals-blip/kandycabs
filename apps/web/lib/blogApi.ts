function sanitizeApiUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  // Auto-correct legacy .in domain if still cached in PM2/env
  return trimmed.replace(/api\.kandycabs\.in/gi, 'api.kandycabs.com');
}

export function getBlogApiCandidates(): string[] {
  const candidates: string[] = [];
  const pushUnique = (u: string | null) => {
    if (u && !candidates.includes(u)) candidates.push(u);
  };

  pushUnique(sanitizeApiUrl(process.env.API_URL));
  pushUnique(sanitizeApiUrl(process.env.NEXT_PUBLIC_API_URL));

  if (process.env.NODE_ENV === 'production') {
    pushUnique('https://api.kandycabs.com');
  } else {
    pushUnique('http://localhost:3001');
    pushUnique('https://api.kandycabs.com');
  }

  return candidates;
}

export async function fetchBlogJson<T = any>(
  path: string,
  init?: RequestInit & { next?: { revalidate?: number } }
): Promise<T | null> {
  const candidates = getBlogApiCandidates();
  for (const base of candidates) {
    try {
      const res = await fetch(`${base}${path}`, init);
      if (res.ok) {
        return (await res.json()) as T;
      }
    } catch (err) {
      console.error(`Blog API fetch failed for ${base}${path}:`, err);
    }
  }
  return null;
}
