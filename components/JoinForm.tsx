"use client";
// A personal link: one touch and the person is in, as often as needed (P-052).
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { forgetWho, keepLink } from "@/lib/who";

export default function JoinForm({ token }: { token: string }) {
  const [name, setName] = useState<string | null | undefined>(undefined);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { supabase.rpc("invite_name", { p_token: token }).then(({ data, error }) => setName(error ? "" : (data as string | null))); }, [token]);

  async function go() {
    setErr(""); setBusy(true);
    const stop = (t: string) => { setBusy(false); setErr(t); };
    if (!navigator.onLine) return stop("Pas de réseau. Réessayez quand il revient.");
    const { data: s } = await supabase.auth.getSession();
    let inside = !!s.session;
    if (inside) { // already signed in on this phone: is it still good?
      const { error } = await supabase.auth.getUser();
      if (error && error.status && error.status < 500) { await supabase.auth.signOut({ scope: "local" }); inside = false; }
    }
    if (!inside) {
      const { data, error } = await supabase.auth.signUp({ email: `${crypto.randomUUID()}@members.business-os.test`, password: crypto.randomUUID() });
      if (error || !data.session) return stop("Connexion impossible pour le moment. Réessayez.");
    }
    const { data: biz, error } = await supabase.rpc("claim_invite", { p_token: token });
    if (error) return stop(/other person/.test(error.message) ? "Ce téléphone est déjà connecté au nom d'une autre personne de l'entreprise."
      : /not valid/.test(error.message) ? "Ce lien n'est plus valable. Demandez un nouveau lien au responsable." : "Pas réussi. Vérifiez le réseau, puis réessayez.");
    try { localStorage.setItem("bos.business", biz as string); } catch {}
    keepLink(token, name || ""); forgetWho(); window.location.href = "/";
  }
  return (
    <div className="shell"><div className="body" style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
      {name === null ? <div className="card"><h3>Ce lien n&apos;est plus valable</h3><p className="muted">Demandez un nouveau lien au responsable.</p></div>
        : <div style={{ textAlign: "center" }}>
          <h2 style={{ fontSize: 28, margin: "0 0 20px" }}>{name ? `Bonjour ${name}` : "Bonjour"}</h2>
          <button className="primary big" style={{ minHeight: 72, fontSize: 24 }} disabled={busy} onClick={go}>{busy ? "Un instant…" : "Entrer"}</button>
          {err && <p role="alert" style={{ color: "var(--error)", fontSize: 17 }}>{err}</p>}
        </div>}
    </div></div>
  );
}
