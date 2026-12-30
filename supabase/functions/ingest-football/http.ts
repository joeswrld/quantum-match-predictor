export type Run = { requests: number; rows: number; used: number; skipped: string[] };
type Options = {
  key: string;
  limit: number;
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<unknown>;
  base?: string;
  header?: string;
  gap?: number;
  read?: (body: any) => any;
};

/** Rate-limited, retrying GET against the provider. */
export function createApi(o: Options) {
  const send = o.fetch ?? fetch;
  const wait = o.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  return async (run: Run, path: string): Promise<any> => {
    for (let attempt = 1; ; attempt++) {
      if (run.used + run.requests >= o.limit) throw new Error("Daily request budget reached");
      if (run.requests) await wait(o.gap ?? 700); // stay under the per-minute limit
      run.requests++;
      let res: Response | undefined;
      try {
        res = await send(`${o.base ?? "https://api.bigballsdata.com"}${path}`, {
          headers: { [o.header ?? "x-api-key"]: o.key },
          signal: AbortSignal.timeout(20000),
        });
        if (res.ok) {
          const body = await res.json();
          if (!o.read) return body.data;
          return o.read(body);
        }
      } catch (e: any) {
        if (e.fatal) throw e;
        res = undefined; // network failure, timeout or unreadable body: retry
      }
      const temporary = !res || res.ok || res.status === 429 || res.status >= 500;
      const after = Number(res?.headers.get("retry-after")) || attempt * 3;
      if (!temporary || attempt === 3 || after > 60)
        throw new Error(`${path}: ${res ? `HTTP ${res.status}` : "network error"}`);
      await wait(after * 1000);
    }
  };
}

/** Reads pages of 200 until a short page or until stop() says enough. */
export async function paginate(
  get: (offset: number) => Promise<any[]>,
  handle: (page: any[]) => Promise<unknown>,
  stop: (page: any[]) => boolean = () => false,
  max = 6000,
) {
  for (let offset = 0; offset < max; offset += 200) {
    const page = await get(offset);
    await handle(page);
    if (page.length < 200 || stop(page)) break;
  }
}

/** One failed item is recorded and the rest still run. */
export async function each<T>(run: Run, items: T[], task: (item: T) => Promise<unknown>) {
  for (const item of items) {
    try {
      await task(item);
    } catch (e: any) {
      run.skipped.push(e.message);
    }
  }
}