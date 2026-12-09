import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { adminClient } from "@/lib/supabase";
import { getOverview } from "@/lib/data";
import { verdictFor } from "@/lib/verdict";
import { getCoupons } from "@/lib/coupons";

/**
 * Conector MCP do Caça Ofertas (só leitura), para assistentes de IA como o Meta Muse ou o Claude.
 *
 * Transporte: MCP "Streamable HTTP" sem sessão — cada POST traz uma mensagem JSON-RPC e recebe a
 * resposta em JSON. Acesso por chave (kv "mcp_token"): na URL (?key=…) ou no cabeçalho
 * "Authorization: Bearer …". Nenhuma ferramenta escreve nada nem devolve e-mails, chaves ou dados
 * de visitantes individuais: só números agregados, posts e ofertas públicas.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const SITE = "https://cacaofertas.com.br";
const SOCIAL = ["instagram", "facebook", "tiktok"] as const;
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Json = Record<string, unknown>;
type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
  run: (args: Json) => Promise<unknown>;
};

const intArg = (v: unknown, def: number, min: number, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
};
const since = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const brDay = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const brTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/* ---------------------------------------------------------------- ferramentas */

const TOOLS: Tool[] = [
  {
    name: "resumo_site",
    title: "Resumo do site",
    description:
      "Audiência e cliques do cacaofertas.com.br num período: visitas e visitantes por dia, de onde vêm (Google, ChatGPT, Instagram, Facebook, TikTok, direto…), páginas e produtos mais vistos, cliques reais para as lojas (sem robôs) por loja e por origem, e aparelhos.",
    inputSchema: {
      type: "object",
      properties: { dias: { type: "integer", minimum: 1, maximum: 90, default: 7, description: "Quantos dias para trás (1 a 90)." } },
    },
    async run(a) {
      const dias = intArg(a.dias, 7, 1, 90);
      const { data, error } = await adminClient().rpc("site_stats", { p_days: dias });
      if (error) throw new Error(error.message);
      return {
        periodo_dias: dias,
        legenda: {
          views: "páginas vistas",
          visitors: "visitantes únicos por dia, somados",
          clicks: "cliques para as lojas (ofertas e cupons), contados só na página aberta no navegador",
          sources: "n = páginas vistas, v = visitantes, c = cliques para lojas vindos dessa origem",
          interno: "navegação dentro do próprio site",
        },
        ...(data as Json),
      };
    },
  },
  {
    name: "trafego_redes",
    title: "Tráfego vindo das redes sociais",
    description:
      "Visitas e visitantes que chegaram ao site vindos de Instagram, Facebook e TikTok, por dia e por rede, mais as páginas que essas pessoas abriram e os cliques para as lojas que vieram de cada rede.",
    inputSchema: {
      type: "object",
      properties: { dias: { type: "integer", minimum: 1, maximum: 90, default: 30 } },
    },
    async run(a) {
      const dias = intArg(a.dias, 30, 1, 90);
      const db = adminClient();
      const views: { created_at: string; source: string; path: string; visitor: string | null }[] = [];
      for (let off = 0; off < 20_000; off += 1000) {
        const { data, error } = await db
          .from("page_views")
          .select("created_at, source, path, visitor")
          .in("source", [...SOCIAL])
          .gte("created_at", since(dias))
          .order("created_at")
          .range(off, off + 999);
        if (error) throw new Error(error.message);
        views.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      const { data: clicks } = await db.from("clicks").select("created_at, source").in("source", [...SOCIAL]).gte("created_at", since(dias));
      const byDay = new Map<string, Record<string, { visitas: number; visitantes: Set<string> }>>();
      const pages = new Map<string, { visitas: number; rede: Record<string, number> }>();
      for (const v of views) {
        const d = brDay(v.created_at);
        const day = byDay.get(d) || {};
        const cell = (day[v.source] ||= { visitas: 0, visitantes: new Set() });
        cell.visitas++;
        if (v.visitor) cell.visitantes.add(v.visitor);
        byDay.set(d, day);
        const p = pages.get(v.path) || { visitas: 0, rede: {} };
        p.visitas++;
        p.rede[v.source] = (p.rede[v.source] || 0) + 1;
        pages.set(v.path, p);
      }
      const total: Record<string, { visitas: number; cliques_lojas: number }> = {};
      for (const s of SOCIAL) total[s] = { visitas: 0, cliques_lojas: 0 };
      for (const v of views) total[v.source].visitas++;
      for (const c of clicks || []) if (total[c.source]) total[c.source].cliques_lojas++;
      return {
        periodo_dias: dias,
        total_por_rede: total,
        por_dia: [...byDay.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([dia, redes]) => ({
            dia,
            ...Object.fromEntries(Object.entries(redes).map(([r, x]) => [r, { visitas: x.visitas, visitantes: x.visitantes.size }])),
          })),
        paginas_mais_abertas: [...pages.entries()]
          .sort((a, b) => b[1].visitas - a[1].visitas)
          .slice(0, 20)
          .map(([path, x]) => ({ url: SITE + path, ...x })),
        observacao:
          "Telegram e WhatsApp abrem o link dentro do app e quase sempre chegam como 'direto' (sem origem), por isso não aparecem aqui.",
      };
    },
  },
  {
    name: "posts_redes",
    title: "Posts publicados e o que cada um gerou",
    description:
      "Posts automáticos do Caça Ofertas nas redes (Instagram feed/story, Facebook, TikTok, Telegram) num período, com legenda, produto, preço, links e, para cada post, quantas visitas à página do produto vieram de Instagram/Facebook/TikTok e quantos cliques para as lojas esse produto teve nas 48 h seguintes.",
    inputSchema: {
      type: "object",
      properties: {
        dias: { type: "integer", minimum: 1, maximum: 60, default: 14 },
        limite: { type: "integer", minimum: 1, maximum: 100, default: 40 },
      },
    },
    async run(a) {
      const dias = intArg(a.dias, 14, 1, 60);
      const limite = intArg(a.limite, 40, 1, 100);
      const db = adminClient();
      const { data: posts, error } = await db
        .from("social_posts")
        .select("id, kind, slug, product_id, caption, price, reason, published_at, ig_permalink, ig_media_id, ig_story_id, fb_post_id, tiktok_publish_id, telegram_msg_id")
        .eq("status", "published")
        .gte("published_at", since(dias))
        .order("published_at", { ascending: false })
        .limit(limite);
      if (error) throw new Error(error.message);
      const list = posts || [];
      if (!list.length) return { periodo_dias: dias, posts: [] };
      const oldest = list[list.length - 1].published_at as string;
      const end = new Date(Math.min(Date.now(), new Date(list[0].published_at as string).getTime() + 48 * 3_600_000)).toISOString();
      const [{ data: views }, { data: clicks }] = await Promise.all([
        db.from("page_views").select("created_at, path, source").in("source", [...SOCIAL]).like("path", "/produto/%").gte("created_at", oldest).lte("created_at", end).limit(10_000),
        db.from("clicks").select("created_at, product_id").not("product_id", "is", null).gte("created_at", oldest).lte("created_at", end).limit(10_000),
      ]);
      return {
        periodo_dias: dias,
        posts: list.map((p) => {
          const t0 = new Date(p.published_at as string).getTime();
          const t1 = t0 + 48 * 3_600_000;
          const inWin = (iso: string) => {
            const t = new Date(iso).getTime();
            return t >= t0 && t <= t1;
          };
          const v = (views || []).filter((x) => x.path === `/produto/${p.slug}` && inWin(x.created_at));
          const porRede: Record<string, number> = {};
          for (const x of v) porRede[x.source] = (porRede[x.source] || 0) + 1;
          return {
            publicado_em: brTime(p.published_at as string),
            tipo: p.kind,
            produto: p.slug ? `${SITE}/produto/${p.slug}` : null,
            preco: p.price != null ? Number(p.price) : null,
            motivo: p.reason,
            legenda: String(p.caption || "").slice(0, 500),
            canais: {
              instagram_feed: Boolean(p.ig_media_id),
              instagram_story: Boolean(p.ig_story_id),
              facebook: Boolean(p.fb_post_id),
              tiktok: Boolean(p.tiktok_publish_id),
              telegram: Boolean(p.telegram_msg_id),
            },
            link_instagram: p.ig_permalink,
            visitas_das_redes_48h: { total: v.length, ...porRede },
            cliques_lojas_produto_48h: p.product_id ? (clicks || []).filter((c) => c.product_id === p.product_id && inWin(c.created_at)).length : null,
          };
        }),
        observacao:
          "As visitas contam só quem chegou à página do produto vindo de Instagram, Facebook ou TikTok. Os cliques contam todo clique para as lojas naquele produto nas 48 h (qualquer origem), então servem de tendência, não de atribuição exata. Alcance, curtidas e comentários ficam nas próprias redes.",
      };
    },
  },
  {
    name: "oportunidades_post",
    title: "Ofertas boas para postar agora",
    description:
      "Produtos com desconto de verdade agora (menor preço já visto ou abaixo da média dos últimos 30 dias), com preço atual, loja, média e quanto está abaixo dela. Também lista os que estão em 'metade do dobro' (desconto inflado), que não devem ser divulgados como oferta.",
    inputSchema: {
      type: "object",
      properties: {
        limite: { type: "integer", minimum: 1, maximum: 30, default: 10 },
        categoria: { type: "string", description: "Opcional: filtra por categoria (ex.: Smartphones, TVs, Games)." },
      },
    },
    async run(a) {
      const limite = intArg(a.limite, 10, 1, 30);
      const cat = String(a.categoria || "").trim().toLowerCase();
      const all = (await getOverview()).filter((p) => p.best_price != null && (!cat || p.category.toLowerCase().includes(cat)));
      const rows = all.map((p) => ({ p, v: verdictFor(p) }));
      const fmt = ({ p, v }: (typeof rows)[number]) => ({
        produto: p.name,
        categoria: p.category,
        url: `${SITE}/produto/${p.slug}`,
        preco: Number(p.best_price),
        loja: p.best_store,
        media_30d: p.avg_30d != null ? Math.round(Number(p.avg_30d) * 100) / 100 : null,
        menor_ja_visto: p.min_all != null ? Number(p.min_all) : null,
        veredito: v.label,
        detalhe: v.detail,
      });
      const good = rows
        .filter((r) => r.v.kind === "record" || r.v.kind === "below")
        .sort((x, y) => (y.v.vsAvg || 0) - (x.v.vsAvg || 0) || (y.p.popularity || 0) - (x.p.popularity || 0));
      return {
        boas_para_postar: good.slice(0, limite).map(fmt),
        evitar_desconto_inflado: rows.filter((r) => r.v.kind === "half" || r.v.kind === "fake").slice(0, 10).map(fmt),
        produtos_acompanhados: all.length,
      };
    },
  },
  {
    name: "cupons_ativos",
    title: "Cupons ativos",
    description: "Cupons de desconto válidos agora no site, com loja, código, desconto, validade e quantos cliques cada um já teve.",
    inputSchema: {
      type: "object",
      properties: {
        loja: { type: "string", description: "Opcional: filtra por loja (ex.: Mercado Livre, Shopee)." },
        limite: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
    },
    async run(a) {
      const limite = intArg(a.limite, 20, 1, 50);
      const loja = String(a.loja || "").trim().toLowerCase();
      const list = (await getCoupons()).filter((c) => !loja || c.store.toLowerCase().includes(loja));
      return {
        total: list.length,
        cupons: list.slice(0, limite).map((c) => ({
          loja: c.store,
          titulo: c.title,
          codigo: c.code,
          desconto: c.discount,
          regras: c.rules,
          valido_ate: c.expires_at ? brTime(c.expires_at) : null,
          destaque: c.highlight,
          cliques: c.clicks,
        })),
        pagina: `${SITE}/cupons`,
      };
    },
  },
  {
    name: "produto",
    title: "Detalhes de um produto",
    description:
      "Preço atual, histórico resumido (mínimo, média e máximo de 30 dias, menor já visto), veredito e audiência de um produto. Aceita o slug (ex.: echo-pop) ou parte do nome.",
    inputSchema: {
      type: "object",
      required: ["produto"],
      properties: {
        produto: { type: "string", description: "Slug ou parte do nome do produto." },
        dias: { type: "integer", minimum: 1, maximum: 90, default: 30 },
      },
    },
    async run(a) {
      const q = String(a.produto || "").trim().toLowerCase();
      if (!q) throw new Error("Informe o produto (slug ou nome).");
      const dias = intArg(a.dias, 30, 1, 90);
      const all = await getOverview();
      const p = all.find((x) => x.slug === q) || all.find((x) => x.name.toLowerCase().includes(q) || x.slug.includes(q.replace(/\s+/g, "-")));
      if (!p) return { encontrado: false, sugestao: "Use oportunidades_post ou resumo_site para ver os slugs disponíveis." };
      const { data: stats } = await adminClient().rpc("product_stats", { p_product: p.id, p_days: dias });
      const v = verdictFor(p);
      return {
        encontrado: true,
        produto: p.name,
        url: `${SITE}/produto/${p.slug}`,
        categoria: p.category,
        preco_atual: p.best_price != null ? Number(p.best_price) : null,
        loja: p.best_store,
        ofertas: p.offers_count,
        min_30d: p.min_30d,
        media_30d: p.avg_30d,
        max_30d: p.max_30d,
        menor_ja_visto: p.min_all,
        dias_acompanhado: p.days_tracked,
        veredito: v.label,
        detalhe: v.detail,
        audiencia: stats,
      };
    },
  },
];

/* ---------------------------------------------------------------- protocolo */

const INSTRUCTIONS =
  "Dados do Caça Ofertas (cacaofertas.com.br), site de histórico de preços com links de afiliado do Mercado Livre e da Shopee. " +
  "Use resumo_site para audiência geral, trafego_redes e posts_redes para desempenho das redes sociais, oportunidades_post para sugerir o que postar, " +
  "cupons_ativos para cupons e produto para um item específico. Datas e horas no fuso de São Paulo. Tudo é só leitura.";

function rpc(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id, result });
}
function rpcError(id: unknown, code: number, message: string, status = 200) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });
}

async function authorized(req: NextRequest): Promise<boolean> {
  const given = req.nextUrl.searchParams.get("key") || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!given) return false;
  const { data } = await adminClient().from("kv").select("value").eq("key", "mcp_token").maybeSingle();
  const want = String(data?.value || "");
  if (want.length < 24) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(msg: Json) {
  const id = msg.id;
  const method = String(msg.method || "");
  const params = (msg.params || {}) as Json;
  if (id === undefined || id === null) return null; // notificação: sem resposta

  switch (method) {
    case "initialize": {
      const asked = String(params.protocolVersion || "");
      return rpc(id, {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "cacaofertas", title: "Caça Ofertas", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return rpc(id, {});
    case "tools/list":
      return rpc(id, {
        tools: TOOLS.map(({ name, title, description, inputSchema }) => ({
          name,
          title,
          description,
          inputSchema,
          annotations: { readOnlyHint: true, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return rpcError(id, -32602, `Ferramenta desconhecida: ${String(params.name)}`);
      try {
        const out = await tool.run((params.arguments || {}) as Json);
        return rpc(id, { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out, isError: false });
      } catch (e) {
        return rpc(id, { content: [{ type: "text", text: `Erro: ${(e as Error).message}` }], isError: true });
      }
    }
    case "resources/list":
      return rpc(id, { resources: [] });
    case "prompts/list":
      return rpc(id, { prompts: [] });
    default:
      return rpcError(id, -32601, `Método não suportado: ${method}`);
  }
}

export async function POST(req: NextRequest) {
  if (!(await authorized(req))) return rpcError(null, -32001, "Chave inválida ou ausente.", 401);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return rpcError(null, -32700, "JSON inválido.", 400);
  }
  if (Array.isArray(body)) {
    const out = [];
    for (const m of body) {
      const r = await handle(m as Json);
      if (r) out.push(await r.json());
    }
    return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
  }
  const r = await handle(body as Json);
  return r || new NextResponse(null, { status: 202 });
}

// sem fluxo de eventos do servidor (SSE) neste conector
export async function GET() {
  return new NextResponse("Use POST (MCP Streamable HTTP).", { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
