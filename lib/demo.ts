import { supabase } from "@/lib/supabase";

// Demo entry (P-013): no invite and no code. Signs the visitor in quietly and puts them in the demo business.
// Returns what went wrong, or an empty string.
export async function enterDemo(kind: "farm" | "tv"): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    const { data, error } = await supabase.auth.signUp({ email: `${crypto.randomUUID()}@members.business-os.test`, password: crypto.randomUUID() });
    if (error || !data.session) return "Connexion impossible. Vérifiez le réseau, puis rouvrez le lien.";
  }
  const { data: business, error } = await supabase.rpc("enter_demo", { p_demo: kind });
  if (error) return "La démo n'est pas disponible pour le moment.";
  // Someone who also has a real business lands on the demo, not on their own figures.
  if (business) try { localStorage.setItem("bos.business", String(business)); } catch {}
  return "";
}
