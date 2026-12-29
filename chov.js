// Slepice, krmivo a denní zápis. Čisté výpočty bez obrazovky a databáze.
import { plusDny, rozdilDnu, denCasu, zapsano, sneseno } from './logic.js';

/* ---------- krmení po dnech ---------- */
const HLEDET = 7, ODHAD_NEJDEL = 14;
const slozeni = (kg) => Object.keys(kg).filter((id) => kg[id] > 0).sort().join('+');

// Co se který den zkrmilo. Vynechaný den se odhadne z posledních zápisů se stejným krmivem, nejdéle 14 dní po posledním.
export function krmeniDnu(stav, den) {
  const zapisy = Object.entries(stav.denne).filter(([d, z]) => z.krmeni && d <= den).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const v = {}; if (!zapisy.length) return v;
  const podle = Object.fromEntries(zapisy), posledni = [];
  for (let d = zapisy[0][0]; d <= den; d = plusDny(d, 1)) {
    if (podle[d]) {
      const kg = Object.fromEntries(Object.entries(podle[d].krmeni).map(([id, x]) => [id, x.kg]));
      v[d] = { kg, odhad: false, cas: podle[d].cas }; posledni.push({ den: d, kg });
    } else if (d < den && rozdilDnu(posledni.at(-1).den, d) <= ODHAD_NEJDEL) {
      const klic = slozeni(posledni.at(-1).kg), stejne = posledni.slice(-HLEDET).filter((x) => slozeni(x.kg) === klic);
      const kg = Object.fromEntries(Object.keys(posledni.at(-1).kg).map((id) => [id, stejne.reduce((n, x) => n + (x.kg[id] || 0), 0) / stejne.length]));
      v[d] = { kg, odhad: true, cas: 0 };
    }
  }
  return v;
}

/* ---------- sklad krmiva ---------- */
const spocteno = new WeakMap(); // stav se nemění, jen nahrazuje, výsledek jde použít znovu
// Zásoba, cena za kg (průměr z nákupů) a náklad po dnech pro každé krmivo.
export function skladKrmiva(stav, den) {
  const uz = spocteno.get(stav) || new Map(); spocteno.set(stav, uz);
  if (uz.has(den)) return uz.get(den);
  const krmeni = krmeniDnu(stav, den), v = {};
  for (const id of Object.keys(stav.krmiva)) {
    const pohyby = Object.values(stav.sklad).filter((p) => p.krmivo === id && p.den <= den);
    const zacatek = [...pohyby.map((p) => p.den), ...Object.keys(krmeni).filter((d) => krmeni[d].kg[id] > 0)].sort()[0];
    let kg = 0, cenaKg = 0; const dny = {};
    for (let d = zacatek; d && d <= den; d = plusDny(d, 1)) {
      // Zápis doplněný zpětně patří na začátek dne, tedy před srovnání skladu.
      const kdy = (cas) => (cas && denCasu(cas) === d ? cas : 0);
      const deje = pohyby.filter((p) => p.den === d).map((p) => ({ ...p, kdy: kdy(p.cas) }));
      if (krmeni[d]?.kg[id] > 0) deje.push({ druh: 'krmeni', kg: krmeni[d].kg[id], kdy: kdy(krmeni[d].cas) });
      deje.sort((a, b) => a.kdy - b.kdy || (a.druh === 'nakup' ? -1 : 1) - (b.druh === 'nakup' ? -1 : 1));
      const den1 = { kg: 0, kc: 0, rozdil: 0 };
      for (const p of deje) {
        if (p.druh === 'nakup') { const doma = Math.max(0, kg); if (p.kg > 0) cenaKg = (doma * cenaKg + (+p.castka || 0)) / (doma + p.kg); kg += p.kg; }
        else if (p.druh === 'krmeni') { kg -= p.kg; den1.kg += p.kg; den1.kc += p.kg * cenaKg; }
        else { den1.rozdil += (kg - p.kg) * cenaKg; kg = p.kg; }
      }
      if (deje.length) dny[d] = den1;
    }
    const nedavno = Object.keys(krmeni).filter((d) => !krmeni[d].odhad && krmeni[d].kg[id] > 0 && rozdilDnu(d, den) <= 14).sort().slice(-HLEDET);
    const denne = nedavno.length ? nedavno.reduce((n, d) => n + krmeni[d].kg[id], 0) / nedavno.length : 0;
    v[id] = { zbyva: kg, cenaKg, dny, denne, vystaci: denne ? Math.max(0, Math.floor(kg / denne + 1e-6)) : null };
  }
  uz.set(den, v);
  return v;
}

// Kolik krmivo stálo v měsíci: co se zkrmilo plus rozdíly při srovnání skladu.
export function krmivoZaMesic(stav, mesic, ted) {
  const r = { kg: 0, kc: 0, vejce: 0, odhadDnu: 0 }; // vejce = snesená ve dnech, kdy se krmilo ze skladu
  if (!Object.keys(stav.krmiva).length) return r;
  for (const s of Object.values(skladKrmiva(stav, ted))) for (const [d, x] of Object.entries(s.dny)) if (d.slice(0, 7) === mesic) { r.kg += x.kg; r.kc += x.kc + x.rozdil; }
  for (const [d, x] of Object.entries(krmeniDnu(stav, ted))) if (d.slice(0, 7) === mesic) { r.vejce += sneseno(stav, d); if (x.odhad) r.odhadDnu++; }
  return r;
}
export const dochazi = (stav, den, dnu = 7) => Object.entries(skladKrmiva(stav, den)).filter(([id, s]) => !stav.krmiva[id].konec && s.vystaci !== null && s.vystaci <= dnu).map(([id, s]) => ({ id, nazev: stav.krmiva[id].nazev, ...s }));

/* ---------- slepice ---------- */
const DNU = { t: 7, m: 30.4375, r: 365.25 };
export const NESE_OD = 150; // slepice začíná nést zhruba v pěti měsících
export const narozeni = (s) => (s.vek === null || s.vek === undefined ? null : plusDny(s.den, -Math.round(s.vek * DNU[s.vekJ])));
export const neseOd = (den, vek, vekJ) => { const n = narozeni({ den, vek, vekJ }); const od = n && plusDny(n, NESE_OD); return od && od > den ? od : den; };
export const zivych = (stav, id, den) => { const s = stav.slepice[id]; return !s || s.den > den ? 0 : Math.max(0, s.pocet - Object.values(stav.ubytky).reduce((n, u) => (u.skupina === id && u.den <= den ? n + u.pocet : n), 0)); };
export function slepic(stav, den) {
  const r = { celkem: 0, nesou: 0 };
  for (const [id, s] of Object.entries(stav.slepice)) { const n = zivych(stav, id, den); r.celkem += n; if (s.nese <= den) r.nesou += n; }
  return r;
}
export function vekSlepic(s, den) {
  const n = narozeni(s); if (!n || den < n) return '';
  const mes = Math.floor(rozdilDnu(n, den) / DNU.m), r = Math.floor(mes / 12), m = mes % 12;
  if (!mes) { const t = Math.floor(rozdilDnu(n, den) / 7); return `${t} ${t === 1 ? 'týden' : t > 1 && t < 5 ? 'týdny' : 'týdnů'}`; }
  return [r && `${r} ${r === 1 ? 'rok' : r < 5 ? 'roky' : 'let'}`, m && `${m} ${m === 1 ? 'měsíc' : m < 5 ? 'měsíce' : 'měsíců'}`].filter(Boolean).join(' ');
}

/* ---------- délka dne ---------- */
// Hodiny od východu do západu slunce pro okolí Brna (49,2° s. š.), přesnost v řádu minut.
export function delkaDne(den) {
  const n = rozdilDnu(den.slice(0, 4) + '-01-01', den) + 1, r = Math.PI / 180, sklon = -23.44 * Math.cos(2 * Math.PI * (n + 10) / 365.25) * r, s = 49.2 * r;
  return 24 / Math.PI * Math.acos((Math.sin(-0.833 * r) - Math.sin(s) * Math.sin(sklon)) / (Math.cos(s) * Math.cos(sklon)));
}

/* ---------- porovnání krmiv ---------- */
// Období, kdy se krmilo stejným krmivem. Počítají se jen dny, kde je zapsané krmení i vejce.
export function obdobiKrmiv(stav, den) {
  const krmeni = krmeniDnu(stav, den), sklad = skladKrmiva(stav, den), useky = [];
  for (const d of Object.keys(krmeni).sort()) {
    const k = krmeni[d], kg = Object.values(k.kg).reduce((n, x) => n + x, 0);
    if (k.odhad || !kg || !zapsano(stav, d)) continue;
    const ids = Object.keys(k.kg).filter((id) => k.kg[id] / kg >= 0.1).sort(), klic = ids.join('+');
    if (useky.at(-1)?.klic !== klic) useky.push({ klic, ids, dny: [] });
    useky.at(-1).dny.push({ den: d, kg, vejce: stav.denne[d].vejce, nesou: slepic(stav, d).nesou, kc: Object.keys(k.kg).reduce((n, id) => n + (sklad[id]?.dny[d]?.kc || 0), 0) });
  }
  const v = []; // jeden nebo dva dny něčeho jiného období nedělí
  useky.forEach((u, i) => {
    if (u.dny.length < 3 && i < useky.length - 1) return;
    if (v.at(-1)?.klic === u.klic) v.at(-1).dny.push(...u.dny); else v.push({ ...u, dny: [...u.dny] });
  });
  return v.map((u, i) => {
    const od = u.dny[0].den, konec = u.dny.at(-1).den, dost = u.dny.length >= 14;
    // Krmivo se projeví se zpožděním, první týden po změně se do snášky nebere.
    const sn = i && dost ? u.dny.filter((x) => rozdilDnu(od, x.den) >= 7) : u.dny, soucet = (p, k) => p.reduce((n, x) => n + x[k], 0);
    const vejce = soucet(sn, 'vejce'), nesou = soucet(sn, 'nesou'), kg = soucet(u.dny, 'kg'), kc = soucet(u.dny, 'kc'), vse = soucet(u.dny, 'vejce'), n = u.dny.length;
    return { ids: u.ids, od, konec, zapisu: n, dost, denne: vejce / sn.length, svetlo: sn.reduce((n, x) => n + delkaDne(x.den), 0) / sn.length, na100: nesou ? vejce / nesou * 100 : null, kgDen: kg / n, kcDen: kc / n, gVejce: vse ? kg * 1000 / vse : null, kcVejce: vse ? kc / vse : null, nesouOd: u.dny[0].nesou, nesouDo: u.dny.at(-1).nesou };
  });
}

/* ---------- denní zápis ---------- */
// Předvyplní krmení z posledního dřívějšího zápisu.
export function predvyplnKrmeni(stav, den) {
  const p = Object.entries(stav.denne).filter(([d, z]) => d < den && z.krmeni && Object.keys(z.krmeni).length).sort((a, b) => (a[0] < b[0] ? 1 : -1))[0];
  const v = p ? Object.entries(p[1].krmeni).filter(([id]) => stav.krmiva[id] && !stav.krmiva[id].konec).map(([id, x]) => ({ id, davka: x.davka })) : [];
  const prvni = Object.keys(stav.krmiva).find((id) => !stav.krmiva[id].konec);
  return v.length ? v : prvni ? [{ id: prvni, davka: '' }] : [];
}
// Dny za poslední týden, kdy nikdo nezapsal vejce. Před prvním zápisem se nic nepřipomíná.
export function chybiZapis(stav, den) {
  const prvni = Object.keys(stav.denne).filter((d) => zapsano(stav, d)).sort()[0], v = [];
  for (let i = 7; i >= 1 && prvni; i--) { const d = plusDny(den, -i); if (d > prvni && !zapsano(stav, d)) v.push(d); }
  return v;
}

/* ---------- co je nového ---------- */
// Nové sliby a vydaná vejce od daného času, zapsané na jiném telefonu.
export function novinky(stav, od, telefon) {
  const v = [];
  for (const [id, s] of Object.entries(stav.sliby)) {
    if (s.tel && s.tel !== telefon && !s.opak && s.vytvoreno > od) v.push({ co: 'slib', id, cas: s.vytvoreno, jmeno: s.jmeno, kusu: s.kusu, den: s.den, odpo: !!s.odpo, kdo: s.zapsal || s.kdo });
    if (s.telV && s.telV !== telefon && s.predano > od) v.push({ co: 'vydano', id, cas: s.predano, jmeno: s.jmeno, kusu: s.kusu, den: s.den, kdo: s.vydal || '' });
  }
  return v.sort((a, b) => b.cas - a.cas);
}
