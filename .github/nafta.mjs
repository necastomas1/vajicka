// Stáhne z otevřených dat ČSÚ poslední týdenní cenu nafty a uloží ji do nafta.json.
// Spouští se samo přes .github/workflows/nafta.yml.
import { writeFile } from 'node:fs/promises';

const ZDROJ = process.env.NAFTA_ZDROJ || 'https://data.csu.gov.cz/opendata/sady/CENPHMT/distribuce/csv';

const pole = (radek) => [...radek.matchAll(/"((?:[^"]|"")*)"|([^,"]+)|(?<=,)(?=,|$)/g)].map((m) => (m[1] ?? m[2] ?? '').replace(/""/g, '"'));
const pondeli = (tyden) => {
  const [r, t] = tyden.split('-W').map(Number), d = new Date(Date.UTC(r, 0, 4));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + (t - 1) * 7);
  return d.toISOString().slice(0, 10);
};

export function posledniCena(csv) {
  let nej = null;
  for (const radek of csv.split(/\r?\n/)) {
    if (!radek.includes('Motorová nafta') || !radek.includes('6621T')) continue; // 6621T = průměrná cena v Kč/l
    const p = pole(radek), i = p.findIndex((x) => /^\d{4}-W\d\d$/.test(x)), cena = Number(String(p[i + 1]).replace(',', '.'));
    if (i < 0 || !(cena >= 10 && cena <= 200)) continue;
    if (!nej || p[i] > nej.tyden) nej = { cena, tyden: p[i], den: pondeli(p[i]), zdroj: 'ČSÚ' };
  }
  return nej;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const o = await fetch(ZDROJ);
  if (!o.ok) throw new Error(`ČSÚ odpověděl ${o.status}`);
  const v = posledniCena(await o.text());
  if (!v) throw new Error('V datech ČSÚ není cena nafty, možná změnili formát.');
  await writeFile('nafta.json', JSON.stringify(v) + '\n');
  console.log(v);
}
