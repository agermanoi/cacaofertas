import { siteUrl } from "@/lib/site";
import { CookieConsent, CookiePrefsLink } from "@/components/CookieConsent";
import { NewsletterForm } from "@/components/NewsletterForm";
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { countdownText, cssVars, getSettings } from "@/lib/settings";
import { countdownEvent, countdownLabel, getPublicEvents, navEvent } from "@/lib/events";
import { ClickTracker } from "@/components/ClickTracker";
import { PartnerAds } from "@/components/PartnerAds";
import { BodyEndInjections, BodyStartInjections, HeadInjections } from "@/components/Injected";
import { PageTracker } from "@/components/PageTracker";
import "@fontsource-variable/nunito";
import "@fontsource-variable/nunito-sans";
import "./globals.css";

const SITE_URL = siteUrl();

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  const customIcon = !s.iconUrl.startsWith("/brand/");
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: `${s.siteName}: histórico de preços e menor preço de hoje`, template: `%s | ${s.siteName}` },
    description: `${s.tagline} Histórico de preços e menor preço de hoje dos produtos mais buscados, para saber se o desconto é de verdade.`,
    openGraph: { siteName: s.siteName, locale: "pt_BR", type: "website" },
    alternates: { canonical: "/" },
    // Ícone enviado pelo painel substitui o padrão (app/icon.png e app/apple-icon.png)
    ...(customIcon ? { icons: { icon: s.iconUrl, apple: s.iconUrl } } : {}),
    // Validação de sites parceiros (gera <meta name="lomadee" content="...">)
    verification: {
      other: {
        lomadee: process.env.NEXT_PUBLIC_LOMADEE_VERIFICATION || "2324685",
        // Mitgo (Admitad): verificação do site como afiliado
        "mitgo-verification": "77817292-6780-4ad7-b409-214233829503",
      },
    },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const s = await getSettings();
  return { themeColor: s.colors.primary };
}

/** Configuração do Google Ad Manager para os AdSlots (não roda no painel). */
function gptInit(g: { networkCode: string; parentAdUnit: string; childUnits: boolean; lazyLoad: boolean; refreshSeconds: number }) {
  const cfg = JSON.stringify({ network: g.networkCode, parent: g.parentAdUnit, child: g.childUnits, lazy: g.lazyLoad, refresh: g.refreshSeconds });
  const lazy = g.lazyLoad ? "{fetchMarginPercent:150,renderMarginPercent:50,mobileScaling:2}" : "false";
  // API nova (setConfig) com reserva para a antiga
  return `(function(){if(location.pathname.indexOf('/admin')===0)return;window.__coAds=${cfg};window.googletag=window.googletag||{};window.googletag.cmd=window.googletag.cmd||[];googletag.cmd.push(function(){var p=googletag.pubads();if(typeof googletag.setConfig==='function'){googletag.setConfig({lazyLoad:${lazy},centering:true,targeting:{site:'cacaofertas'}});}else{${
    g.lazyLoad ? "p.enableLazyLoad({fetchMarginPercent:150,renderMarginPercent:50,mobileScaling:2});" : ""
  }p.setCentering(true);p.setTargeting('site','cacaofertas');}googletag.enableServices();});})();`;
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  const events = await getPublicEvents();
  const ce = s.countdown.enabled && s.countdown.auto ? countdownEvent(events) : null;
  const countdown = ce ? countdownLabel(ce) : countdownText(s.countdown);
  const countdownHref = ce?.e.page ? `/datas/${ce.e.slug}` : null;
  const navEv = navEvent(events);
  const year = new Date().getFullYear();
  // o logo padrão tem 1200 px e 270 KB; na tela ele ocupa 240 px: usamos a versão 480 px em WebP (26 KB)
  const logoSrc = s.logoUrl === "/brand/logo.png" ? "/brand/logo-480.webp" : s.logoUrl;
  return (
    <html lang="pt-BR">
      <head>
        {/* Fila do GPT antes de tudo: o gtag.js do Analytics pode criar window.googletag sem "cmd",
            e aí googletag.cmd.push quebra (anúncios da TagLovers/GAM não montam). */}
        <script dangerouslySetInnerHTML={{ __html: "window.googletag=window.googletag||{};window.googletag.cmd=window.googletag.cmd||[];" }} />
        <style dangerouslySetInnerHTML={{ __html: cssVars(s) }} />
        <HeadInjections s={s} />
        {s.gam.enabled && s.gam.mode === "gam" ? (
          <>
            <script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" />
            <script dangerouslySetInnerHTML={{ __html: gptInit(s.gam) }} />
          </>
        ) : null}
        {s.gam.enabled && s.gam.mode === "parceiro" ? (
          // espaços prontos para o script do parceiro (colado em "Códigos no <head>")
          <script dangerouslySetInnerHTML={{ __html: "window.__coAdsPartner=true;" }} />
        ) : null}
      </head>
      <body className={s.gam.enabled ? undefined : "ads-off"}>
        <BodyStartInjections s={s} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "WebSite",
                  "@id": `${SITE_URL}/#site`,
                  name: s.siteName,
                  alternateName: SITE_URL.replace(/^https?:\/\//, ""),
                  url: SITE_URL,
                  inLanguage: "pt-BR",
                  publisher: { "@id": `${SITE_URL}/#org` },
                },
                {
              "@type": "Organization",
              "@id": `${SITE_URL}/#org`,
              name: s.siteName,
              url: SITE_URL,
              logo: s.logoUrl.startsWith("/") ? `${SITE_URL}${s.logoUrl}` : s.logoUrl,
              sameAs: [
                s.contact.instagram ? `https://www.instagram.com/${s.contact.instagram}/` : null,
                s.contact.facebook ? `https://www.facebook.com/${s.contact.facebook}/` : null,
                s.contact.tiktok ? `https://www.tiktok.com/@${s.contact.tiktok}` : null,
                s.contact.telegram ? `https://t.me/${s.contact.telegram}` : null,
                s.contact.whatsappChannel || null,
              ].filter(Boolean),
                },
              ],
            }),
          }}
        />
        <a className="skip" href="#conteudo">
          Pular para o conteúdo
        </a>
        {s.announcement ? <div className="announce">{s.announcement}</div> : null}
        <header className="top">
          <div className="wrap top-inner">
            <Link href="/" className="brand" aria-label={`${s.siteName}, página inicial`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logoSrc} alt={s.siteName} className="brand-logo" width={240} height={58} fetchPriority="high" />
            </Link>
            {countdown ? (
              countdownHref ? (
                <Link href={countdownHref} className="countdown countdown-link">
                  {countdown}
                </Link>
              ) : (
                <p className="countdown">{countdown}</p>
              )
            ) : null}
            <nav className="top-nav" aria-label="Principal">
              {navEv ? (
                <Link href={`/datas/${navEv.slug}`} className="top-link top-event">
                  {navEv.name}
                </Link>
              ) : null}
              <Link href="/cupons" className="top-link">
                Cupons
              </Link>
              <Link href="/como-funciona" className="top-link top-how">
                Como funciona
              </Link>
            </nav>
          </div>
        </header>
        <main id="conteudo">{children}</main>
        <footer className="foot">
          <div className="wrap foot-newsletter">
            <NewsletterForm source="rodape" compact />
          </div>
          <div className="wrap foot-grid">
            <div className="foot-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logoSrc} alt="" className="foot-logo" width={180} height={44} loading="lazy" />
              <p className="foot-tagline">{s.tagline}</p>
              {s.contact.instagram || s.contact.facebook || s.contact.tiktok || s.contact.telegram || s.contact.whatsappChannel ? (
                <div className="foot-social" aria-label="Redes sociais">
                  {s.contact.instagram ? (
                    <a href={`https://www.instagram.com/${s.contact.instagram}/`} target="_blank" rel="noopener" aria-label="Instagram">
                      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
                        <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
                        <circle cx="17.5" cy="6.5" r="1.3" fill="currentColor" />
                      </svg>
                    </a>
                  ) : null}
                  {s.contact.facebook ? (
                    <a href={`https://www.facebook.com/${s.contact.facebook}/`} target="_blank" rel="noopener" aria-label="Facebook">
                      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8v3h2.5V21h3Z"
                        />
                      </svg>
                    </a>
                  ) : null}
                  {s.contact.tiktok ? (
                    <a href={`https://www.tiktok.com/@${s.contact.tiktok}`} target="_blank" rel="noopener" aria-label="TikTok">
                      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M16.6 3c.3 2.2 1.6 3.7 3.9 3.9v3a7 7 0 0 1-3.8-1.2v6.1A5.8 5.8 0 1 1 10.9 9v3.1a2.8 2.8 0 1 0 2.7 2.8V3h3Z"
                        />
                      </svg>
                    </a>
                  ) : null}
                  {s.contact.whatsappChannel ? (
                    <a href={s.contact.whatsappChannel} target="_blank" rel="noopener" aria-label="Canal no WhatsApp">
                      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"
                        />
                      </svg>
                    </a>
                  ) : null}
                  {s.contact.telegram ? (
                    <a href={`https://t.me/${s.contact.telegram}`} target="_blank" rel="noopener" aria-label="Canal no Telegram">
                      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M21.4 4.3 2.9 11.4c-1.3.5-1.2 1.2-.2 1.5l4.7 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.5l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.8-1.5-1.3ZM9.9 14.8l-.4 3.9-1.5-4.8 10.6-6.7-8.7 7.6Z"
                        />
                      </svg>
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
            <nav className="foot-cols" aria-label="Rodapé">
              <div className="foot-col">
                <h2>Ofertas</h2>
                <Link href="/cupons">Cupons de desconto</Link>
                <Link href="/datas">Calendário de promoções</Link>
                <Link href="/precos">Guias de preço</Link>
                <Link href="/lojas">Qual loja é mais barata</Link>
              </div>
              <div className="foot-col">
                <h2>O site</h2>
                <Link href="/como-funciona">Como funciona</Link>
                <Link href="/quem-somos">Quem somos</Link>
                <Link href="/contato">Contato</Link>
                <Link href="/mapa-do-site">Mapa do site</Link>
              </div>
              <div className="foot-col">
                <h2>Privacidade</h2>
                <Link href="/politica-de-privacidade">Política de privacidade</Link>
                <Link href="/termos-de-uso">Termos de uso</Link>
                <CookiePrefsLink />
              </div>
            </nav>
          </div>
          <div className="wrap foot-bottom">
            <p className="foot-disclosure">
              Alguns links são de afiliado: se você comprar por eles, a loja nos paga uma comissão e o preço para você não muda.
              Isso não influencia o veredito, calculado só pelo histórico. Preços coletados automaticamente e sujeitos a mudança:
              confira o valor final na loja.
            </p>
            <div className="foot-legal">
              <p>
                © {year} {s.legal.ownerName || s.siteName}
                {s.legal.document ? ` · ${s.legal.document}` : ""}
                {" · "}
                <a href="https://adamlabs.com.br" target="_blank" rel="noopener" className="foot-adam">
                  Um projeto <strong>ADAM Labs</strong>
                </a>
              </p>
                {s.seals.safeBrowsing || s.seals.html ? (
                  <div className="foot-seals" aria-label="Selos de confiança">
                    {s.seals.safeBrowsing ? (
                      <a
                        className="seal"
                        href={`https://transparencyreport.google.com/safe-browsing/search?url=${encodeURIComponent(
                          SITE_URL.replace(/^https?:\/\//, "")
                        )}&hl=pt_BR`}
                        target="_blank"
                        rel="noopener"
                        title="Abre a verificação do Google sobre este site"
                      >
                        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
                          <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" fill="#146C2E" />
                          <path d="m8.5 12.2 2.4 2.4 4.8-5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span>
                          <strong>Navegação segura</strong>
                          <small>Ver relatório do Google</small>
                        </span>
                      </a>
                    ) : null}
                    {s.seals.html ? (
                      <div className="seal-custom" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: s.seals.html }} />
                    ) : null}
                  </div>
                ) : null}
            </div>
          </div>
        </footer>
        <ClickTracker />
        {s.gam.enabled && s.gam.mode === "parceiro" ? <PartnerAds html={s.gam.partnerScript} /> : null}
        <BodyEndInjections s={s} />
        <PageTracker />
      <CookieConsent />
      </body>
    </html>
  );
}
