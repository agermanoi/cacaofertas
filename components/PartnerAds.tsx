"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

declare global {
  interface Window {
    /** API opcional do parceiro para preencher os espaços de uma página nova (navegação sem recarregar). */
    taglovers?: { reload?: () => void; refresh?: () => void };
  }
}

/**
 * Modo parceiro (ex.: TagLovers): carrega o script do parceiro e cuida da troca de página.
 *
 * 1. O script entra só depois que a página termina de montar no navegador (hidratação). Colado
 *    direto no <head>, ele às vezes rodava antes (com o script em cache) e mexia nos espaços que o
 *    React ainda ia montar: o React refazia o trecho e apagava o anúncio, ou o script não achava o
 *    espaço ("Selector not found"). Não carrega no /admin.
 * 2. Troca de página: o site navega sem recarregar, e o script do parceiro só lê os espaços uma vez.
 *    A cada página nova o site dispara o evento "co:adslots" com a lista de espaços e chama
 *    window.taglovers.reload() se existir. Se o parceiro não tiver essa função, os links internos
 *    passam a recarregar a página inteira, para os anúncios da página nova serem pedidos.
 */
export function PartnerAds({ html }: { html: string }) {
  const path = usePathname() || "/";
  const first = useRef(true);

  // 1. carrega o script uma vez, depois da hidratação
  useEffect(() => {
    if (location.pathname.startsWith("/admin") || !html.trim()) return;
    if ((window as any).__coPartnerLoaded) return;
    (window as any).__coPartnerLoaded = true;
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    tpl.content.childNodes.forEach((node) => {
      if (!(node instanceof Element)) return;
      if (node.tagName === "SCRIPT") {
        const s = document.createElement("script");
        for (const a of Array.from(node.attributes)) s.setAttribute(a.name, a.value);
        if (!node.hasAttribute("src")) s.textContent = node.textContent;
        else s.async = true;
        document.head.appendChild(s);
      } else if (["LINK", "META", "STYLE", "NOSCRIPT"].includes(node.tagName)) {
        document.head.appendChild(node.cloneNode(true));
      }
    });
  }, [html]);

  // 2. página nova sem recarregar: avisa o parceiro
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (path.startsWith("/admin")) return;
    const t = window.setTimeout(() => {
      const slots = Array.from(document.querySelectorAll<HTMLElement>(".ad-slot[id]")).map((el) => el.id);
      window.dispatchEvent(new CustomEvent("co:adslots", { detail: { path, slots } }));
      const api = window.taglovers;
      try {
        (api?.reload || api?.refresh)?.call(api);
      } catch {
        /* parceiro com erro: segue sem anúncio nesta página */
      }
    }, 50);
    return () => window.clearTimeout(t);
  }, [path]);

  // sem API do parceiro: links internos recarregam a página inteira
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (window.taglovers?.reload || window.taglovers?.refresh) return;
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (/^\/(go|c|api|admin)\//.test(url.pathname) || url.pathname.startsWith("/admin")) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // âncora na mesma página
      e.preventDefault();
      e.stopPropagation();
      location.assign(url.href);
    }
    if (location.pathname.startsWith("/admin")) return;
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return null;
}
