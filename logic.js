// Výpočet volných vajec. Čisté funkce bez obrazovky a databáze.
// Den je vždy text 'RRRR-MM-DD'.
import { krmivoZaMesic } from './chov.js';
import { provozZaMesic, vynosnost, sazba, PRACE } from './provoz.js';

export const dnes = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ms = (den) => Date.parse(den + 'T00:00:00Z');
export const plusDny = (den, n) => new Date(ms(den) + n * 864e5).toISOString().slice(0, 10);
export const rozdilDnu = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);

export const vychoziStav = (den) => ({
  verze: 2, // podle toho se pozná, že data z verze 1 už jsou odložená stranou
  zasoba: null, // {pocet, den, cas, bezSberu} = naposledy spočítaná vejce doma; bezSberu = ten den se ještě nesbíralo
  snaska: [{ od: den, kusu: 100 }],
  domuTydne: 0, // starší pevná spotřeba domácnosti, dnes se vejce odepisují přes odpisy
  cena: 0,
  lide: [],
  ucty: {}, // jméno -> číslo účtu pro QR platbu
  sliby: {}, // {jmeno, zakaznik, kusu, den, odpo (až odpoledne, počítá i s dnešní snáškou), azBudou, cena, poznamka, kdo, dovoz, zaplaceno, predano, vytvoreno}
  opakovani: {}, // {zakaznik, jmeno, kusu, dnu, dalsi, cena, poznamka, kdo}; dalsi = první den, který ještě není zapsaný jako slib
  upravy: {}, // vejce nad průměr (+) nebo pod něj a rozbitá (−): {kusu, den, cas, poznamka, kdo}
  rozvozy: {}, // den -> {kdo, poradi (jen ruční), naklad}
  start: null, // {adresa, poloha}, odkud se vyjíždí
  spotreba: 6, // l na 100 km
  hodina: 200, // Kč za hodinu řidiče
  nafta: 0, // vlastní cena Kč/l, 0 = automaticky
  rychlost: 50, // průměrná km/h
  minut: 5, // na jednu zastávku
  zakaznici: {}, // {jmeno, telefon, adresa, poloha, dovoz, poznamka, kdo, odbery: [{den, kusu}] z archivovaných slibů, nabidnuto: čas}
  denne: {}, // den -> {vejce (null = nezapsáno), krmeni: {krmivo: {davka, kg}} nebo null, kdo, cas}
  odpisy: {}, // vejce, která se neprodala: {kusu, duvod: doma|rozdano|rozbite, komu, den, cas, kdo}
  krmiva: {}, // {nazev, odmerka, kgOdmerka, konec}
  sklad: {}, // pohyby krmiva: {krmivo, druh: nakup|stav, kg, castka, den, cas, poznamka, kdo}; stav = skutečně zbývá
  slepice: {}, // skupiny podle věku: {nazev, pocet, den, vek, vekJ: t|m|r, nese, cena}
  ubytky: {}, // {skupina, pocet, duvod, den, kdo}
  prubezne: {}, // {druh: elektrina|prace, nazev, od, do, mesOd, mesDo, w, h, kwh (za měsíc), minut, jak: d|t|m, kdo}
  sazby: [], // {od, kwh, hodina, obchod}
  naklady: {}, // {druh, castka, den, mesicu, poznamka, kdo}
  mesice: {}, // součty archivovaných slibů: {'RRRR-MM': {trzby, kusu, navic}}
});

// Snáška platná pro daný den: poslední záznam, který už začal.
export function snaskaDne(stav, den) {
  const s = [...stav.snaska].sort((a, b) => (a.od < b.od ? -1 : 1));
  let kusu = s.length ? s[0].kusu : 0;
  for (const z of s) if (z.od <= den) kusu = z.kusu;
  return kusu;
}

const prirustek = (stav, den) => snaskaDne(stav, den) - (stav.domuTydne || 0) / 7;
// Zapsal někdo, kolik se ten den posbíralo?
export const zapsano = (stav, den) => Number.isFinite(stav.denne?.[den]?.vejce);
export const sneseno = (stav, den) => (zapsano(stav, den) ? stav.denne[den].vejce : snaskaDne(stav, den));
const odKdySbirat = (z) => plusDny(z.den, z.bezSberu ? 0 : 1); // první sběr, který ve spočítané zásobě ještě není

// Kolik vajec by mělo být doma teď. Dnešní vejce se přičtou, až je někdo zapíše.
export function zasobaDnes(stav, den) {
  const z = stav.zasoba || { pocet: 0, den, cas: 0 };
  const od = odKdySbirat(z);
  let n = z.pocet;
  for (let d = od; d < den || (d === den && zapsano(stav, d)); d = plusDny(d, 1)) n += sneseno(stav, d) - (stav.domuTydne || 0) / 7;
  for (const s of Object.values(stav.sliby)) if (s.predano && s.predano > z.cas) n -= s.kusu;
  // Starší úpravy proti průměru neplatí pro dny, kde už je zapsaný skutečný počet.
  for (const u of Object.values(stav.upravy)) if (u.cas > z.cas && !(u.den >= od && zapsano(stav, u.den))) n += u.kusu;
  for (const o of Object.values(stav.odpisy || {})) if (o.cas > z.cas) n -= o.kusu;
  return n;
}

const DNU_NEJVIC = 366;

// Termíny opakovaných slibů, které ještě nejsou zapsané jako jednotlivé sliby.
export function budouci(stav, az) {
  const v = [];
  for (const [id, r] of Object.entries(stav.opakovani)) for (let d = r.dalsi; d <= az; d = plusDny(d, r.dnu)) v.push({ id, r, den: d });
  return v;
}

// Je dnešní sběr už v zásobě? Pak se zítra nesmí přičíst podruhé.
export const sberZapocten = (stav, den) => zapsano(stav, den) || (stav.zasoba?.den === den && !stav.zasoba.bezSberu);

// Volná vejce pro každý den od dneška. Den má dvě části:
//   ráno      = jen vejce sebraná nejpozději den předem (volnych)
//   odpoledne = k tomu i to, co slepice ten den teprve snesou, takže s rizikem (volnychOdpo); platí pro sliby s odpo: true
// Vejce slíbená na později už se nepočítají jako volná ani dřív, proto minimum přes všechny další části dne.
// riziko = kolik z odpoledních slibů stojí na vejcích, která ještě nejsou snesená.
export function vyhled(stav, den, bezSlibu = null) {
  const naRano = {}, naOdpo = {}, sebrano = sberZapocten(stav, den);
  const pridej = (d, kusu, odpo) => {
    const kam = odpo && d >= den ? naOdpo : naRano, x = d < den ? den : d; // nevyzvednuté se počítá jako na dnešek
    kam[x] = (kam[x] || 0) + kusu;
  };
  let predanoOdpo = 0; // dnes odpoledne předané, i když sběr ještě nikdo nezapsal
  for (const [id, s] of Object.entries(stav.sliby)) {
    if (!s.predano) { if (id !== bezSlibu) pridej(s.den, s.kusu, s.odpo); }
    else if (s.odpo && !sebrano && s.predano > (stav.zasoba?.cas || 0) && denCasu(s.predano) === den) predanoOdpo += s.kusu;
  }
  for (const { r, den: x } of budouci(stav, plusDny(den, DNU_NEJVIC))) pridej(x, r.kusu, r.odpo);
  const dny = [];
  let zbyva = zasobaDnes(stav, den) + predanoOdpo;
  for (let i = 0, d = den; i <= DNU_NEJVIC; i++, d = plusDny(d, 1)) {
    const rano = zbyva - (naRano[d] || 0), snese = i || !sebrano ? prirustek(stav, d) : 0, chce = naOdpo[d] || 0, uz = i ? 0 : predanoOdpo;
    const odpo = zbyva = rano + snese - chce - uz;
    dny.push({ den: d, rano, odpo, slibeno: (naRano[d] || 0) + chce, riziko: i || !sebrano ? Math.min(chce, Math.max(0, Math.ceil(chce + uz - Math.max(0, rano) - 1e-6))) : 0 });
  }
  let min = Infinity;
  const volne = (n) => Math.max(0, Math.floor(n + 1e-6)), chybi = (n) => Math.max(0, Math.ceil(-n - 1e-6));
  for (let i = dny.length - 1; i >= 0; i--) {
    const x = dny[i];
    min = Math.min(min, x.odpo); x.volnychOdpo = volne(min);
    min = Math.min(min, x.rano); x.volnych = volne(min);
    x.chybi = Math.max(chybi(x.rano), chybi(x.odpo)); x.chybiOdpo = !chybi(x.rano) && !!chybi(x.odpo);
  }
  return dny;
}

// První den, kdy by po změně chybělo víc vajec než před ní, nebo null.
export function novaChyba(pred, po, den) {
  const a = vyhled(pred, den);
  return vyhled(po, den).find((x, i) => x.chybi > a[i].chybi) || null;
}

// Kolik vajec týdně zbývá z průměrné snášky na pravidelné sliby (záporné = slibuje se moc).
export function tydneVolno(stav, den) {
  let n = 0; for (let i = 1; i <= 364; i++) n += prirustek(stav, plusDny(den, i));
  return Math.floor(n / 52 - Object.values(stav.opakovani).reduce((m, r) => m + r.kusu / r.dnu * 7, 0) + 1e-6);
}

// Vyjde opakovaný slib na rok dopředu? Když ne, zkusí začít až o 60 dnů později.
export function posudOpak(stav, den, r) {
  const zkus = (od) => novaChyba(stav, { ...stav, opakovani: { ...stav.opakovani, _: { ...r, dalsi: od } } }, den);
  if (tydneVolno(stav, den) < r.kusu / r.dnu * 7) return { vyjde: false, chyba: null, nejblizsi: null, volno: Math.max(0, tydneVolno(stav, den)) };
  const chyba = zkus(r.dalsi);
  if (!chyba) return { vyjde: true, chyba: null, nejblizsi: r.dalsi };
  for (let i = 1; i <= 60; i++) { const od = plusDny(r.dalsi, i); if (!zkus(od)) return { vyjde: false, chyba, nejblizsi: od }; }
  return { vyjde: false, chyba, nejblizsi: null };
}

// Termíny do 14 dnů se zapíšou jako běžné sliby, aby šly předat, upravit i vynechat.
const zapsatDo = (den) => plusDny(den, 14);
export const jeCoZapsat = (stav, den) => Object.values(stav.opakovani).some((r) => r.dalsi <= zapsatDo(den));
export function zapisOpakovane(stav, ted) {
  const az = zapsatDo(denCasu(ted)), sliby = { ...stav.sliby }, opakovani = { ...stav.opakovani };
  const pouzite = new Set(Object.values(sliby).map((s) => Math.floor(s.vytvoreno / 1000)));
  let cas = ted; // každý slib potřebuje jiný čas, vzniká z něj variabilní symbol
  for (const { id, r, den } of budouci(stav, az)) {
    while (pouzite.has(Math.floor(cas / 1000))) cas += 1000;
    pouzite.add(Math.floor(cas / 1000));
    sliby[`${id}-${den}`] = { jmeno: r.jmeno, zakaznik: r.zakaznik, kusu: r.kusu, den, azBudou: false, cena: r.cena, poznamka: r.poznamka, kdo: r.kdo, zaplaceno: false, predano: 0, vytvoreno: cas, opak: id, dovoz: !!r.dovoz, odpo: !!r.odpo };
    opakovani[id] = { ...opakovani[id], dalsi: plusDny(den, r.dnu) };
  }
  return { ...stav, sliby, opakovani };
}

// Skutečná snáška po dnech: zapsaný počet, jinak odhad z průměru a starších úprav.
export function skutecnaSnaska(stav, den, dnu = 30) {
  const prvni = stav.snaska.map((z) => z.od).sort()[0] || den, od = plusDny(den, 1 - dnu);
  const v = [];
  for (let d = prvni > od ? prvni : od; d <= den; d = plusDny(d, 1)) {
    const zapis = zapsano(stav, d);
    v.push({ den: d, odhad: !zapis, kusu: zapis ? stav.denne[d].vejce : Object.values(stav.upravy).reduce((n, u) => (u.den === d ? n + u.kusu : n), snaskaDne(stav, d)) });
  }
  return v;
}
// Navrhne nový průměr, když se posledních 14 dnů liší aspoň o 5 %.
export function navrhPrumeru(stav, den) {
  const vse = skutecnaSnaska(stav, den, 14), zapsane = vse.filter((x) => !x.odhad), ted = snaskaDne(stav, plusDny(den, 1));
  const v = zapsane.length >= 7 ? zapsane : vse;
  if (v.length < 7) return null;
  const prumer = Math.round(v.reduce((n, x) => n + x.kusu, 0) / v.length);
  return prumer >= 0 && Math.abs(prumer - ted) >= Math.max(1, ted * 0.05) ? prumer : null;
}

// Přečte soubor zálohy. Vrátí stav, nebo null, když to záloha není.
export function overZalohu(o) {
  const s = o?.stav, mapa = (x) => !!x && typeof x === 'object' && !Array.isArray(x), d = /^\d{4}-\d\d-\d\d$/, c = Number.isFinite;
  if (o?.typ !== 'vajicka-zaloha' || !mapa(s) || !Array.isArray(s.snaska) || !s.snaska.length) return null;
  const v = { ...vychoziStav(dnes()), ...s };
  const ok = ['sliby', 'opakovani', 'upravy', 'denne', 'odpisy', 'krmiva', 'sklad', 'slepice', 'ubytky', 'prubezne', 'zakaznici', 'naklady', 'mesice', 'ucty', 'rozvozy'].every((k) => mapa(v[k]) && Object.values(v[k]).every((x) => k === 'ucty' ? typeof x === 'string' : mapa(x)))
    && Array.isArray(v.lide) && v.lide.every((x) => typeof x === 'string') && v.snaska.every((x) => d.test(x?.od) && c(x.kusu))
    && (v.zasoba === null || (d.test(v.zasoba?.den) && c(v.zasoba.pocet) && c(v.zasoba.cas)))
    && Object.values(v.sliby).every((x) => d.test(x.den) && c(x.kusu)) && Object.values(v.upravy).every((x) => d.test(x.den) && c(x.kusu) && c(x.cas))
    && Array.isArray(v.sazby) && v.sazby.every((x) => d.test(x?.od)) && Object.values(v.prubezne).every((x) => d.test(x.od))
    && Object.values(v.odpisy).every((x) => c(x.kusu) && c(x.cas)) && Object.values(v.sklad).every((x) => d.test(x.den) && c(x.kg)) && Object.values(v.slepice).every((x) => d.test(x.den) && c(x.pocet)) && Object.values(v.ubytky).every((x) => d.test(x.den) && c(x.pocet))
    && Object.values(v.naklady).every((x) => d.test(x.den) && c(x.castka)) && Object.values(v.opakovani).every((x) => d.test(x.dalsi) && c(x.kusu) && x.dnu >= 1);
  return ok ? v : null;
}

// Vyjde slib? nejblizsi = nejbližší jistý den, nejblizsiOdpo = nejbližší odpoledne s rizikem (nebo null).
// riziko = kolik vajec musí slepice ten den teprve snést na odpolední sliby, když se přidá i tenhle; rizikoPred = bez něj.
export function posud(stav, den, { kusu, naDen, odpo = false, bezSlibu = null }) {
  const dny = vyhled(stav, den, bezSlibu);
  const chteny = naDen && naDen > den ? naDen : den;
  const v = dny.find((x) => x.den === chteny), volnych = v ? (odpo ? v.volnychOdpo : v.volnych) : 0, vyjde = !!v && volnych >= kusu;
  const prvni = (kde) => (dny.find((x) => x.den >= chteny && x[kde] >= kusu) || {}).den || null;
  const po = vyjde ? vyhled({ ...stav, sliby: { ...stav.sliby, _: { kusu, den: chteny, odpo, predano: 0 } } }, den, bezSlibu) : null;
  return { vyjde, volnych, volnychOdpo: v ? v.volnychOdpo : 0, nejblizsi: prvni('volnych'), nejblizsiOdpo: prvni('volnychOdpo'), riziko: po ? po.find((x) => x.den === chteny).riziko : 0, rizikoPred: v ? v.riziko : 0 };
}

// Nejslabší zapsaný sběr za posledních 14 dnů, nebo null, když je zápisů málo.
export function nejslabsiSber(stav, den) {
  const v = skutecnaSnaska(stav, den, 14).filter((x) => !x.odhad).map((x) => x.kusu);
  return v.length >= 3 ? Math.min(...v) : null;
}

export const denCasu = (cas) => {
  const d = new Date(cas);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const plusMesic = (m, n) => {
  const i = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

// Část nákladu, která patří do daného měsíce (nákup jde rozložit na víc měsíců).
export function podilNakladu(n, mesic) {
  const kolik = n.mesicu || 1, od = n.den.slice(0, 7);
  return mesic >= od && mesic < plusMesic(od, kolik) ? n.castka / kolik : 0;
}

// Vyhodnocení měsíce. Tržba se počítá dnem předání, i když ještě není zaplaceno.
export function vyhodnot(stav, mesic, ted = dnes()) {
  const a = stav.mesice?.[mesic] || { trzby: 0, kusu: 0 };
  const r = { mesic, trzby: a.trzby, kusu: a.kusu, nezaplaceno: 0, ceka: 0, naklady: 0, jednorazove: 0, druhy: {}, sneseno: 0, zatim: 0, doma: 0, rozdano: 0, rozbite: 0, krmivo: krmivoZaMesic(stav, mesic, ted) };
  const p = provozZaMesic(stav, mesic, ted), konec = `${mesic}-31`, kDatu = ted < konec ? ted : konec, dnu = new Date(Date.UTC(+mesic.slice(0, 4), +mesic.slice(5), 0)).getUTCDate();
  Object.assign(r, { kwh: p.kwh, hodin: p.hodin, prace: p.prace, pece: p.prace });
  for (const s of Object.values(stav.sliby)) {
    if (!s.predano && s.den.slice(0, 7) === mesic) r.ceka += +s.cena || 0;
    if (!s.predano || denCasu(s.predano).slice(0, 7) !== mesic) continue;
    r.trzby += +s.cena || 0; r.kusu += s.kusu;
    if (!s.zaplaceno) r.nezaplaceno += +s.cena || 0;
  }
  for (const x of budouci(stav, mesic + '-31')) if (x.den.slice(0, 7) === mesic) r.ceka += +x.r.cena || 0;
  for (const n of Object.values(stav.naklady || {})) {
    // Rozložený náklad přibývá po dnech, ať běžící měsíc nenese víc, než mu patří.
    const c = podilNakladu(n, mesic) * (n.mesicu > 1 && ted.slice(0, 7) === mesic ? +ted.slice(8) / dnu : 1);
    if (!c) continue;
    if (n.druh === PRACE) { r.prace += c; const h = sazba(stav, 'hodina', n.den); if (stav.hodina || h) r.hodin += c / (stav.hodina || h); continue; } // vlastní čas není výdaj
    r.naklady += c; if (!(n.mesicu > 1)) r.jednorazove += c;
    r.druhy[n.druh] = (r.druhy[n.druh] || 0) + c;
  }
  if (r.krmivo.kc) { r.naklady += r.krmivo.kc; r.druhy.Krmivo = (r.druhy.Krmivo || 0) + r.krmivo.kc; }
  if (p.elektrina) { r.naklady += p.elektrina; r.druhy['Elektřina'] = (r.druhy['Elektřina'] || 0) + p.elektrina; }
  for (const o of Object.values(stav.odpisy || {})) if (o.den.slice(0, 7) === mesic) r[o.duvod] += o.kusu;
  // sneseno = odhad na celý měsíc, zatim = jen do dneška
  let navic = a.navic || 0;
  for (const u of Object.values(stav.upravy)) if (u.den.slice(0, 7) === mesic && !zapsano(stav, u.den)) navic += u.kusu;
  r.sneseno = r.zatim = navic;
  for (let d = mesic + '-01'; d.slice(0, 7) === mesic; d = plusDny(d, 1)) { const n = sneseno(stav, d); r.sneseno += n; if (d <= ted) r.zatim += n; }
  return vynosnost(stav, r, kDatu);
}

const SOUCTY = ['jednorazove', 'kwh', 'hodin', 'prace', 'pece', 'domaKc', 'rozdanoKc', 'domaObchod', 'uspora', 'nakladyProdej', 'zisk', 'prinos', 'poPraci'];
// Rok = součet měsíců, ve kterých se něco dělo, nejvýš do aktuálního měsíce.
export function vyhodnotRok(stav, rok, ted, den = dnes()) {
  const mesice = Array.from({ length: 12 }, (_, i) => `${rok}-${String(i + 1).padStart(2, '0')}`)
    .filter((m) => m <= ted).map((m) => vyhodnot(stav, m, den)).filter((r) => r.trzby || r.naklady || r.kusu || r.ceka || r.doma || r.rozdano || r.rozbite || r.prace);
  const r = { mesic: rok, trzby: 0, kusu: 0, nezaplaceno: 0, ceka: 0, naklady: 0, sneseno: 0, zatim: 0, doma: 0, rozdano: 0, rozbite: 0, druhy: {}, ...Object.fromEntries(SOUCTY.map((k) => [k, 0])), naVejceKc: 0, krmivo: { kg: 0, kc: 0, vejce: 0, odhadDnu: 0 }, mesice };
  for (const m of mesice) {
    r.naVejceKc += m.naVejce * m.zatim;
    for (const k of ['trzby', 'kusu', 'nezaplaceno', 'ceka', 'naklady', 'sneseno', 'zatim', 'doma', 'rozdano', 'rozbite', ...SOUCTY]) r[k] += m[k];
    for (const k of ['kg', 'kc', 'vejce', 'odhadDnu']) r.krmivo[k] += m.krmivo[k];
    for (const [d, c] of Object.entries(m.druhy)) r.druhy[d] = (r.druhy[d] || 0) + c;
  }
  r.naVejce = r.zatim ? r.naVejceKc / r.zatim : 0;
  return r;
}

const norm = (t) => String(t || '').trim().toLocaleLowerCase('cs');
const bezHacku = (t) => norm(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const najdiZakaznika = (stav, jmeno) => Object.keys(stav.zakaznici).find((id) => norm(stav.zakaznici[id].jmeno) === norm(jmeno)) || null;
export const zakaznikSlibu = (stav, s) => (stav.zakaznici[s.zakaznik] ? s.zakaznik : najdiZakaznika(stav, s.jmeno));

// Zákazníci odpovídající textu, napřed ti, jejichž jméno tak začíná; bez textu ti, co brali naposledy.
export function nabidni(stav, text, kolik = 5) {
  const naposled = {};
  for (const s of Object.values(stav.sliby)) { const id = zakaznikSlibu(stav, s); if (id) naposled[id] = Math.max(naposled[id] || 0, s.vytvoreno || 0); }
  const q = bezHacku(text), zacina = (z) => (q && bezHacku(z.jmeno).split(/\s+/).some((x, i, v) => v.slice(i).join(' ').startsWith(q)) ? 1 : 0);
  return Object.entries(stav.zakaznici).filter(([, z]) => !q || bezHacku(z.jmeno).includes(q))
    .sort((a, b) => zacina(b[1]) - zacina(a[1]) || (naposled[b[0]] || 0) - (naposled[a[0]] || 0) || a[1].jmeno.localeCompare(b[1].jmeno, 'cs')).slice(0, kolik);
}

// Uloží zákazníka podle jména: existujícího doplní, nového založí pod novyId.
export function ulozZakaznika(stav, { jmeno, telefon, kdo, adresa, poloha, dovoz }, novyId) {
  const id = najdiZakaznika(stav, jmeno) || novyId;
  const z = { jmeno: jmeno.trim(), telefon: '', adresa: '', dovoz: false, poznamka: '', kdo: kdo || '', ...stav.zakaznici[id], ...(telefon ? { telefon } : {}), ...(adresa ? { adresa } : {}), ...(poloha ? { poloha } : {}), ...(dovoz === undefined ? {} : { dovoz }) };
  return { stav: { ...stav, zakaznici: { ...stav.zakaznici, [id]: z } }, id, jmeno: z.jmeno };
}

// Vrátí číslo ve tvaru pro vytočení, nebo null, když nedává smysl.
export function telefonCislo(t) {
  const c = String(t || '').replace(/[\s()./-]/g, '').replace(/^00/, '+');
  return /^\+?\d{9,15}$/.test(c) ? (c.length === 9 ? '+420' + c : c) : null;
}

// Nezaplacené sliby, které mají cenu podle starého ceníku nebo žádnou.
// Zaplacené a ručně domluvené ceny zůstávají.
export const cenaZa = (kusu, cena) => Math.round(kusu * cena * 100) / 100;
export const kPrepoctu = (stav, stara, nova) => Object.entries({ ...stav.sliby, ...stav.opakovani })
  .filter(([, s]) => !s.zaplaceno && (!s.cena || s.cena === cenaZa(s.kusu, stara)) && s.cena !== cenaZa(s.kusu, nova)).map(([id]) => id);
export function prepocti(stav, stara, nova) {
  const sliby = { ...stav.sliby }, opakovani = { ...stav.opakovani };
  for (const id of kPrepoctu(stav, stara, nova)) {
    const kde = sliby[id] ? sliby : opakovani;
    kde[id] = { ...kde[id], cena: cenaZa(kde[id].kusu, nova) };
  }
  return { ...stav, sliby, opakovani };
}

// Vyřízené sliby starší 30 dnů se odloží do archivu a zásoba se o ně srovná.
export function uklid(puvodni, ted) {
  const stav = zapisOpakovane(puvodni, ted);
  const archiv = {}, sliby = {}, upravy = {}, mesice = { ...stav.mesice }, zakaznici = { ...stav.zakaznici };
  let odecist = 0;
  for (const [id, s] of Object.entries(stav.sliby)) {
    if (s.predano && s.zaplaceno && ted - s.predano > 30 * 864e5) {
      archiv[id] = s;
      const m = denCasu(s.predano).slice(0, 7), a = mesice[m] || { trzby: 0, kusu: 0 };
      mesice[m] = { ...a, trzby: a.trzby + (+s.cena || 0), kusu: a.kusu + s.kusu };
      if (stav.zasoba && s.predano > stav.zasoba.cas) odecist += s.kusu;
      // U zákazníka zůstane posledních pár odběrů, ať je vidět, kdo dlouho nebral.
      const z = zakaznikSlibu(stav, s);
      if (z) zakaznici[z] = { ...zakaznici[z], odbery: [...(zakaznici[z].odbery || []), { den: denCasu(s.predano), kusu: s.kusu }].sort((a, b) => (a.den < b.den ? -1 : 1)).slice(-6) };
    } else sliby[id] = s;
  }
  for (const [id, u] of Object.entries(stav.upravy)) {
    if (ted - u.cas <= 60 * 864e5) { upravy[id] = u; continue; }
    const m = u.den.slice(0, 7), a = mesice[m] || { trzby: 0, kusu: 0 };
    mesice[m] = { ...a, navic: (a.navic || 0) + u.kusu };
    if (stav.zasoba && u.cas > stav.zasoba.cas) odecist -= u.kusu;
  }
  const stare = plusDny(denCasu(ted), -60), rozvozy = Object.fromEntries(Object.entries(stav.rozvozy).filter(([d]) => d >= stare));
  const zasoba = stav.zasoba && odecist ? { ...stav.zasoba, pocet: stav.zasoba.pocet - odecist } : stav.zasoba;
  return { stav: { ...stav, sliby, upravy, zasoba, mesice, rozvozy, zakaznici }, archiv };
}
