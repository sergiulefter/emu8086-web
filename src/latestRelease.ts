/* GPL-3.0-only — see ADDITIONAL_TERMS.md */

const ENDPOINT = 'https://api.github.com/repos/sergiulefter/emu8086-web/releases/latest';
const CACHE_KEY = 'emu8086-web.latestRelease';
const HOUR = 60 * 60 * 1000;

function validTag(tag: unknown): tag is string {
  return typeof tag === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$/.test(tag);
}

async function latestTag(): Promise<string | null> {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
    if (typeof cached?.expires === 'number' && cached.expires > Date.now() &&
        (cached.tag === null || validTag(cached.tag))) {
      return cached.tag;
    }
  } catch {
    // Missing storage permissions or invalid cache. The request can still succeed.
  }

  let tag: string | null = null;
  let ttl = 5 * 60 * 1000;
  try {
    const response = await fetch(ENDPOINT, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      const release = await response.json();
      if (validTag(release?.tag_name) && !release.draft && !release.prerelease) {
        tag = release.tag_name;
        ttl = HOUR;
      }
    } else if (response.status === 403 || response.status === 429 || response.status === 404) {
      const retrySeconds = Number(response.headers.get('Retry-After'));
      ttl = retrySeconds > 0 ? Math.max(HOUR, retrySeconds * 1000) : HOUR;
    }
  } catch {
    // Keep the Releases link available offline and on timeouts.
  }

  try {
    // Cache misses too, so reloading during an outage won't keep hitting GitHub.
    localStorage.setItem(CACHE_KEY, JSON.stringify({ tag, expires: Date.now() + ttl }));
  } catch {
    // The link works even if the browser blocks storage.
  }
  return tag;
}

// Share one request across React Strict Mode mounts and rapid reopenings.
let pending: Promise<string | null> | undefined;

export function getLatestReleaseTag(): Promise<string | null> {
  pending ??= latestTag().finally(() => { pending = undefined; });
  return pending;
}
