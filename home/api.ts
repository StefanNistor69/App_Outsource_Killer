export class ApiError extends Error { constructor(m: string, public status: number) { super(m); } }
export async function api<T = any>(path: string, body?: object): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api/${path}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined); }
  catch { throw new ApiError("You are offline. Check your connection and try again.", 0); }
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j.error ?? "Something went wrong. Try again.", r.status);
  return j;
}
// The home lives under /h and every pinned app under /a, so a phone treats them as separate apps.
export const here = () => location.pathname.replace(/^\/h(?=\/|$)/, "") || "/";
if (!/^\/(h|a)(\/|$)/.test(location.pathname)) history.replaceState({}, "", "/h" + location.pathname + location.search);
export function go(path: string, replace = false) { history[replace ? "replaceState" : "pushState"]({}, "", "/h" + path); dispatchEvent(new PopStateEvent("popstate")); }
let show: (t: string, bad?: boolean) => void = () => {};
export const onToast = (f: typeof show) => { show = f; };
export const toast = (t: string, bad = false) => show(t, bad);
/** Runs an action and shows its error, if any. */
export const attempt = async (f: () => Promise<unknown>, done?: string) => { try { await f(); done && toast(done); return true; } catch (e) { toast((e as Error).message, true); return false; } };
