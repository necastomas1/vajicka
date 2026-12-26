// Vyrobí ze státního registru adres RÚIAN (ČÚZK, CC BY 4.0) malé soubory pro našeptávač adres.
// Spouští se samo přes .github/workflows/adresy.yml. Použití: node adresy.mjs <složka s CSV> <kam> <den dat>
import { readdir, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const STRED = [49.239, 16.254], OKRUH = 50; // Stanoviště, km vzdušnou čarou
const VELKA = 5000; // větší obec se rozdělí po částech, ať telefon nestahuje celé Brno

// S-JTSK (Křovák) → WGS84, přesnost kolem metru.
export function naWgs(y, x) {
  const r = Math.PI / 180, a = 6377397.155, e2 = 0.006674372230614, e = Math.sqrt(e2), fi0 = 49.5 * r, uq = (59 + 42 / 60 + 42.69689 / 3600) * r, s0 = 78.5 * r;
  const alfa = Math.sqrt(1 + e2 * Math.cos(fi0) ** 4 / (1 - e2)), u0 = Math.asin(Math.sin(fi0) / alfa), g = (f) => ((1 + e * Math.sin(f)) / (1 - e * Math.sin(f))) ** (alfa * e / 2);
  const k = Math.tan(u0 / 2 + Math.PI / 4) / Math.tan(fi0 / 2 + Math.PI / 4) ** alfa * g(fi0), n = Math.sin(s0);
  const ro0 = 0.9999 * a * Math.sqrt(1 - e2) / (1 - e2 * Math.sin(fi0) ** 2) / Math.tan(s0), ro = Math.hypot(x, y), d = Math.atan2(y, x) / n;
  const s = 2 * (Math.atan((ro0 / ro) ** (1 / n) * Math.tan(s0 / 2 + Math.PI / 4)) - Math.PI / 4);
  const u = Math.asin(Math.sin(uq) * Math.sin(s) - Math.cos(uq) * Math.cos(s) * Math.cos(d)), v = Math.asin(Math.cos(s) * Math.sin(d) / Math.cos(u));
  let f = u; const la = (42.5 - 17 - 40 / 60) * r - v / alfa;
  for (let i = 0; i < 9; i++) f = 2 * (Math.atan(k ** (-1 / alfa) * Math.tan(u / 2 + Math.PI / 4) ** (1 / alfa) * ((1 + e * Math.sin(f)) / (1 - e * Math.sin(f))) ** (e / 2)) - Math.PI / 4);
  // Besselův elipsoid → WGS84
  const N = a / Math.sqrt(1 - e2 * Math.sin(f) ** 2), X = N * Math.cos(f) * Math.cos(la), Y = N * Math.cos(f) * Math.sin(la), Z = N * (1 - e2) * Math.sin(f);
  const sek = r / 3600, rx = 4.998 * sek, ry = 1.587 * sek, rz = 5.261 * sek, m = 1 + 3.56e-6;
  const X2 = 570.8 + m * (X - rz * Y + ry * Z), Y2 = 85.7 + m * (rz * X + Y - rx * Z), Z2 = 462.8 + m * (-ry * X + rx * Y + Z);
  const A = 6378137, E2 = 0.00669437999014, p = Math.hypot(X2, Y2); let F = Math.atan2(Z2, p * (1 - E2));
  for (let i = 0; i < 6; i++) F = Math.atan2(Z2 + E2 * A / Math.sqrt(1 - E2 * Math.sin(F) ** 2) * Math.sin(F), p);
  return [F / r, Math.atan2(Y2, X2) / r];
}
const vzdalenost = ([a, b], [c, d]) => Math.hypot((a - c) * 111.2, (b - d) * 111.2 * Math.cos(49.2 * Math.PI / 180));

// Jeden soubor = jedna obec. Vrátí adresy v okruhu.
export function prectiObec(csv) {
  const [hlava, ...radky] = csv.split(/\r?\n/), sl = hlava.split(';'), i = (n) => { const x = sl.indexOf(n); if (x < 0) throw new Error(`V registru chybí sloupec „${n}“, možná změnili formát.`); return x; };
  const c = { kod: i('Kód obce'), obec: i('Název obce'), castKod: i('Kód části obce'), cast: i('Název části obce'), ulice: i('Název ulice'), typ: i('Typ SO'), cp: i('Číslo domovní'), co: i('Číslo orientační'), znak: i('Znak čísla orientačního'), psc: i('PSČ'), y: i('Souřadnice Y'), x: i('Souřadnice X') };
  return radky.filter(Boolean).map((t) => t.split(';')).filter((p) => p[c.y] && p[c.x]).map((p) => ({
    kod: p[c.kod], obec: p[c.obec], castKod: p[c.castKod], cast: p[c.cast], ulice: p[c.ulice], psc: p[c.psc],
    cislo: (p[c.typ].startsWith('č.ev') ? 'ev. ' : '') + p[c.cp] + (p[c.co] ? '/' + p[c.co] + p[c.znak] : ''), bod: naWgs(+p[c.y], +p[c.x]),
  })).filter((x) => vzdalenost(x.bod, STRED) <= OKRUH);
}

const cesky = new Intl.Collator('cs', { numeric: true }).compare;
// Seznam ulic pro hledání a zvlášť čísla domů s polohou po obcích (u velkých po částech).
export function sestav(obce, den) {
  const soubory = {}, seznam = [];
  const jmena = {}; for (const v of obce) if (v.length) jmena[v[0].obec] = (jmena[v[0].obec] || 0) + 1;
  for (const v of obce.filter((x) => x.length).sort((a, b) => b.length - a.length || cesky(a[0].obec, b[0].obec))) {
    const casti = Map.groupBy(v, (a) => a.castKod), delit = v.length > VELKA;
    seznam.push([v[0].obec, jmena[v[0].obec] > 1 ? v[0].psc : '', [...casti].map(([kc, adr]) => {
      const soubor = delit ? `${v[0].kod}-${kc}` : v[0].kod, ulice = Map.groupBy(adr, (a) => a.ulice);
      for (const [u, d] of ulice) (soubory[soubor] ||= {})[`${kc}|${u}`] = d.sort((a, b) => cesky(a.cislo, b.cislo)).flatMap((a) => [a.cislo, Math.round(a.bod[0] * 1e5), Math.round(a.bod[1] * 1e5)]);
      return [adr[0].cast, kc, soubor, [...ulice.keys()].sort(cesky)];
    }).sort((a, b) => cesky(a[0], b[0]))]);
  }
  return { seznam: { den, zdroj: 'RÚIAN, ČÚZK, CC BY 4.0', obce: seznam }, soubory };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , odkud, kam, den] = process.argv, dec = new TextDecoder('windows-1250'), obce = [];
  for (const f of (await readdir(odkud, { recursive: true })).filter((x) => /\.csv$/i.test(x))) obce.push(prectiObec(dec.decode(await readFile(join(odkud, f)))));
  const { seznam, soubory } = sestav(obce, den), pocet = obce.reduce((n, v) => n + v.length, 0);
  if (pocet < 100000) throw new Error(`Jen ${pocet} adres, to nesedí. Nechávám stará data.`);
  await rm(kam, { recursive: true, force: true }); await mkdir(kam, { recursive: true });
  await writeFile(join(kam, 'seznam.json'), JSON.stringify(seznam));
  for (const [k, v] of Object.entries(soubory)) await writeFile(join(kam, k + '.json'), JSON.stringify(v));
  console.log(`${pocet} adres, ${seznam.obce.length} obcí, ${Object.keys(soubory).length} souborů, data k ${den}`);
}
