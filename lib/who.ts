// Who is using this phone and what they may see, remembered from the last opening (P-051):
// the app shows at once, then asks the server again. The server alone decides what may be read or done.
const KEY = "bos.who";
export type Who<C> = { uid: string; ctx: C; isAdmin: boolean; money: boolean; keeper: boolean; worker: boolean };
// The signed-in person, read from the phone: asking the library can wait for the network.
export function signedIn(): string | null {
  try {
    const k = Object.keys(localStorage).find((x) => /^sb-.+-auth-token$/.test(x)); if (!k) return null;
    return (JSON.parse(localStorage.getItem(k) ?? "null") as { user?: { id?: string } } | null)?.user?.id ?? null;
  } catch { return null; }
}
export function readWho<C extends { business_id: string }>(): Who<C> | null {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? "null") as Who<C> | null, uid = signedIn();
    if (!w || !uid || w.uid !== uid) return null;
    const b = localStorage.getItem("bos.business"); return !b || b === w.ctx.business_id ? w : null;
  } catch { return null; }
}
export function saveWho<C>(w: Who<C>) { try { localStorage.setItem(KEY, JSON.stringify(w)); } catch {} }
export function forgetWho() { try { localStorage.removeItem(KEY); } catch {} }
