// Našeptávač adres. Hledá se přímo v telefonu v souborech ze složky adresy (RÚIAN, ČÚZK, CC BY 4.0).
// Napsaná adresa se nikam neposílá, stáhne se jen seznam ulic a čísla domů pro danou obec nebo část.
const zjednodus = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const slova = (t) => zjednodus(t).split(' ').filter(Boolean);
// V registru bývá „nám.“, lidé píšou „náměstí“.
const zacina = (s, p) => s.startsWith(p) || (s === 'nam' && p.length > 2 && 'namesti'.startsWith(p));

// Ze seznamu udělá řádky k hledání: ulice, nebo vesnice bez ulic.
export function priprav(seznam) {
  return seznam.obce.flatMap(([obec, psc, casti]) => casti.flatMap(([cast, kod, soubor, ulice]) => ulice.map((u) => {
    const nazev = u || cast;
    return { ulice: u, cast, obec, psc, soubor, klic: `${kod}|${u}`, nazev: slova(nazev), okoli: slova(`${cast} ${obec}`), cely: zjednodus(nazev) };
  })));
}
// Hotová adresa. Bez čísla vrátí i místo, kam číslo dopsat.
export function napis(r, cislo = '') {
  const c = cislo.replace(/^ev\. /, 'č. ev. '), psc = r.psc ? `${r.psc.slice(0, 3)} ${r.psc.slice(3)} ` : '', kde = r.cast.startsWith(r.obec) ? r.cast : `${r.obec}-${r.cast}`;
  const pred = `${r.ulice || r.cast} `, za = r.ulice ? `, ${psc}${kde}` : r.cast !== r.obec ? `, ${psc}${r.obec}` : psc ? `, ${psc.trim()}` : '';
  return { text: pred + c + za, kurzor: pred.length };
}
// Rozdělí text na slova a číslo domu. Číslice z názvu ulice (28. října) patří k ulici.
export function hledej(radky, text) {
  const t = slova(text.replace(/(^|[\s,])\d{3} ?\d{2}(?=$|[\s,])/g, ' ').replace(/č\.\s*(p|ev|o)\./gi, ' ')).filter((x, i) => !(i === 0 && /^ul(ice)?$/.test(x)));
  const pismena = t.filter((x) => !/^\d/.test(x)), cisla = t.filter((x) => /^\d/.test(x)); if (pismena.join('').length < 2) return [];
  const nalez = [];
  for (const r of radky) {
    let body = 0;
    if (!pismena.every((p) => { const n = r.nazev.includes(p) ? 3 : r.nazev.some((s) => zacina(s, p)) ? 2 : r.okoli.includes(p) ? 1.5 : r.okoli.some((s) => s.startsWith(p)) ? 1 : 0; body += n; return n; })) continue;
    if (!r.nazev.some((s) => pismena.some((p) => zacina(s, p)))) { if (r.ulice) continue; }
    const zbyva = [...cisla]; for (const s of r.nazev) { const i = /^\d/.test(s) ? zbyva.indexOf(s) : -1; if (i >= 0) { zbyva.splice(i, 1); body += 3; } }
    if (r.nazev[0].startsWith(t[0])) body += 2;
    if (r.cely === pismena.join(' ')) body += 2;
    nalez.push({ r, body, cislo: zbyva });
  }
  return nalez.sort((a, b) => b.body - a.body);
}
// Čísla domů, která odpovídají napsanému. Sedí popisné i orientační, přesná shoda napřed.
export function vyberCisla(data, hledane) {
  const vse = []; for (let i = 0; i < (data || []).length; i += 3) vse.push({ cislo: data[i], lat: data[i + 1] / 1e5, lon: data[i + 2] / 1e5 });
  const [a, b] = hledane, casti = (x) => x.cislo.toLowerCase().replace('ev. ', '').split('/');
  const shoda = (x) => { const c = casti(x); return x.cislo.startsWith('ev. ') ? (c[0] === a ? 0.5 : 0) : b ? (c[0] === a && c[1]?.startsWith(b) ? (c[1] === b ? 3 : 1) : 0) : c[1] === a ? 3 : c[0] === a ? 2 : c.some((y) => y.startsWith(a)) ? 1 : 0; };
  return vse.map((x) => ({ ...x, shoda: shoda(x) })).filter((x) => x.shoda).sort((x, y) => y.shoda - x.shoda);
}

const stazene = new Map();
function stahni(soubor) {
  if (!stazene.has(soubor)) stazene.set(soubor, fetch(`./adresy/${soubor}.json`).then((o) => { if (!o.ok) throw new Error(`adresy ${o.status}`); return o.json(); }).catch((x) => { stazene.delete(soubor); throw x; }));
  return stazene.get(soubor);
}
let radky = null;
export const nactiSeznam = async () => (radky ||= priprav(await stahni('seznam')));

// Nejvýš šest návrhů: konkrétní domy, a dokud chybí číslo, tak ulice.
export async function navrhy(text) {
  const nalez = hledej(await nactiSeznam(), text); if (!nalez.length) return [];
  const sCislem = nalez.filter((x) => x.cislo.length).slice(0, 8);
  if (!sCislem.length || nalez[0].body > sCislem[0].body) return nalez.slice(0, 6).map(({ r }) => ({ ...napis(r), dum: false }));
  const domy = await Promise.all(sCislem.map(async ({ r, cislo, body }) => vyberCisla((await stahni(r.soubor))[r.klic], cislo).map((c) => ({ text: napis(r, c.cislo).text, dum: true, lat: c.lat, lon: c.lon, poradi: body * 10 + c.shoda }))));
  return domy.flat().sort((a, b) => b.poradi - a.poradi).slice(0, 6);
}
