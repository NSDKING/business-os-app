"use client";
// Notifications (P-050): the card in Réglages, and the reminder shown at the top of the first screen until they are on.
import { useEffect, useState } from "react";
import { disablePush, enablePush, pushState, testPush, type PushState } from "@/lib/push";
import Icon from "./Icon";

function usePush(businessId: string) {
  const [state, setState] = useState<PushState | null>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { let on = true; const look = () => { pushState().then((s) => { if (on) setState(s); }); }; look();
    window.addEventListener("bos-push", look); return () => { on = false; window.removeEventListener("bos-push", look); }; }, []); // the app may have registered the phone by itself meanwhile
  async function enable() {
    setBusy(true); setErr("");
    try { const s = await enablePush(businessId); try { localStorage.removeItem("bos.push.off"); } catch {} setState(s); }
    catch { setErr("Pas réussi. Vérifiez le réseau, puis réessayez."); } finally { setBusy(false); }
  }
  async function disable() { setBusy(true); try { localStorage.setItem("bos.push.off", "1"); } catch {} await disablePush(); setBusy(false); setState("off"); }
  return { state, err, busy, enable, disable };
}
const HOW: Partial<Record<PushState, string>> = {
  install: "Sur iPhone : touchez Partager, puis « Sur l'écran d'accueil ». Ouvrez l'application depuis son icône et revenez ici.",
  unsupported: "Ce navigateur ne reçoit pas de notifications. Ouvrez l'application avec Chrome.",
  denied: "Les notifications sont bloquées. Dans Chrome : touchez l'icône à gauche de l'adresse, puis Autorisations, puis Notifications.",
};

export function PushPrompt({ businessId }: { businessId: string }) {
  const { state, err, busy, enable } = usePush(businessId);
  const [hide, setHide] = useState(() => { try { return Date.now() - Number(localStorage.getItem("bos.push.later") ?? 0) < 3 * 86400000 || !!localStorage.getItem("bos.push.off"); } catch { return false; } });
  if (!state || state === "on" || hide) return null;
  return (<div className="card pushcard">
    <div style={{ display: "flex", gap: 12, alignItems: "center" }}><Icon name="bell" size={30} /><div style={{ flex: 1 }}><b>Soyez prévenu des messages</b>
      <div className="muted" style={{ fontSize: 15 }}>{HOW[state] ?? "Même quand l'application est fermée."}</div></div>
      <button className="ic" aria-label="Plus tard" onClick={() => { try { localStorage.setItem("bos.push.later", String(Date.now())); } catch {} setHide(true); }}><Icon name="close" size={20} /></button></div>
    {state === "off" && <button className="primary big" style={{ marginTop: 10 }} disabled={busy} onClick={enable}>{busy ? "Un instant…" : "Activer les notifications"}</button>}
    {err && <p style={{ color: "var(--error)", margin: "8px 0 0" }}>{err}</p>}
  </div>);
}

export default function Notifications({ businessId }: { businessId: string }) {
  const { state, err, busy, enable, disable } = usePush(businessId); const [test, setTest] = useState<"" | "sent" | "no">("");
  if (!state) return null;
  return (
    <div className="card"><h3>Notifications</h3>
      {HOW[state] && <p className="muted">{HOW[state]}</p>}
      {state === "off" && <><p className="muted">Soyez prévenu de chaque message, même quand l&apos;application est fermée.</p><button className="primary big" disabled={busy} onClick={enable}>Activer les notifications</button></>}
      {state === "on" && <><p className="muted">Les notifications sont actives sur ce téléphone.</p>
        <button className="big" onClick={async () => setTest((await testPush().catch(() => false)) ? "sent" : "no")}>Faire un essai</button>
        {test === "sent" && <div style={{ margin: "10px 0" }}><b>Fermez l&apos;application maintenant.</b> Une notification arrive dans 10 secondes.
          <p className="muted" style={{ margin: "6px 0 0" }}>Rien reçu ? Dans les réglages du téléphone, cherchez « Batterie », puis autorisez Chrome à fonctionner en arrière-plan. Sur Tecno, Infinix et Itel : désactivez l&apos;économie d&apos;énergie pour Chrome, et le démarrage automatique de Chrome doit être permis dans Phone Master.</p></div>}
        {test === "no" && <p style={{ color: "var(--error)" }}>L&apos;essai n&apos;est pas parti. Désactivez puis réactivez les notifications.</p>}
        <button style={{ marginTop: 8 }} disabled={busy} onClick={disable}>Désactiver</button></>}
      {err && <p style={{ color: "var(--error)" }}>{err}</p>}
    </div>);
}
