"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { adminClient } from "@/lib/supabase";
import { ADMIN_COOKIE, verifySession } from "@/lib/admin-auth";
import { SCRIPT_MAX, mergeSettings } from "@/lib/settings";
import { demo } from "@/lib/mock";

function back(msg: { ok?: string; erro?: string }): never {
  redirect(`/admin/anuncios?${new URLSearchParams(msg as Record<string, string>)}`);
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const raw = (f: FormData, k: string) => String(f.get(k) ?? "").replace(/\r\n/g, "\n").trim();

/** Salva só a parte de anúncios (GAM/parceiro) e o ads.txt; o resto das configurações fica como está. */
export async function saveAds(formData: FormData) {
  const jar = await cookies();
  if (!(await verifySession(jar.get(ADMIN_COOKIE)?.value))) redirect("/admin/login");
  if (demo.enabled()) back({ erro: "Modo demonstração: as alterações não são salvas." });

  const mode = text(formData, "gam_mode") === "parceiro" ? "parceiro" : "gam";
  const enabled = formData.get("gam_enabled") === "on";
  if (enabled && mode === "gam" && !/^\d{3,20}$/.test(text(formData, "gam_network"))) {
    back({ erro: "O código da rede do GAM deve ter só números (ex.: 21234567890)." });
  }
  const partnerScript = raw(formData, "gam_partner");
  if (partnerScript.length > SCRIPT_MAX) back({ erro: `O script do parceiro passa de ${SCRIPT_MAX} caracteres.` });

  const db = adminClient();
  const { data: row } = await db.from("site_settings").select("data").eq("id", 1).maybeSingle();
  const current = mergeSettings(row?.data);
  const next = mergeSettings({
    ...current,
    gam: {
      enabled,
      mode,
      networkCode: text(formData, "gam_network"),
      parentAdUnit: text(formData, "gam_parent"),
      childUnits: formData.get("gam_child") === "on",
      lazyLoad: formData.get("gam_lazy") === "on",
      refreshSeconds: Number(text(formData, "gam_refresh") || 0),
      partnerScript,
    },
    adsTxt: raw(formData, "ads_txt"),
  });

  const { error } = await db.from("site_settings").upsert({ id: 1, data: next, updated_at: new Date().toISOString() });
  if (error) back({ erro: `Não foi possível salvar: ${error.message}` });

  revalidatePath("/", "layout");
  revalidatePath("/ads.txt");
  back({ ok: "Anúncios salvos. O site já está usando os novos valores." });
}
