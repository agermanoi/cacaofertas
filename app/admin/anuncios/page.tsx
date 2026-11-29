import { Flash } from "@/components/admin/Flash";
import { getSettings } from "@/lib/settings";
import { saveAds } from "./actions";
import { FORMATS, POSITIONS, sizesLabel } from "@/lib/ad-formats";
import CopyButton from "@/components/admin/CopyButton";

type Props = { searchParams: Promise<{ ok?: string; erro?: string }> };

export default async function AdsPage({ searchParams }: Props) {
  const { ok, erro } = await searchParams;
  const s = await getSettings();
  const status = !s.gam.enabled
    ? "Anúncios desligados: os espaços ficam escondidos no site."
    : s.gam.mode === "parceiro"
    ? `Ligados pelo parceiro${s.gam.partnerScript ? "" : " (falta colar o script do parceiro)"}.`
    : `Ligados pelo Google Ad Manager, rede ${s.gam.networkCode}${s.gam.parentAdUnit ? `, ad unit pai ${s.gam.parentAdUnit}` : ""}.`;
  const adsLines = s.adsTxt.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).length;

  return (
    <div className="wrap admin-page">
      <div className="admin-bar">
        <div>
          <h1>Anúncios</h1>
          <p className="admin-sub">
            {status} ads.txt com {adsLines} {adsLines === 1 ? "linha" : "linhas"}.
          </p>
        </div>
      </div>
      <Flash ok={ok} erro={erro} />

      <form action={saveAds} className="admin-form">
        <fieldset id="gam">
          <legend>Configuração</legend>
          <label className="check">
            <input type="checkbox" name="gam_enabled" defaultChecked={s.gam.enabled} /> Exibir anúncios no site
          </label>
          <div className="field">
            <span className="label-like">Quem entrega os anúncios</span>
            <label className="check">
              <input type="radio" name="gam_mode" value="gam" defaultChecked={s.gam.mode !== "parceiro"} /> Google Ad Manager (o site chama o GAM com
              o código da rede abaixo)
            </label>
            <label className="check">
              <input type="radio" name="gam_mode" value="parceiro" defaultChecked={s.gam.mode === "parceiro"} /> Parceiro (TagLovers ou outro): o
              site só cria os espaços e o script do parceiro preenche
            </label>
            <p className="hint">
              No modo parceiro, cole o script dele no campo <strong>Script do parceiro</strong> abaixo e passe a lista de espaços. Os campos do
              GAM não são usados; um espaço que o parceiro não preencher em 10 segundos fica escondido.
            </p>
          </div>
          <div className="field">
            <label htmlFor="gam_partner">Script do parceiro (modo parceiro)</label>
            <textarea
              id="gam_partner"
              name="gam_partner"
              rows={6}
              className="code"
              defaultValue={s.gam.partnerScript}
              spellCheck={false}
              placeholder={'<script async src="https://…/tag.js"></script>'}
            />
            <p className="hint">Entra no &lt;head&gt; de todas as páginas, só quando o modo parceiro estiver ligado.</p>
          </div>
          <h3>Google Ad Manager</h3>
          <div className="field-row">
            <div className="field">
              <label htmlFor="gam_network">Código da rede</label>
              <input id="gam_network" name="gam_network" inputMode="numeric" defaultValue={s.gam.networkCode} placeholder="21234567890" autoComplete="off" />
              <p className="hint">Em Admin → Configurações globais da rede, no GAM.</p>
            </div>
            <div className="field">
              <label htmlFor="gam_parent">Ad unit pai (opcional)</label>
              <input id="gam_parent" name="gam_parent" defaultValue={s.gam.parentAdUnit} placeholder="cacaofertas" autoComplete="off" />
              <p className="hint">O código do ad unit, não o nome. Pode ter níveis: cacaofertas/site. Vazio = cada posição é um ad unit na raiz da rede.</p>
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="gam_refresh">Refresh (segundos)</label>
              <input id="gam_refresh" name="gam_refresh" type="number" min={0} max={600} step={5} defaultValue={s.gam.refreshSeconds} />
              <p className="hint">Mínimo 30. Use 0 para desligar. Só atualiza anúncio já visto e ainda visível na tela.</p>
            </div>
            <div className="field">
              <span className="label-like">Opções</span>
              <label className="check">
                <input type="checkbox" name="gam_lazy" defaultChecked={s.gam.lazyLoad} /> Lazy load (carrega perto de aparecer na tela)
              </label>
              <label className="check">
                <input type="checkbox" name="gam_child" defaultChecked={s.gam.childUnits} /> Um ad unit filho por posição
              </label>
            </div>
          </div>
          <p className="hint">
            {!s.gam.parentAdUnit
              ? "Ad units usados: /rede/posição (crie um ad unit para cada posição abaixo, com o mesmo código)."
              : s.gam.childUnits
              ? "Ad units usados: /rede/pai/posição (crie um filho para cada posição abaixo)."
              : "Todos os espaços usam o ad unit pai. A posição vai na segmentação pos=… (crie a chave “pos” no GAM)."}{" "}
            Toda solicitação leva também as chaves <code>formato</code>, <code>pagina</code> e <code>refresh</code> (0 na primeira exibição).
          </p>

          <details className="gam-details">
            <summary>Espaços de anúncio do site ({POSITIONS.length})</summary>
            <p className="hint">
              Cada espaço é um <code>&lt;div id=&quot;ad-…&quot; class=&quot;ad-slot ad-…&quot;&gt;</code> (id e classe com o mesmo nome) com <code>data-ad-slot</code> (posição) e <code>data-ad-format</code>{" "}
              (formato). É essa a lista para passar a um parceiro.{" "}
              <CopyButton
                text={[
                  "id;classe;posicao;onde;formato;desktop;tablet;celular",
                  ...POSITIONS.map((p) => {
                    const f = FORMATS[p.format];
                    return [`#ad-${p.id}`, `.ad-${p.id}`, p.id, p.where, p.format, sizesLabel(f.desktop), sizesLabel(f.tablet), sizesLabel(f.mobile)].join(";");
                  }),
                ].join("\n")}
                label="Copiar lista (CSV)"
              />
            </p>
            <div className="table-scroll">
              <table className="admin-table gam-table">
                <thead>
                  <tr>
                    <th scope="col">Posição</th>
                    <th scope="col">Elemento</th>
                    <th scope="col">Ad unit (modo GAM)</th>
                    <th scope="col">Desktop</th>
                    <th scope="col">Celular</th>
                  </tr>
                </thead>
                <tbody>
                  {POSITIONS.map((p) => {
                    const f = FORMATS[p.format];
                    const unit = s.gam.parentAdUnit
                      ? `/${s.gam.networkCode || "REDE"}/${s.gam.parentAdUnit}${s.gam.childUnits ? `/${p.id}` : ""}`
                      : `/${s.gam.networkCode || "REDE"}/${p.id}`;
                    return (
                      <tr key={p.id}>
                        <td>
                          <code>{p.id}</code>
                          <br />
                          <small className="muted">{p.where}</small>
                        </td>
                        <td>
                          <code>#ad-{p.id}</code>
                          <br />
                          <code>.ad-{p.id}</code>
                        </td>
                        <td>
                          <code>{unit}</code>
                          {!s.gam.childUnits ? (
                            <>
                              <br />
                              <small className="muted">pos={p.id}</small>
                            </>
                          ) : null}
                        </td>
                        <td>{sizesLabel(f.desktop)}</td>
                        <td>{sizesLabel(f.mobile)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="hint">Tablet (768 a 1023 px) usa os tamanhos de desktop até 728 px de largura.</p>
          </details>
        </fieldset>

        <fieldset id="ads-txt">
          <legend>ads.txt</legend>
          <div className="field">
            <label htmlFor="ads_txt">Conteúdo do arquivo cacaofertas.com.br/ads.txt</label>
            <textarea
              id="ads_txt"
              name="ads_txt"
              rows={8}
              className="code"
              defaultValue={s.adsTxt}
              spellCheck={false}
              placeholder={"google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0"}
            />
            <p className="hint">
              Uma linha por vendedor, do jeito que a rede de anúncios (AdSense, Ad Manager etc.) passar. Depois de salvar, confira
              em <a href="/ads.txt" target="_blank" rel="noopener">/ads.txt</a>.
            </p>
          </div>
        </fieldset>

        <div className="form-actions">
          <button type="submit" className="btn">
            Salvar anúncios
          </button>
        </div>
      </form>
    </div>
  );
}
