// Elektřina, vlastní práce a výnosnost. Čisté výpočty bez obrazovky a databáze.
import { plusDny } from './logic.js';

const DNU_MESIC = 30.4375;

/* ---------- sazby ---------- */
// {od, kwh, hodina, obchod}: Kč za kWh, za hodinu práce a za vejce v obchodě. Před první zadanou hodnotou platí ta první.
export function sazba(stav, co, den) {
  const v = stav.sazby.filter((z) => Number.isFinite(z[co])).sort((a, b) => (a.od < b.od ? -1 : 1));
  if (v.length) return (v.filter((z) => z.od <= den).pop() || v[0])[co];
  return co === 'hodina' ? stav.hodina || 0 : co === 'obchod' ? stav.cena || 0 : 0;
}
export const maSazbu = (stav, co) => stav.sazby.some((z) => Number.isFinite(z[co]));

/* ---------- co běží pravidelně ---------- */
// Jen část roku: od měsíce do měsíce včetně, i přes Nový rok.
const vSezone = (p, den) => { if (!p.mesOd || !p.mesDo) return true; const m = +den.slice(5, 7); return p.mesOd <= p.mesDo ? m >= p.mesOd && m <= p.mesDo : m >= p.mesOd || m <= p.mesDo; };
export const bezi = (p, den) => p.od <= den && (!p.do || den <= p.do) && vSezone(p, den);
export const kwhDenne = (p) => (p.kwh ? p.kwh / DNU_MESIC : (p.w || 0) * (p.h || 0) / 1000);
export const hodinDenne = (p) => (p.minut || 0) / 60 / { d: 1, t: 7, m: DNU_MESIC }[p.jak || 'd'];

export function provozZaMesic(stav, mesic, ted) {
  const r = { kwh: 0, elektrina: 0, hodin: 0, prace: 0 }, v = Object.values(stav.prubezne);
  if (!v.length) return r;
  for (let d = mesic + '-01'; d.slice(0, 7) === mesic && d <= ted; d = plusDny(d, 1)) for (const p of v) {
    if (!bezi(p, d)) continue;
    if (p.druh === 'elektrina') { const n = kwhDenne(p); r.kwh += n; r.elektrina += n * sazba(stav, 'kwh', d); }
    else { const n = hodinDenne(p); r.hodin += n; r.prace += n * sazba(stav, 'hodina', d); }
  }
  return r;
}

/* ---------- odpisy ---------- */
export const KURNIK = 'Kurník a stavby';
// Věci na dva roky a déle: kolik už je odepsáno a kolik zbývá k dnešku.
export function odpis(n, den) {
  const [r, m] = n.den.split('-').map(Number), [r2, m2, d2] = den.split('-').map(Number), dnu = new Date(Date.UTC(r2, m2, 0)).getUTCDate();
  const hotovo = Math.min(1, Math.max(0, (r2 * 12 + m2 - r * 12 - m + d2 / dnu) / (n.mesicu || 1)));
  return { odepsano: n.castka * hotovo, zbyva: n.castka * (1 - hotovo), podil: hotovo };
}

/* ---------- výnosnost ---------- */
const JEN_PRODEJ = ['Doprava', 'Obaly']; // tohle vejce snědená doma nestojí
export const PRACE = 'Řidič';
// Rozdělí náklady mezi prodaná vejce a ta, která si rodina nechala. Ta se berou za to, co opravdu stála, takže na prodeji nevydělají ani neprodělají.
export function vynosnost(stav, r, den) {
  const dobrych = r.zatim - r.rozbite, na = (kc, ks) => (ks > 0 ? kc / ks : 0);
  const prodejni = JEN_PRODEJ.reduce((n, d) => n + (r.druhy[d] || 0), 0);
  // Jednorázový výdaj patří celému měsíci, průběžné náklady dnům do dneška, krmivo dnům, kdy se zapisovalo.
  const jednou = Math.max(0, r.jednorazove - prodejni), prubezne = r.naklady - r.krmivo.kc - r.jednorazove;
  const naSnesene = na(jednou, r.sneseno) + na(prubezne, r.zatim) + na(r.krmivo.kc, r.krmivo.vejce);
  r.naVejce = dobrych > 0 ? naSnesene * r.zatim / dobrych : 0;
  const obchod = sazba(stav, 'obchod', den);
  r.domaKc = r.doma * r.naVejce; r.rozdanoKc = r.rozdano * r.naVejce;
  r.domaObchod = r.doma * obchod; r.uspora = r.domaObchod - r.domaKc;
  r.nakladyProdej = r.naklady - r.domaKc - r.rozdanoKc;
  r.zisk = r.trzby - r.nakladyProdej;
  r.prinos = r.zisk + r.uspora - r.rozdanoKc;
  r.poPraci = r.prinos - r.prace;
  return r;
}
