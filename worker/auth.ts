import { type Env, type Who, Problem, id, one, run } from "./db";

const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export const token = () => hex(crypto.getRandomValues(new Uint8Array(24)));

async function hash(password: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100_000 }, key, 256));
}
const same = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

export async function makeUser(env: Env, email: string, name: string, password: string) {
  email = email.trim().toLowerCase(); name = name.trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Problem("Enter a valid email address.");
  if (!name) throw new Problem("Enter your name.");
  if (password.length < 10) throw new Problem("Use a password of at least 10 characters.");
  if (await one(env, `SELECT id FROM users WHERE email=?`, email)) throw new Problem("That email already has an account. Sign in instead.");
  const u = id(), salt = token();
  await run(env, `INSERT INTO users VALUES (?,?,?,?,?,?)`, u, email, name.slice(0, 60), salt, await hash(password, salt), Date.now());
  return u;
}

export async function checkPassword(env: Env, email: string, password: string, ip: string) {
  email = email.trim().toLowerCase();
  const key = `${email}|${ip}`, now = Date.now();
  const a = await one<{ n: number; reset: number }>(env, `SELECT n, reset FROM attempts WHERE key=?`, key);
  if (a && a.reset > now && a.n >= 10) throw new Problem("Too many attempts. Wait 15 minutes, then try again.", 429);
  const u = await one<{ id: string; salt: string; pass: string }>(env, `SELECT id, salt, pass FROM users WHERE email=?`, email);
  const h = await hash(password, u?.salt ?? "none");
  if (!u || !same(h, u.pass)) {
    await run(env, `INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET n = CASE WHEN reset < ? THEN 1 ELSE n+1 END, reset = CASE WHEN reset < ? THEN excluded.reset ELSE reset END`, key, now + 900_000, now, now);
    throw new Problem("That email and password do not match.", 401);
  }
  await run(env, `DELETE FROM attempts WHERE key=?`, key);
  return u.id;
}

const DAYS = 60;
export async function startSession(env: Env, userId: string, workspaceId: string, secure: boolean) {
  const t = token();
  await run(env, `INSERT INTO sessions VALUES (?,?,?,?)`, await sha(t), userId, workspaceId, Date.now() + DAYS * 864e5);
  return `session=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${secure ? "; Secure" : ""}`;
}
const cookie = (req: Request) => /(?:^|;\s*)session=([a-f0-9]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
export async function endSession(env: Env, req: Request) { const t = cookie(req); if (t) await run(env, `DELETE FROM sessions WHERE id=?`, await sha(t)); }

export async function whoIs(env: Env, req: Request): Promise<Who | null> {
  const t = cookie(req);
  if (!t) return null;
  // The role is read fresh each time, so removing someone takes effect at once.
  return one<Who>(env, `SELECT u.id AS userId, u.name AS name, m.workspace_id AS workspaceId, m.role AS role FROM sessions s JOIN users u ON u.id=s.user_id JOIN members m ON m.user_id=s.user_id AND m.workspace_id=s.workspace_id WHERE s.id=? AND s.expires>?`, await sha(t), Date.now());
}
export const member = (env: Env, userId: string, workspaceId: string) =>
  one<Who>(env, `SELECT u.id AS userId, u.name AS name, m.workspace_id AS workspaceId, m.role AS role FROM members m JOIN users u ON u.id=m.user_id WHERE m.user_id=? AND m.workspace_id=?`, userId, workspaceId);
