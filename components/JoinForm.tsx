"use client";
// A personal link (P-052). The first time, the person chooses a 6-digit code. Afterwards the same link and the code let them back in.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { forgetWho, keepLink } from "@/lib/who";

type Info = { name: string; login: string | null };
export default function JoinForm({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null | undefined>(undefined); // undefined: not known yet, null: the link is dead
  const [pin, setPin] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [turn, setTurn] = useState(0);
  const [other, setOther] = useState<string | null>(null); // this phone is signed in as somebody else
  useEffect(() => {
    let on = true;
    (async () => {
      const { data, error } = await supabase.rpc("invite_info", { p_token: token }); if (!on) return;
      if (error) return setErr("Pas de réseau. Réessayez quand il revient.");
      const i = data as Info | null; setErr(""); setInfo(i);
      const { data: s } = await supabase.auth.getSession(); const u = s.session?.user; if (!on || !u) return;
      if (i?.login && u.email === i.login) { const { error: gone } = await supabase.auth.getUser(); if (on && !gone) enter(i.name); return; }
      const { data: m } = await supabase.from("member").select("person_id").eq("auth_user_id", u.id).limit(1); if (!on || !m?.length) return;
      const { data: p } = await supabase.from("person").select("display_name").eq("id", m[0].person_id).maybeSingle();
      if (on) setOther(p?.display_name ?? "quelqu'un d'autre");
    })();
    return () => { on = false; };
  }, [token, turn]); // eslint-disable-line react-hooks/exhaustive-deps

  function enter(name: string) { keepLink(token, name); forgetWho(); window.location.href = "/"; }
  async function go(code = pin) {
    if (!info || busy) return; setErr("");
    if (!/^\d{6}$/.test(code)) return setErr("Le code a 6 chiffres.");
    const stop = (t: string) => { setBusy(false); setPin(""); setErr(t); };
    setBusy(true);
    if (info.login) {
      const { error } = await supabase.auth.signInWithPassword({ email: info.login, password: code });
      if (error) return stop(error.status === 400 ? "Ce n'est pas le bon code. Réessayez." : error.status === 429 ? "Trop d'essais. Attendez quelques minutes." : "Pas réussi. Vérifiez le réseau, puis réessayez.");
      return enter(info.name);
    }
    if (/^(\d)\1{5}$/.test(code) || "01234567890".includes(code) || "09876543210".includes(code)) return stop("Ce code est trop facile à deviner. Choisissez-en un autre.");
    const { data, error } = await supabase.auth.signUp({ email: `${crypto.randomUUID()}@members.business-os.test`, password: code });
    if (error || !data.session) return stop("Connexion impossible pour le moment. Réessayez.");
    const { data: biz, error: e2 } = await supabase.rpc("claim_invite", { p_token: token });
    if (e2) { setTurn(turn + 1); return stop("Pas réussi. Réessayez, ou demandez un nouveau lien au responsable."); }
    try { localStorage.setItem("bos.business", biz as string); } catch {}
    enter(info.name);
  }
  const back = !!info?.login;
  return (
    <div className="shell"><div className="body" style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
      {info === undefined ? (err ? <div style={{ textAlign: "center" }}><p style={{ fontSize: 18 }}>{err}</p><button className="primary big" onClick={() => setTurn(turn + 1)}>Réessayer</button></div> : <p className="muted" style={{ textAlign: "center" }}>Un instant…</p>)
        : info === null ? <div className="card"><h3>Ce lien n&apos;est plus valable</h3><p className="muted">Demandez un nouveau lien au responsable.</p></div>
        : other ? <div className="card"><h3>Ce lien est pour {info.name}</h3><p>Ce téléphone est déjà connecté au nom de <b>{other}</b>.</p>
            <button className="primary big" onClick={() => { window.location.href = "/"; }}>Rester {other}</button>
            <button style={{ width: "100%", marginTop: 10 }} onClick={() => setOther(null)}>Quitter ce compte et entrer comme {info.name}</button></div>
        : <div style={{ textAlign: "center" }}>
          <h2 style={{ fontSize: 28, margin: "0 0 8px" }}>Bonjour {info.name}</h2>
          <p style={{ fontSize: 19, margin: "0 0 18px" }}>{back ? "Tapez votre code à 6 chiffres." : "Choisissez un code à 6 chiffres. Retenez-le bien."}</p>
          <input inputMode="numeric" autoComplete="off" maxLength={6} aria-label="Code à 6 chiffres" value={pin} disabled={busy}
            onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setPin(v); setErr(""); if (back && v.length === 6) go(v); }}
            style={{ textAlign: "center", fontSize: 34, letterSpacing: 10, minHeight: 72, maxWidth: 300 }} />
          {err && <p role="alert" style={{ color: "var(--error)", fontSize: 17 }}>{err}</p>}
          <button className="primary big" style={{ minHeight: 64, fontSize: 22, marginTop: 18 }} disabled={busy || pin.length !== 6} onClick={() => go()}>{busy ? "Un instant…" : "Entrer"}</button>
          {back && <p className="muted" style={{ marginTop: 18 }}>Code oublié ? Demandez un nouveau lien au responsable.</p>}
        </div>}
    </div></div>
  );
}
