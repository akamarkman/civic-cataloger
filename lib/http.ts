const USER_AGENT = "civic-cataloger/0.1 (open data catalog tool)";

export class UpstreamError extends Error {
  constructor(
    message: string,
    public readonly url: string,
    public readonly status: number | null,
  ) {
    super(message);
  }
}

export async function fetchJson<T = unknown>(
  url: string,
  init: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 20000);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...init.headers },
      signal: controller.signal,
    });
  } catch (error) {
    throw new UpstreamError(`Request failed: ${(error as Error).message}`, url, null);
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  if (!response.ok) {
    throw new UpstreamError(`HTTP ${response.status}: ${text.slice(0, 200)}`, url, response.status);
  }
  try {
    const body = JSON.parse(text) as T & { error?: { message?: string; code?: number } };
    // ArcGIS returns errors with HTTP 200.
    if (body && typeof body === "object" && "error" in body && body.error && typeof body.error === "object") {
      throw new UpstreamError(`Platform error: ${body.error.message ?? JSON.stringify(body.error)}`, url, body.error.code ?? null);
    }
    return body;
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    throw new UpstreamError(`Response was not JSON: ${text.slice(0, 200)}`, url, response.status);
  }
}

export function withParams(base: string, params: Record<string, string | number | undefined | null>): string {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/** Strip HTML tags and collapse whitespace; city descriptions are often HTML. */
export function plainText(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
  return text.length ? text : null;
}

export function isoFromMillis(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return new Date(value).toISOString();
}

/** Resolves with the promise, or rejects with `message` once `ms` have passed. */
export function withTimeout<T>(promise: Promise<T>, ms: number, message = `No answer within ${ms / 1000} seconds`): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}
