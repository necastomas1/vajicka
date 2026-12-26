// Průměrná cena nafty v ČR. Soubor nafta.json obnovuje GitHub z otevřených dat ČSÚ (CC BY 4.0).
const platna = (n) => (n && n.cena >= 10 && n.cena <= 200 && /^\d{4}-\d\d-\d\d$/.test(n.den) ? { cena: +n.cena, den: n.den } : null);

// Na GitHub Pages se čte rovnou z repozitáře, protože stránka se po automatické změně nemusí znovu sestavit.
export function adresy({ hostname, pathname }) {
  const m = hostname.match(/^([a-z0-9-]+)\.github\.io$/i), repo = pathname.split('/')[1];
  return [...(m && repo && !repo.includes('.') ? [`https://raw.githubusercontent.com/${m[1]}/${repo}/main/nafta.json`] : []), './nafta.json'];
}
export async function nactiNaftu(misto = location) {
  const ceny = await Promise.all(adresy(misto).map(async (u) => {
    try { const o = await fetch(u, { cache: 'no-cache', signal: AbortSignal.timeout(8000) }); return o.ok ? platna(await o.json()) : null; } catch { return null; }
  }));
  return ceny.filter(Boolean).sort((a, b) => (a.den < b.den ? 1 : -1))[0] || null;
}
