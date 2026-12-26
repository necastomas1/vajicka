// Plánování rozvozu: kde zákazník je, v jakém pořadí jet a které dny spojit.
import { MISTA } from './mista.js';
import { plusDny, rozdilDnu, denCasu, zakaznikSlibu, novaChyba } from './logic.js';

const zjednodus = (t) => ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const BRNO = MISTA.Brno[0];
// Názvy k hledání, i zkráceně: „Náměšť“ místo „Náměšť nad Oslavou“.
const NAZVY = Object.entries(MISTA).flatMap(([n, b]) => {
  const kratce = n.replace(/ (nad|u|na|pod) .*/, '');
  return [{ klic: zjednodus(n), n, b }, ...(kratce !== n ? [{ klic: zjednodus(kratce), n, b }] : [])];
});

// Odhad skutečných kilometrů: vzdušná vzdálenost a 30 % navíc za zatáčky.
export function km(a, b) {
  const r = Math.PI / 180, s = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s)) * 1.3;
}

// Najde v adrese obec nebo část Brna. Stejných názvů je víc, bere se nejbližší.
export function mistoZAdresy(adresa, odkud = BRNO) {
  const a = zjednodus(zjednodus(adresa).replace(' brno venkov ', ' ')), vBrne = a.includes(' brno '), k = vBrne ? BRNO : odkud;
  const nalez = NAZVY.filter((x) => x.n !== 'Brno' && a.includes(x.klic)).flatMap((x) => x.b.map((b) => ({ n: x.n, b, delka: x.klic.length, d: km(k, b) })))
    .filter((x) => !vBrne || x.d < 20).sort((x, y) => y.delka - x.delka || x.d - y.d)[0];
  return nalez ? { nazev: nalez.n, bod: nalez.b } : vBrne ? { nazev: 'Brno', bod: BRNO } : null;
}

// Uložená poloha platí, dokud se nezmění adresa. Jinak odhad podle obce.
export function poloha(kdo, odkud) {
  if (!kdo?.adresa) return null;
  if (kdo.poloha?.pro === kdo.adresa) return { bod: [kdo.poloha.lat, kdo.poloha.lon], presne: true, nazev: '' };
  const m = mistoZAdresy(kdo.adresa, odkud);
  return m ? { ...m, presne: false } : null;
}

export const delka = (start, body) => (body.length ? [start, ...body, start].reduce((n, b, i, v) => (i ? n + km(v[i - 1], b) : 0), 0) : 0);

// Nejkratší okruh ze startu a zpět: nejbližší soused z každého začátku a vylepšování otáčením úseků.
export function trasa(start, body) {
  if (body.length < 2) return body.map((_, i) => i);
  const d = (v) => delka(start, v.map((i) => body[i]));
  let nej = null, nejKm = Infinity;
  for (let prvni = 0; prvni < body.length; prvni++) {
    let v = [prvni], zbyva = body.map((_, i) => i).filter((i) => i !== prvni);
    while (zbyva.length) { const od = body[v[v.length - 1]]; zbyva.sort((a, b) => km(od, body[a]) - km(od, body[b])); v.push(zbyva.shift()); }
    let delkaV = d(v);
    for (let lepsi = true; lepsi;) {
      lepsi = false;
      for (let i = 0; i < v.length; i++) for (let j = 0; j < v.length; j++) {
        if (i === j) continue;
        const presun = v.filter((_, k) => k !== i); presun.splice(j, 0, v[i]);
        for (const w of [presun, ...(i < j ? [[...v.slice(0, i), ...v.slice(i, j + 1).reverse(), ...v.slice(j + 1)]] : [])]) {
          const x = d(w); if (x < delkaV - 1e-6) { v = w; delkaV = x; lepsi = true; }
        }
      }
    }
    if (delkaV < nejKm - 1e-6) { nej = v; nejKm = delkaV; }
  }
  return nej;
}

// Náklady cesty: nafta podle kilometrů, řidič podle času jízdy a předávání.
export function cenaCesty(stav, km, zastavek, nafta) {
  const hodin = km / (stav.rychlost || 50) + zastavek * stav.minut / 60;
  const v = { nafta: km * stav.spotreba / 100 * nafta, ridic: hodin * stav.hodina, hodin };
  return { ...v, celkem: v.nafta + v.ridic };
}

// Kolik přidá jedna zastávka k tomu, co se ten den už veze. Předané sliby se nepočítají, tam se už jelo.
export function cestaNavic(stav, dnes, { id = null, zid = null, den, bod }, nafta) {
  const start = poloha(stav.start)?.bod; if (!start || !bod || !den) return null;
  const jine = Object.entries(stav.sliby).filter(([k, s]) => k !== id && s.dovoz && !s.predano && denJizdy(s, dnes) === den)
    .map(([k, s]) => { const z = zakaznikSlibu(stav, s); return { kdo: z || k, bod: poloha(stav.zakaznici[z], start)?.bod }; });
  const okruh = (b) => delka(start, trasa(start, b).map((i) => b[i])), body = jine.filter((x) => x.bod).map((x) => x.bod);
  const uzTam = !!zid && jine.some((x) => x.kdo === zid), navic = uzTam ? 0 : Math.max(0, okruh([...body, bod]) - okruh(body));
  return { km: navic, jinych: new Set(jine.map((x) => x.kdo)).size, uzTam, ...cenaCesty(stav, navic, uzTam ? 0 : 1, nafta) };
}

const denJizdy = (s, dnes) => (s.predano ? denCasu(s.predano) : s.den < dnes ? dnes : s.den);

// Rozvozy po dnech. Vyřízený rozvoz zůstane týden, dokud se nezapíše cesta do nákladů.
export function rozvozy(stav, dnes) {
  const start = poloha(stav.start)?.bod || null, dny = {};
  for (const [id, s] of Object.entries(stav.sliby)) {
    if (!s.dovoz) continue;
    const zid = zakaznikSlibu(stav, s), z = stav.zakaznici[zid], den = denJizdy(s, dnes);
    (dny[den] ||= []).push({ id, s, zid, z, p: poloha(z, start || BRNO) });
  }
  return Object.entries(dny).map(([den, vse]) => {
    const r = stav.rozvozy[den] || {}, zname = vse.filter((x) => x.p).sort((a, b) => a.s.vytvoreno - b.s.vytvoreno);
    const nej = start ? trasa(start, zname.map((x) => x.p.bod)).map((i) => zname[i]) : zname;
    const nezname = vse.filter((x) => !x.p), automaticky = [...nej, ...nezname];
    const misto = (x) => { const i = r.poradi.indexOf(x.id); return i < 0 ? 1e6 : i; };
    const zastavky = r.poradi ? [...automaticky].sort((a, b) => misto(a) - misto(b)) : automaticky;
    const body = (v) => v.filter((x) => x.p).map((x) => x.p.bod);
    return {
      den, zastavky, mist: new Set(vse.map((x) => x.zid || x.id)).size, kdo: r.kdo || '', rucne: !!r.poradi, nezname: nezname.length,
      km: start ? delka(start, body(zastavky)) : null, nejkratsi: start ? delka(start, body(nej)) : null,
      kusu: vse.reduce((n, x) => n + (x.s.predano ? 0 : x.s.kusu), 0), trzba: vse.reduce((n, x) => n + (+x.s.cena || 0), 0),
      hotovo: vse.every((x) => x.s.predano), zapsano: !!(r.bezNakladu || stav.naklady[r.naklad] || stav.naklady[r.naklad + '-r']),
    };
  }).filter((x) => !x.hotovo || ((stav.spotreba > 0 || stav.hodina > 0) && !x.zapsano && x.km && rozdilDnu(x.den, dnes) <= 7)).sort((a, b) => (a.den < b.den ? -1 : 1));
}

// Přesune sliby na jiný den a zapamatuje si původní termín, dokud se to zákazník nedozví.
export function presun(stav, ids, den) {
  const sliby = { ...stav.sliby };
  for (const id of ids) {
    const s = sliby[id]; if (!s || s.predano) continue;
    const puvodne = s.puvodne || s.den;
    sliby[id] = { ...s, den, puvodne: puvodne === den ? '' : puvodne };
  }
  return { ...stav, sliby };
}

// Najde přesun, který ušetří nejvíc kilometrů a na který budou vejce.
export function navrhSpojeni(stav, dnes, vynechat = new Set()) {
  const start = poloha(stav.start)?.bod; if (!start) return null;
  const dny = rozvozy(stav, dnes).filter((x) => !x.hotovo && x.den >= dnes);
  const okruh = (v) => { const b = v.filter((x) => x.p).map((x) => x.p.bod); return delka(start, trasa(start, b).map((i) => b[i])); };
  const napady = [];
  for (const a of dny) for (const b of dny) {
    if (a.nezname) continue; // zastávka bez známé obce by zkreslila úsporu
    if (a === b || Math.abs(rozdilDnu(a.den, b.den)) > 7) continue;
    const volne = a.zastavky.filter((x) => x.p && !x.s.predano), zmenit = [...volne.map((x) => [x]), ...(volne.length > 1 ? [volne] : [])];
    for (const v of zmenit) {
      const uspora = okruh(a.zastavky) + okruh(b.zastavky) - okruh(a.zastavky.filter((x) => !v.includes(x))) - okruh([...b.zastavky, ...v]);
      const klic = `${v.map((x) => x.id).sort().join()}>${b.den}`;
      if (uspora >= 3 && !vynechat.has(klic)) napady.push({ klic, ids: v.map((x) => x.id), jmena: v.map((x) => x.s.jmeno), z: a.den, na: b.den, uspora, cely: v.length === a.zastavky.length });
    }
  }
  napady.sort((x, y) => y.uspora - x.uspora || x.ids.length - y.ids.length || (x.na < y.na ? -1 : 1));
  return napady.find((x) => !novaChyba(stav, presun(stav, x.ids, x.na), dnes)) || null;
}

// Odkazy do Google Maps. Najednou jde devět zastávek, delší rozvoz se rozdělí.
export function navigace(zastavky, start) {
  const cil = (x) => (x.p?.presne ? x.p.bod.join(',') : x.z.adresa), v = zastavky.filter((x) => !x.s.predano && x.z?.adresa).map(cil), casti = [];
  if (start?.adresa) v.push(start.adresa);
  for (let i = 0; i < v.length; i += 10) {
    const c = v.slice(i, i + 10), p = { api: '1', travelmode: 'driving', destination: c[c.length - 1], ...(c.length > 1 ? { waypoints: c.slice(0, -1).join('|') } : {}) };
    casti.push('https://www.google.com/maps/dir/?' + Object.entries(p).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&'));
  }
  return start?.adresa && v.length === 1 ? [] : casti;
}
