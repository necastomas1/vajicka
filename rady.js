// Rady: komu nabídnout přebytek a jestli se vyplatí dokoupit slepice. Čisté výpočty bez obrazovky a databáze.
import { rozdilDnu, denCasu, plusMesic, plusDny, snaskaDne, zapsano, zakaznikSlibu, vyhodnot } from './logic.js';
import { krmeniDnu, skladKrmiva, slepic } from './chov.js';

const median = (v) => { const s = [...v].sort((a, b) => a - b), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };

/* ---------- komu nabídnout přebytek ---------- */
// Přebytek je, když jde dnes slíbit víc, než slepice snesou za dva dny.
export const jePrebytek = (stav, den, volnych) => volnych >= Math.max(30, 2 * snaskaDne(stav, den));
const KLID = 7; // tolik dní po nabídce se zákazník znovu nenavrhuje

// Zákazníci, kteří nic slíbeného nemají a nebrali déle, než je u nich zvykem. Napřed ti, kdo se nejvíc zpozdili.
export function komuNabidnout(stav, den) {
  const ceka = new Set(Object.values(stav.opakovani).map((r) => zakaznikSlibu(stav, r))), brali = {}, dluh = {};
  for (const s of Object.values(stav.sliby)) {
    const id = zakaznikSlibu(stav, s); if (!id) continue;
    if (!s.predano) { ceka.add(id); continue; }
    (brali[id] ||= []).push({ den: denCasu(s.predano), kusu: s.kusu });
    if (!s.zaplaceno) dluh[id] = (dluh[id] || 0) + (+s.cena || 0);
  }
  return Object.entries(stav.zakaznici).filter(([id, z]) => !ceka.has(id) && !(z.nabidnuto && rozdilDnu(denCasu(z.nabidnuto), den) < KLID)).map(([id, z]) => {
    const odbery = [...(z.odbery || []), ...(brali[id] || [])].sort((a, b) => (a.den < b.den ? -1 : 1)), dny = [...new Set(odbery.map((o) => o.den))];
    const mezery = dny.slice(1).map((d, i) => rozdilDnu(dny[i], d)), rytmus = mezery.length > 1 ? Math.round(median(mezery)) : null;
    const pred = dny.length ? rozdilDnu(dny.at(-1), den) : null, mez = Math.max(7, rytmus ?? 14);
    return { id, z, pred, rytmus, mez, obvykle: odbery.length ? Math.round(median(odbery.slice(-5).map((o) => o.kusu))) : null, dluh: dluh[id] || 0 };
  }).filter((x) => x.pred === null || x.pred >= x.mez)
    .sort((a, b) => (b.pred === null ? -1 : b.pred / b.mez) - (a.pred === null ? -1 : a.pred / a.mez) || a.z.jmeno.localeCompare(b.z.jmeno, 'cs'));
}

/* ---------- vyplatí se dokoupit slepice? ---------- */
const MESIC = 30.4375, PECE = ['Vitamíny', 'Podestýlka', 'Veterinář'];
// Co jde zjistit z vlastních zápisů. Čeho je málo, to zůstane null a doplní to člověk.
export function podkladyDokupu(stav, den) {
  const od = plusDny(den, -30), r = { na100: null, snaskaZ: '', krmivo: null, dalsi: null, cena: null, cenaZ: '', obaly: 0, cenaKs: null, tydnu: null };
  const nese = Object.keys(stav.denne).filter((d) => d > od && d <= den && zapsano(stav, d) && slepic(stav, d).nesou), nosnic = nese.reduce((n, d) => n + slepic(stav, d).nesou, 0);
  if (nese.length >= 7) { r.na100 = nese.reduce((n, d) => n + stav.denne[d].vejce, 0) / nosnic * 100; r.snaskaZ = 'zapis'; }
  else if (slepic(stav, den).nesou) { r.na100 = snaskaDne(stav, den) / slepic(stav, den).nesou * 100; r.snaskaZ = 'prumer'; }
  // Krmivo: jen dny se skutečným zápisem, na všechny slepice, i ty, co ještě nenesou.
  const krmeni = krmeniDnu(stav, den), sklad = Object.values(skladKrmiva(stav, den)), dny = Object.keys(krmeni).filter((d) => d > od && !krmeni[d].odhad && slepic(stav, d).celkem);
  const kc = dny.reduce((n, d) => n + sklad.reduce((m, s) => m + (s.dny[d]?.kc || 0), 0), 0);
  if (dny.length >= 7 && kc > 0) r.krmivo = kc / dny.reduce((n, d) => n + slepic(stav, d).celkem, 0);
  const ted = den.slice(0, 7), m3 = [2, 1, 0].map((i) => vyhodnot(stav, plusMesic(ted, -i), den)), kusu = m3.reduce((n, m) => n + m.kusu, 0), trzby = m3.reduce((n, m) => n + m.trzby, 0);
  if (kusu && trzby) { r.cena = trzby / kusu; r.cenaZ = 'prodej'; } else if (stav.cena) { r.cena = stav.cena; r.cenaZ = 'cenik'; }
  if (kusu) r.obaly = m3.reduce((n, m) => n + (m.druhy.Obaly || 0), 0) / kusu;
  // Další péče jen z celých měsíců, kdy už se náklady zapisovaly a slepice byly v evidenci.
  const prvni = Object.values(stav.naklady).map((n) => n.den.slice(0, 7)).sort()[0];
  const cele = [3, 2, 1].map((i) => plusMesic(ted, -i)).filter((m) => prvni && m >= prvni && slepic(stav, m + '-15').celkem);
  if (cele.length) r.dalsi = cele.reduce((n, m) => { const v = vyhodnot(stav, m, den); return n + PECE.reduce((k, d) => k + (v.druhy[d] || 0), 0) / slepic(stav, m + '-15').celkem; }, 0) / cele.length;
  const posl = Object.values(stav.slepice).filter((s) => s.cena > 0).sort((a, b) => (a.den < b.den ? 1 : -1))[0];
  if (posl) { r.cenaKs = posl.cena / posl.pocet; r.tydnu = Math.max(0, Math.round(rozdilDnu(posl.den, posl.nese) / 7)); }
  return r;
}

// Počítá jen to, co nové slepice přidají. Kurník, elektřina a vlastní práce tu nejsou.
export function dokup({ pocet, cenaKs, tydnu, roky, na100, krmivo, dalsi = 0, cena, prodano = 100, obaly = 0 }) {
  const dnu = roky * 365.25, nesou = Math.max(0, dnu - tydnu * 7), denVajec = pocet * na100 / 100, podil = prodano / 100, marze = cena - obaly;
  const vejce = denVajec * nesou, trzby = vejce * podil * cena, r = { vejce, tydne: denVajec * 7, trzby, koupe: pocet * cenaKs, krmivo: pocet * krmivo * dnu, dalsi: pocet * dalsi * roky * 12, obaly: vejce * podil * obaly };
  r.zisk = trzby - r.koupe - r.krmivo - r.dalsi - r.obaly;
  r.cenaNejvic = (r.zisk + r.koupe) / pocet; // za kolik nejvýš koupit jednu slepici, aby to vyšlo na nulu
  const denne = pocet * (krmivo + dalsi / MESIC), cisteho = denVajec * podil * marze - denne, dluh = r.koupe + denne * tydnu * 7;
  const zaplaceno = cisteho > 0 ? tydnu * 7 + dluh / cisteho : Infinity;
  r.zaplacenoMesicu = zaplaceno <= dnu ? zaplaceno / MESIC : null;
  const treba = vejce * marze > 0 ? (r.koupe + r.krmivo + r.dalsi) / (vejce * marze) : Infinity; // jakou část vajec navíc je potřeba prodat
  r.staciProdat = treba <= 1 ? treba * 100 : null;
  return r;
}
