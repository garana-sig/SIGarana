// supabase/functions/colaboradores-alerts/index.ts
// ═══════════════════════════════════════════════════════════════════════
// Avisos por correo de "Datos Colaboradores" (SST y Bienestar) — nov 2026
//
// Cada llamada:
//   1. Genera los avisos del día con la RPC colab_generar_notificaciones()
//      (contratos a 40 días, cumpleañeros del mes siguiente, exámenes a 7 días).
//      Es idempotente: un aviso ya registrado no se vuelve a crear.
//   2. Envía todo lo pendiente (enviado_at IS NULL) agrupado: un correo por
//      tipo de aviso y destinatario. Las terminaciones de contrato las encola
//      la RPC colab_terminar_contrato() y se envían en la misma pasada.
//
// Destinatarios: tabla colaborador_notif_destino (tipo → profile).
// Disparo: pg_cron diario 7:05 a. m. Colombia + la app justo después de
// "Terminar contrato". Usa los mismos secretos GMAIL_USER / GMAIL_APP_PASSWORD
// que send-email.
// ═══════════════════════════════════════════════════════════════════════
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const JSON_H = { "Content-Type": "application/json", ...CORS };

const LOGO_URL = "https://wnsnymxabmxswnpcpvoj.supabase.co/storage/v1/object/public/templates/garana1.png";
const APP_URL = "https://garana-sig.vercel.app";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
  "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const fmt = (iso?: string | null) => {
  if (!iso) return "—";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

// ── Plantilla base con la paleta Garana ─────────────────────────────────
function base(titulo: string, intro: string, cuerpo: string, color = "#2e5244") {
  return `<!DOCTYPE html><html><body style="margin:0;background:#f4f5f2;font-family:Georgia,'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f2;padding:24px 0;"><tr><td align="center">
  <table width="640" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e3e6df;">
    <tr><td style="background:${color};padding:18px 24px;">
      <table width="100%"><tr>
        <td style="width:56px;"><img src="${LOGO_URL}" alt="Garana" width="48" height="48" style="display:block;border-radius:50%;background:#fff;"></td>
        <td style="color:#fff;font-size:18px;font-weight:bold;padding-left:12px;">${esc(titulo)}</td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:22px 24px;color:#1a2e25;font-size:14px;line-height:1.55;">
      <p style="margin:0 0 14px;">${intro}</p>
      ${cuerpo}
      <p style="margin:22px 0 0;"><a href="${APP_URL}" style="background:#2e5244;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:13px;font-weight:bold;">Abrir Garana SIG</a></p>
    </td></tr>
    <tr><td style="background:#faf9f5;padding:12px 24px;color:#8a958f;font-size:11.5px;">
      Aviso automático de Garana SIG · SST y Bienestar → Datos Colaboradores. No respondas este correo.
    </td></tr>
  </table></td></tr></table></body></html>`;
}

function tabla(headers: string[], filas: (string | number)[][]) {
  const th = headers.map((h) => `<th align="left" style="background:#dedecc;padding:7px 9px;font-size:12px;border-bottom:1px solid #c9c9b5;">${esc(h)}</th>`).join("");
  const tr = filas.map((f, i) => `<tr style="background:${i % 2 ? "#faf9f5" : "#fff"}">${
    f.map((c) => `<td style="padding:7px 9px;font-size:12.5px;border-bottom:1px solid #eef0ea;">${c}</td>`).join("")}</tr>`).join("");
  return `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e3e6df;">${"<tr>" + th + "</tr>"}${tr}</table>`;
}

const estadoDias = (dias: number) =>
  dias < 0 ? `<span style="color:#b45309;font-weight:bold;">Vencido hace ${-dias} día${dias === -1 ? "" : "s"}</span>`
  : dias === 0 ? `<span style="color:#b45309;font-weight:bold;">Hoy</span>`
  : `En ${dias} día${dias === 1 ? "" : "s"}`;

type Item = { id: string; tipo: string; referencia: string; payload: any;
  empleado: { nombre_completo: string; cedula: string; cargo: string | null } | null };

const NOMBRE_EXAMEN: Record<string, string> = {
  examen_espirometria: "espirometría", examen_optometria: "optometría", examen_periodico: "examen médico periódico",
};

function armarCorreo(tipo: string, items: Item[]): { subject: string; html: string } {
  const hoy = new Date().toISOString().slice(0, 10);
  const dias = (ref: string) => Math.round((Date.parse(ref) - Date.parse(hoy)) / 86400000);
  const ord = [...items].sort((a, b) => a.referencia.localeCompare(b.referencia)
    || (a.empleado?.nombre_completo || "").localeCompare(b.empleado?.nombre_completo || ""));

  switch (tipo) {
    case "contrato_vencimiento":
      return {
        subject: `📅 ${items.length} contrato${items.length === 1 ? "" : "s"} por terminar en los próximos 40 días`,
        html: base("Contratos por terminar",
          `Estos contratos terminan en los próximos 40 días. Revisa si se renuevan o se inicia el trámite de terminación.`,
          tabla(["Colaborador", "Cédula", "Cargo", "Fin de contrato", "Faltan"],
            ord.map((x) => [esc(x.empleado?.nombre_completo), esc(x.empleado?.cedula), esc(x.empleado?.cargo || "—"),
              fmt(x.referencia), estadoDias(dias(x.referencia))]))),
      };
    case "cumpleanos_mes": {
      const mes = MESES[Number(items[0].referencia.slice(5, 7)) - 1];
      const porDia = [...items].sort((a, b) => (a.payload?.dia ?? 0) - (b.payload?.dia ?? 0));
      return {
        subject: `🎂 Cumpleañeros de ${mes} (${items.length})`,
        html: base(`Cumpleañeros de ${mes}`,
          `Estos son los colaboradores que cumplen años en ${mes}, para que puedas planear las actividades de bienestar.`,
          tabla(["Día", "Colaborador", "Cargo"],
            porDia.map((x) => [`<b>${x.payload?.dia ?? "—"} de ${mes}</b>`, esc(x.empleado?.nombre_completo), esc(x.empleado?.cargo || "—")])),
          "#be185d"),
      };
    }
    case "examen_espirometria":
    case "examen_optometria":
    case "examen_periodico": {
      const nombre = NOMBRE_EXAMEN[tipo];
      return {
        subject: `🩺 ${items.length} ${nombre}${items.length === 1 ? "" : "s"} por programar`,
        html: base(`Programar ${nombre}`,
          `Según la fecha del último registro, a estos colaboradores les corresponde ${nombre} en los próximos 7 días (o ya está vencido).`,
          tabla(["Colaborador", "Cédula", "Último", "Corresponde", "Estado"],
            ord.map((x) => [esc(x.empleado?.nombre_completo), esc(x.empleado?.cedula), fmt(x.payload?.ultimo),
              fmt(x.referencia), estadoDias(dias(x.referencia))])), "#6f7b2c"),
      };
    }
    case "terminacion_egreso":
    case "terminacion_liquidacion": {
      const egreso = tipo === "terminacion_egreso";
      return {
        subject: egreso
          ? `🩺 Programar examen de egreso — ${items.map((x) => x.empleado?.nombre_completo).join(", ")}`
          : `📄 Iniciar liquidación — ${items.map((x) => x.empleado?.nombre_completo).join(", ")}`,
        html: base(egreso ? "Terminación de contrato: examen de egreso" : "Terminación de contrato: liquidación",
          egreso
            ? `Se registró la terminación del contrato de los siguientes colaboradores. Por favor programa el <b>examen médico de egreso</b>.`
            : `Se registró la terminación del contrato de los siguientes colaboradores. Por favor inicia los <b>trámites de liquidación</b>.`,
          tabla(["Colaborador", "Cédula", "Cargo", "Fecha de terminación", "Motivo", "Registró"],
            ord.map((x) => [esc(x.empleado?.nombre_completo), esc(x.empleado?.cedula), esc(x.empleado?.cargo || "—"),
              fmt(x.referencia), esc(x.payload?.motivo || "—"), esc(x.payload?.registrado_por || "—")])),
          "#d97706"),
      };
    }
    default:
      return { subject: "Aviso Garana SIG", html: base("Aviso", "Aviso automático.", "") };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // 1) Generar avisos del día
    const { data: generados, error: eg } = await sb.rpc("colab_generar_notificaciones");
    if (eg) throw new Error("generar: " + eg.message);

    // 2) Pendientes + destinatarios
    const { data: pend, error: ep } = await sb
      .from("colaborador_notificacion")
      .select("id, tipo, referencia, payload, empleado:ec_empleado(nombre_completo, cedula, cargo)")
      .is("enviado_at", null)
      .limit(1000);
    if (ep) throw new Error("pendientes: " + ep.message);
    if (!pend?.length) return new Response(JSON.stringify({ ok: true, generados, enviados: 0 }), { headers: JSON_H });

    const { data: dest, error: ed } = await sb
      .from("colaborador_notif_destino")
      .select("tipo, profile:profile_id(email, is_active)");
    if (ed) throw new Error("destinos: " + ed.message);
    const correos: Record<string, string[]> = {};
    (dest || []).forEach((d: any) => {
      if (d.profile?.is_active && d.profile?.email) (correos[d.tipo] ||= []).push(d.profile.email);
    });

    const GMAIL_USER = Deno.env.get("GMAIL_USER");
    const GMAIL_APP_PASSWORD = Deno.env.get("GMAIL_APP_PASSWORD");
    if (!GMAIL_USER || !GMAIL_APP_PASSWORD) throw new Error("Credenciales Gmail no configuradas");
    const transporter = nodemailer.createTransport({ service: "gmail", auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD } });

    // Agrupar por tipo
    const grupos: Record<string, Item[]> = {};
    (pend as Item[]).forEach((x) => { (grupos[x.tipo] ||= []).push(x); });

    const resultado: any[] = [];
    for (const [tipo, items] of Object.entries(grupos)) {
      const ids = items.map((x) => x.id);
      const to = correos[tipo] || [];
      if (!to.length) {
        await sb.from("colaborador_notificacion").update({ error: "Sin destinatario configurado" }).in("id", ids);
        resultado.push({ tipo, enviados: 0, error: "sin destinatario" });
        continue;
      }
      try {
        const { subject, html } = armarCorreo(tipo, items);
        await transporter.sendMail({ from: `Garana SIG <${GMAIL_USER}>`, to: to.join(", "), subject, html });
        await sb.from("colaborador_notificacion").update({ enviado_at: new Date().toISOString(), error: null }).in("id", ids);
        resultado.push({ tipo, enviados: items.length, to });
      } catch (e: any) {
        await sb.from("colaborador_notificacion").update({ error: String(e?.message || e).slice(0, 500) }).in("id", ids);
        resultado.push({ tipo, enviados: 0, error: e?.message });
      }
    }
    return new Response(JSON.stringify({ ok: true, generados, resultado }), { headers: JSON_H });
  } catch (e: any) {
    console.error("❌ colaboradores-alerts:", e?.message);
    return new Response(JSON.stringify({ ok: false, error: e?.message }), { status: 500, headers: JSON_H });
  }
});
