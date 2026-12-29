// Obrazovky appky. Výpočty jsou v logic.js, ukládání ve store.js.
import { dnes, plusDny, rozdilDnu, snaskaDne, zasobaDnes, sberZapocten, vyhled, posud, nejslabsiSber, denCasu, plusMesic, podilNakladu, vyhodnot, vyhodnotRok, tydneVolno, cenaZa, kPrepoctu, prepocti, zakaznikSlibu, najdiZakaznika, nabidni, ulozZakaznika, telefonCislo, novaChyba, posudOpak, jeCoZapsat, skutecnaSnaska, navrhPrumeru, overZalohu, zapsano } from './logic.js';
import { skladKrmiva, dochazi, neseOd, zivych, slepic, vekSlepic, narozeni, obdobiKrmiv, predvyplnKrmeni, chybiZapis, novinky } from './chov.js';
import { sazba, maSazbu, bezi, kwhDenne, hodinDenne, odpis, KURNIK } from './provoz.js';
import { jePrebytek, komuNabidnout, podkladyDokupu, dokup } from './rady.js';
import { mistoZAdresy, poloha, rozvozy, presun, navrhSpojeni, navigace, cenaCesty, cestaNavic } from './rozvoz.js';
import { navrhy, nactiSeznam } from './naseptavac.js';
import { nactiNaftu } from './nafta.js';
import { naIban, symbol, textPlatby, nakresli } from './platba.js';
import { otevri, zkusebni } from './store.js';

const $ = (id) => document.getElementById(id);
const e = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cislo = (n) => Math.round(n).toLocaleString('cs-CZ');
const kc = (n) => (+n || 0).toLocaleString('cs-CZ', { maximumFractionDigits: 2 }) + ' Kč';
const datum = (d, volby) => new Date(d + 'T12:00:00').toLocaleDateString('cs-CZ', volby);
const denText = (d) => {
  const r = rozdilDnu(dnes(), d);
  if (r === 0) return 'dnes';
  if (r === 1) return 'zítra';
  if (r === -1) return 'včera';
  return datum(d, { weekday: 'short', day: 'numeric', month: 'numeric', ...(Math.abs(r) > 300 && { year: 'numeric' }) });
};
const cele = (v) => { const n = Number(v); return v !== '' && Number.isInteger(n) ? n : NaN; };

const pamet = {
  get(k) { try { return localStorage.getItem('vajicka-' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('vajicka-' + k, v); } catch { /* bez úložiště */ } },
};

let stav = null, sklad = null, pohled = 'prehled', filtr = 'predat', uprava = null, azBudou = false, castkaRucne = false;
let ja = pamet.get('ja') || '', dovoz = false;
const zarizeni = pamet.get('telefon') || crypto.randomUUID().slice(0, 8); pamet.set('telefon', zarizeni); // podle něj se pozná, co zapsal někdo jiný
if (!pamet.get('videno')) pamet.set('videno', Date.now());
const videno = () => +pamet.get('videno') || Date.now();
const odmitnute = new Set(); // návrhy spojení, které teď nechtěli

const ukaz = (co) => { for (const id of ['cekani', 'login', 'app']) $(id).hidden = id !== co; };

/* ---------- hlášky ---------- */
let toastT;
function toast(text, vratit) {
  const [s, b] = $('toast').children;
  s.textContent = text; b.hidden = !vratit;
  b.onclick = () => { $('toast').hidden = true; vratit(); };
  $('toast').hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 6000);
}
function popisChyby(x) {
  const k = x?.code || '';
  if (x?.pro === 'uzivatel') return x.message;
  if (/invalid-email|invalid-credential|wrong-password|user-not-found|invalid-login/.test(k)) return 'E-mail nebo heslo nesedí.';
  if (/too-many/.test(k)) return 'Moc pokusů. Zkus to za chvíli.';
  if (/permission-denied/.test(k)) return 'Databáze tenhle účet nepouští. Zkontroluj UID v pravidlech Firebase.';
  if (/unavailable|network|offline/.test(k + (x?.message || '')) || !navigator.onLine) return 'Není připojení k internetu, nic se neuložilo.';
  return 'Nepovedlo se to uložit. Zkus to znovu.' + (k ? ` (${k})` : '');
}
const stop = (text) => Object.assign(new Error(text), { pro: 'uzivatel' });

async function zmen(uprav, hotovo, vratit) {
  try { await sklad.zmen(uprav); if (hotovo) toast(hotovo, vratit); return true; }
  catch (x) { console.error(x); toast(popisChyby(x)); return false; }
}

/* ---------- vykreslení ---------- */
function kresli() {
  if (!stav) return;
  for (const v of ['prehled', 'sliby', 'naklady', 'nastaveni']) $('v-' + v).hidden = v !== pohled;
  document.querySelectorAll('nav [data-v]').forEach((b) => (b.dataset.v === pohled ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (pohled === 'prehled') kresliPrehled();
  if (pohled === 'sliby') kresliSliby();
  if (pohled === 'naklady') kresliNaklady();
  if (pohled === 'nastaveni') kresliNastaveni();
  if ($('dlg').open) verdikt();
  if ($('dlgQ').open && qrId) otevriQr(qrId);
}

const volat = (z, slib) => {
  const c = telefonCislo(z?.telefon);
  if (!c && !slib) return '';
  return `<div class="tel">${c ? `<a href="tel:${c}">Zavolat ${e(z.telefon)}</a>` : ''}${slib ? `<button data-sms="${e(slib)}">Napsat zprávu</button>` : `<a href="sms:${c}">Napsat SMS</a>`}</div>`;
};
// Termín se posunul kvůli rozvozu a zákazník o tom ještě neví.
const oznam = (id, s) => (s.puvodne && !s.predano ? `<div class="ozn"><span>Dej vědět o změně, původně ${e(denText(s.puvodne))}</span><button data-vi="${e(id)}">Už ví</button></div>` : '');
const radekSlibu = ([id, s]) => {
  const pozde = !s.predano && s.den < dnes();
  return `<div class="s"><button class="t" data-uprav="${e(id)}"><span><strong>${e(s.jmeno)}</strong>
    <span class="m"><span class="${pozde ? 'red' : ''}">${s.predano ? 'předáno ' + e(denText(denCasu(s.predano))) : (pozde ? 'mělo být ' : '') + e(denText(s.den))}${s.odpo && !s.predano ? ' <b>až odpoledne</b>' : ''}</span>${s.azBudou && !s.predano ? ' (až budou)' : ''}${s.opak && stav.opakovani[s.opak] ? ' · opakovaně' : ''}${s.dovoz ? ' · dovézt' : ''} · ${s.cena ? kc(s.cena) : 'bez ceny'}${s.kdo ? ' · slíbil(a) ' + e(s.kdo) : ''}</span>
    ${s.poznamka ? `<span class="m">${e(s.poznamka)}</span>` : ''}</span><span class="n">${cislo(s.kusu)} ks</span></button>${volat(stav.zakaznici[zakaznikSlibu(stav, s)], id)}${oznam(id, s)}
    <div class="a"><button data-prep="predano" data-id="${e(id)}" aria-pressed="${!!s.predano}">${s.predano ? '✓ Předáno' : 'Předáno'}</button>
    <button data-prep="zaplaceno" data-id="${e(id)}" aria-pressed="${!!s.zaplaceno}">${s.zaplaceno ? '✓ Zaplaceno' : 'Zaplaceno'}</button>${s.zaplaceno ? '' : `<button data-qr="${e(id)}">QR platba</button>`}</div></div>`;
};
const podleDne = (a, b) => (a[1].den < b[1].den ? -1 : a[1].den > b[1].den ? 1 : !!a[1].odpo - !!b[1].odpo || a[1].vytvoreno - b[1].vytvoreno);

const naOdpoledne = (den) => Object.values(stav.sliby).filter((s) => !s.predano && s.odpo && s.den === den).map((s) => `${s.jmeno} (${cislo(s.kusu)} ks)`).join(', ');
function kresliPrehled() {
  const d = dnes();
  $('dnyT').hidden = !stav.zasoba;
  if (!stav.zasoba) {
    $('hero').innerHTML = `<h1>Začneme zásobou</h1><p style="margin-top:8px">Kolik vajec máte teď doma?</p>
      <form id="fPrvni"><input id="prvni" type="number" inputmode="numeric" min="0" step="1" required aria-label="Vejce doma"><button>Uložit</button></form>
      <div class="sberQ"><p style="margin-top:12px;font-weight:600">Je v tom už dnešní sběr?</p><div class="seg" style="margin:6px 0 10px"><button type="button" data-sber="ano" aria-pressed="false">Ano, je</button><button type="button" data-sber="ne" aria-pressed="false">Ještě ne</button></div></div>`;
    $('fPrvni').onsubmit = (ev) => { ev.preventDefault(); ulozZasobu($('prvni').value); };
    kresliSber();
    $('alerty').innerHTML = $('predat').innerHTML = $('prebytek').innerHTML = $('dny').innerHTML = $('graf').innerHTML = '';
    return;
  }
  const v = vyhled(stav, d), doma = Math.max(0, zasobaDnes(stav, d)), volnych = v[0].volnych;
  const podil = doma ? Math.min(10, volnych / doma * 10) : 0, plnych = volnych ? Math.max(1, Math.round(podil)) : 0;
  $('hero').innerHTML = `<h1>Dnes můžeš slíbit</h1><p class="big">${cislo(volnych)}<small>ks</small></p>
    <div class="plato" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i class="${i < plnych ? 'pln' : 'pr'}"></i>`).join('')}</div>
    <p>Doma má být ${cislo(doma)} ks, ${cislo(Math.max(0, doma - volnych))} je už slíbených.${naOdpoledne(d) ? ` Na odpoledne čeká ${e(naOdpoledne(d))}.` : ''}${sberZapocten(stav, d) ? '' : ' Dnešní sběr se přičte, až ho zapíšeš.'}</p>
    ${v[0].volnychOdpo > volnych ? `<p style="margin-top:8px"><b>Až na odpoledne můžeš risknout celkem ${cislo(v[0].volnychOdpo)} ks</b>, když slepice snesou obvyklých ${cislo(snaskaDne(stav, d))}.</p>` : ''}
    <button data-denne="${d}" style="background:#2b1d0e;color:#fff;border-color:#2b1d0e;width:100%;margin-top:14px;min-height:50px">${zapsano(stav, d) ? `Dnes posbíráno ${cislo(stav.denne[d].vejce)} ks, upravit` : 'Zapsat dnešní sběr a krmení'}</button>
    <button data-odepsat style="background:none;border-color:#2b1d0e;width:100%;margin-top:8px">Odepsat vejce</button>`;

  const chybi = v.find((x) => x.chybi), stari = rozdilDnu(stav.zasoba.den, d);
  const chybiNast = [!stav.lide.length && 'jména v rodině', !stav.cena && 'cenu za kus'].filter(Boolean).join(' a ');
  const nove = novinky(stav, videno(), zarizeni), nezap = chybiZapis(stav, d), malo = dochazi(stav, d);
  $('alerty').innerHTML = (nove.length ? `<div class="al" style="border-color:var(--yolk)"><b>Co je nového</b>${nove.slice(0, 5).map((n) => `<p style="margin-top:6px">${e(textNovinky(n))}</p>`).join('')}${nove.length > 5 ? `<p class="mut" style="margin-top:6px">A další (${nove.length - 5}).</p>` : ''}<button data-videno style="margin-top:10px;width:100%">Vím o tom</button></div>` : '')
    + (nezap.length ? `<div class="al" style="border-color:var(--line)">Chybí zápis sběru. Dokud ho nedoplníš, počítá se průměr.<div class="nab">${nezap.slice(-4).map((x) => `<button data-denne="${x}">${e(denText(x))}</button>`).join('')}</div></div>` : '')
    + malo.map((k) => `<div class="al"><span class="red">Dochází ${e(k.nazev)}.</span> ${k.zbyva > 0 ? `Zbývá ${kg(k.zbyva)}, ${naDnu(k.vystaci)}.` : 'Podle zápisů už nezbývá nic.'}<button data-nakl="krmivo" style="margin-top:8px;width:100%">Otevřít sklad krmiva</button></div>`).join('')
    + (chybiNast ? `<div class="al" style="border-color:var(--yolk)">Doplň v Nastavení ${chybiNast}.<button data-jdi="nastaveni" class="hl" style="margin-top:8px;width:100%">Otevřít Nastavení</button></div>` : '') + (chybi ? `<div class="al"><span class="red">${e(denText(chybi.den))}${chybi.chybiOdpo ? ' odpoledne' : ''} bude chybět ${cislo(chybi.chybi)} ks.</span> Domluv s někým pozdější termín nebo menší počet.${chybi.chybiOdpo ? ` Na odpoledne čeká: ${e(naOdpoledne(chybi.den))}.` : ''}</div>` : '')
    + (v[0].riziko && !v[0].chybi ? `<div class="al" style="border-color:var(--yolk)"><b>Na dnešní odpoledne musí slepice snést ještě ${cislo(v[0].riziko)} ks.</b> Čeká na ně: ${e(naOdpoledne(d))}. Po sběru zapiš počet a hned uvidíš, jestli to vyšlo.</div>` : '')
    + (stari >= 7 ? `<div class="al" style="border-color:var(--line)">Vejce jste naposledy počítali před ${stari} dny. <button data-jdi="nastaveni" style="margin-top:8px;width:100%">Přepočítat zásobu</button></div>` : '');

  const kPredani = Object.entries(stav.sliby).filter(([, s]) => !s.predano && s.den <= d).sort(podleDne);
  const dnesVozi = kPredani.filter(([, s]) => s.dovoz).length;
  $('predat').innerHTML = kPredani.length ? `<h2>Dnes předat</h2>${dnesVozi ? `<button data-jdirozvoz class="hl" style="width:100%">Naplánovat dnešní rozvoz (${dnesVozi})</button>` : ''}${kPredani.map(radekSlibu).join('')}` : '';

  kresliPrebytek(volnych);
  const dny = v.slice(0, 14), max = Math.max(1, ...dny.map((x) => x.volnychOdpo));
  $('dny').innerHTML = dny.map((x) => {
    const kdo = Object.values(stav.sliby).filter((s) => !s.predano && (s.den < d ? d : s.den) === x.den).map((s) => `${s.jmeno} ${s.kusu}${s.odpo ? ' odpo.' : ''}`).join(', ');
    return `<button class="d" data-den="${x.den}"><span>${e(denText(x.den))}</span><span><span class="bar">${x.volnych ? `<i style="width:${x.volnych / max * 100}%"></i>` : ''}${x.volnychOdpo > x.volnych ? `<i class="r" style="width:${(x.volnychOdpo - x.volnych) / max * 100}%"></i>` : ''}</span>${kdo ? `<em>${e(kdo)}</em>` : ''}</span><b class="${x.chybi ? 'red' : ''}">${x.chybi ? '−' + cislo(x.chybi) : cislo(x.volnych)} <small>ks</small>${x.volnychOdpo > x.volnych ? `<span>odpo. ${cislo(x.volnychOdpo)}</span>` : ''}</b></button>`;
  }).join('');
  kresliGraf();
}

/* ---------- přebytek ---------- */
let nabVse = false;
function kresliPrebytek(volnych) {
  const d = dnes(), v = jePrebytek(stav, d, volnych) ? komuNabidnout(stav, d) : [], videt = nabVse ? v : v.slice(0, 3);
  $('prebytek').innerHTML = v.length ? `<h2>Komu nabídnout přebytek</h2><p class="mut">Volných je ${cislo(volnych)} ks. Tihle zákazníci nemají nic slíbeného a dlouho nebrali.</p>${videt.map((x) => {
    const c = telefonCislo(x.z.telefon), popis = [x.pred === null ? 'zatím bez odběru' : `naposledy před ${cislo(x.pred)} dny`, x.rytmus && `jindy po ${cislo(x.rytmus)} dnech`, x.obvykle && `obvykle ${cislo(x.obvykle)} ks`, x.z.kdo && `zákazník: ${x.z.kdo}`].filter(Boolean).join(' · ');
    return `<div class="s"><strong>${e(x.z.jmeno)}</strong><span class="m">${e(popis)}${x.dluh ? ` · <span class="red">dluží ${kc(x.dluh)}</span>` : ''}</span><div class="tel">${c ? `<a href="tel:${c}">Zavolat ${e(x.z.telefon)}</a>` : ''}<button data-nenabizet="${e(x.id)}">Teď nenabízet</button></div>
      <div class="a"><button data-nabidnout="${e(x.id)}">Napsat nabídku</button><button data-slibit="${e(x.id)}">Slíbit</button></div></div>`;
  }).join('')}${v.length > 3 ? `<button data-nabvse style="width:100%;margin-top:12px">${nabVse ? 'Ukázat jen první tři' : `Ukázat další (${v.length - 3})`}</button>` : ''}` : '';
}
// Značku vidí celá rodina, ať jednomu člověku nepíšou dva.
const oznacNabidku = (id, text) => { const z = stav.zakaznici[id]; if (!z) return; const drive = z.nabidnuto || 0, dej = (cas) => (st) => (st.zakaznici[id] ? { ...st, zakaznici: { ...st.zakaznici, [id]: { ...st.zakaznici[id], nabidnuto: cas } } } : st); return zmen(dej(Date.now()), text, () => zmen(dej(drive))); };
function otevriNabidku(id) {
  const x = komuNabidnout(stav, dnes()).find((k) => k.id === id); if (!x) return;
  smsId = null; nabizim = id; $('sSeg').hidden = true; $('dlgST').textContent = `Nabídka: ${x.z.jmeno}`;
  const c = telefonCislo(x.z.telefon); $('sPos').hidden = !c; $('sPos').dataset.cislo = c || '';
  $('sText').value = `Dobrý den, máme teď vajíčka navíc. Nechcete si nějaká vzít?${x.obvykle ? ` Obvykle berete ${cislo(x.obvykle)} ks.` : ''}${stav.cena ? ` Cena je ${kc(stav.cena)} za kus.` : ''}${ja ? ` ${ja}` : ''}`;
  odkazSms(); $('dlgS').showModal();
}
const nabidkaOdeslana = () => { if (nabizim) { const id = nabizim; nabizim = null; oznacNabidku(id, `${stav.zakaznici[id]?.jmeno}: nabídnuto. Znovu navrhnu nejdřív za týden.`); } };

function kresliGraf() {
  const d = dnes(), v = skutecnaSnaska(stav, d);
  if (v.length < 3) { $('graf').innerHTML = '<h2>Skutečná snáška</h2><p class="mut">Graf se ukáže po třech dnech používání.</p>'; return; }
  const prumer = Math.round(v.reduce((n, x) => n + x.kusu, 0) / v.length), nej = v.reduce((a, x) => (x.kusu > a.kusu ? x : a)), max = Math.max(1, nej.kusu, prumer), navrh = navrhPrumeru(stav, d), mereno = v.some((x) => !x.odhad);
  $('graf').innerHTML = `<h2>Skutečná snáška</h2><p class="mut">Za ${v.length} dní průměrně ${cislo(prumer)} ks denně. Nejvíc ${cislo(nej.kusu)} ks, ${e(denText(nej.den))}</p>
    <div class="gr" role="img" aria-label="Sloupce snášky po dnech, průměr ${cislo(prumer)} kusů">${v.map((x) => `<i style="height:${Math.max(0, x.kusu) / max * 100}%" title="${e(denText(x.den))}: ${cislo(x.kusu)} ks${x.odhad ? ' (odhad)' : ''}"${x.odhad && mereno ? ' class="od"' : ''}></i>`).join('')}<hr style="bottom:${Math.max(0, prumer) / max * 100}%"></div>
    <div class="osa"><span>${e(denText(v[0].den))}</span><span>čárkovaně průměr ${cislo(prumer)} ks</span><span>dnes</span></div>${mereno && v.some((x) => x.odhad) ? '<p class="mut" style="font-size:13px;margin-top:4px">Světlé sloupce jsou odhad z průměru, sběr ten den nikdo nezapsal.</p>' : ''}
    ${navrh === null ? '' : `<div class="al" style="border-color:var(--yolk)">Posledních 14 dní vychází ${cislo(navrh)} ks denně, nastaveno máte ${cislo(snaskaDne(stav, plusDny(d, 1)))}.<button class="hl" data-prumer="${navrh}" style="width:100%;margin-top:10px">Od zítřka počítat ${cislo(navrh)} ks</button></div>`}`;
}

function kresliSliby() {
  const vse = Object.entries(stav.sliby), q = $('hledat').value.trim().toLocaleLowerCase('cs');
  const F = {
    predat: ['Předat', ([, s]) => !s.predano],
    rozvoz: ['Rozvoz', ([, s]) => !s.predano && s.dovoz],
    dluzi: ['Dluží', ([, s]) => s.predano && !s.zaplaceno],
    hotovo: ['Hotovo', ([, s]) => s.predano && s.zaplaceno],
    zakaznici: ['Zákazníci', () => false],
  };
  $('seg').innerHTML = Object.entries(F).map(([k, [n, f]]) => `<button data-filtr="${k}" aria-pressed="${k === filtr}">${n}${k === 'hotovo' || k === 'zakaznici' ? '' : ' ' + vse.filter(f).length}</button>`).join('');
  $('hledat').hidden = filtr === 'rozvoz';
  if (filtr === 'zakaznici') return kresliZakazniky(q);
  if (filtr === 'rozvoz') return kresliRozvoz();
  const videt = vse.filter(F[filtr][1]).filter(([, s]) => !q || `${s.jmeno} ${s.poznamka}`.toLocaleLowerCase('cs').includes(q))
    .sort(filtr === 'predat' ? podleDne : (a, b) => b[1].predano - a[1].predano);
  const dluh = {};
  if (filtr === 'dluzi') for (const [, s] of videt) dluh[s.jmeno] = (dluh[s.jmeno] || 0) + (+s.cena || 0);
  const dl = Object.entries(dluh).sort((a, b) => b[1] - a[1]);
  $('dluhy').innerHTML = dl.length ? `<h2>Celkem ${kc(dl.reduce((n, x) => n + x[1], 0))}</h2>${dl.map(([j, n]) => `<div class="li" style="min-height:40px"><span>${e(j)}</span><b>${kc(n)}</b></div>`).join('')}<h2>Jednotlivé sliby</h2>` : '';
  const opak = filtr === 'predat' ? Object.entries(stav.opakovani).filter(([, r]) => !q || `${r.jmeno} ${r.poznamka}`.toLocaleLowerCase('cs').includes(q)) : [];
  if (opak.length) $('dluhy').innerHTML = `<h2>Opakované sliby</h2>${opak.map(([id, r]) => `<div class="s"><button class="t" data-opak="${e(id)}"><span><strong>${e(r.jmeno)}</strong><span class="m">${e(jakCasto(r))}${r.kdo ? ' · ' + e(r.kdo) : ''}</span></span><span class="n">${cislo(r.kusu)} ks</span></button></div>`).join('')}<h2>Nejbližší předání</h2>`;
  $('seznam').innerHTML = videt.map(radekSlibu).join('') || `<p class="mut" style="padding:28px 0">${q ? 'Nic takového tu není.' : { predat: 'Nikomu teď nic neslibujete.', dluzi: 'Všechno je zaplacené.', hotovo: 'Zatím nic hotového. Vyřízené sliby tu zůstanou 30 dní.' }[filtr]}</p>`;
}

/* ---------- rozvoz ---------- */
let naftaAuto = null; // {cena, den} z nafta.json
try { naftaAuto = JSON.parse(pamet.get('nafta')); } catch { /* zatím nic */ }
const cenaNafty = (st = stav) => (st.nafta > 0 ? st.nafta : naftaAuto?.cena || 0);
const hodinT = (h) => { const m = Math.round(h * 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const nastaveniCesty = () => ({ spotreba: +$('roSp').value || 0, hodina: +$('roHod').value || 0, nafta: +$('roNaf').value || 0, rychlost: +$('roRy').value || 50, minut: +$('roMin').value || 0 });
// Pod políčky hned ukáže, kolik vychází kilometr a zastávka.
function kresliCenuCesty() {
  const n = nastaveniCesty(), l = cenaNafty(n), k = cenaCesty(n, 1, 0, l), z = cenaCesty(n, 0, 1, l);
  const zdroj = n.nafta > 0 ? `Nafta ${naKus(l)}/l, zadáno ručně.` : naftaAuto ? `Nafta ${naKus(l)}/l, průměr ČR k ${datum(naftaAuto.den)} (zdroj ČSÚ).${rozdilDnu(naftaAuto.den, dnes()) > 21 ? ' Cena je starší, zkontroluj ji.' : ''}` : 'Cenu nafty se nepovedlo načíst, zadej ji níž ručně.';
  $('roCena').innerHTML = `<span class="mut">${e(zdroj)}</span><br><b>Kilometr vychází na ${naKus(k.celkem)}</b> (nafta ${naKus(k.nafta)}, řidič ${naKus(k.ridic)})${z.celkem ? ` a každá zastávka na ${koruny(z.celkem)}` : ''}.`;
}
const muzeGps = () => 'geolocation' in navigator && !(zkusebni && self !== top);
const kmT = (n) => `asi ${cislo(n)} km`;
const zastavek = (n) => `${n} ${n === 1 ? 'zastávka' : n < 5 ? 'zastávky' : 'zastávek'}`;
function kresliRozvoz() {
  const d = dnes(), dny = rozvozy(stav, d), start = poloha(stav.start), n = navrhSpojeni(stav, d, odmitnute), uspKc = n ? cenaCesty(stav, n.uspora, 0, cenaNafty()).celkem : 0;
  $('dluhy').innerHTML = (start ? '' : `<div class="al" style="border-color:var(--yolk)">${stav.start?.adresa ? 'Obec, odkud vyjíždíte, neznám. Uprav adresu v Nastavení.' : 'Zadej v Nastavení, odkud vyjíždíte. Pak zastávky seřadím a spočítám kilometry.'}<button class="hl" data-nastroz style="width:100%;margin-top:10px">Otevřít Nastavení</button></div>`)
    + (n ? `<div class="al" style="border-color:var(--yolk)"><b>${n.cely ? `Spojit rozvoz ${e(denText(n.z))} a ${e(denText(n.na))}?` : `Vzít ${e(n.jmena.join(', '))} ${e(denText(n.na))} místo ${e(denText(n.z))}?`}</b><br>Ušetříte ${kmT(n.uspora)}${uspKc ? ` (${koruny(uspKc)})` : ''} a vejce na to budou. Nový termín domluv se zákazníkem: ${e(n.jmena.join(', '))}.
      <div class="row" style="margin-top:10px"><button class="hl" data-spojit style="flex:1">Přesunout na ${e(denText(n.na))}</button><button data-nespojit style="flex:1">Teď ne</button></div></div>` : '');
  $('seznam').innerHTML = dny.map((r) => {
    const c = r.km ? cenaCesty(stav, r.km, r.mist, cenaNafty()) : null, cesta = c?.celkem || 0, odkazy = navigace(r.zastavky, stav.start);
    return `<h2>${e(datum(r.den, { weekday: 'long', day: 'numeric', month: 'numeric' }))}${r.den === d ? ' (dnes)' : ''}</h2>
      <p>${zastavek(r.zastavky.length)}${r.kusu ? `, naložit <b>${cislo(r.kusu)} ks</b>` : ''}${r.km ? `, ${kmT(r.km)} tam i zpět` : ''}</p>
      ${cesta ? `<p class="${cesta > r.trzba ? 'red' : 'mut'}">Cesta ${koruny(cesta)} (nafta ${koruny(c.nafta)}, řidič ${koruny(c.ridic)}, asi ${hodinT(c.hodin)}), vejce za ${koruny(r.trzba)}.${cesta > r.trzba ? ' Cesta stojí víc než vejce.' : ''}</p>` : ''}
      ${r.zastavky.some((x) => x.s.odpo && !x.s.predano) ? `<p class="mut">Až odpoledne: ${e(r.zastavky.filter((x) => x.s.odpo && !x.s.predano).map((x) => x.s.jmeno).join(', '))}. Vyjeď po sběru, nebo je zavez zvlášť.</p>` : ''}
      ${r.nezname && start ? `<p class="mut">Zastávky bez známé obce (${r.nezname}) jsou na konci a v kilometrech chybí.</p>` : ''}
      ${stav.lide.length ? `<label for="jede-${r.den}">Kdo jede</label><select id="jede-${r.den}" data-jede="${r.den}">${volbyLidi(r.kdo)}</select>` : ''}
      ${odkazy.map((u, i) => `<a class="nav hl" target="_blank" rel="noopener" href="${e(u)}">Otevřít trasu v Google Maps${odkazy.length > 1 ? ` (${i + 1}. část)` : ''}</a>`).join('')}
      ${r.zastavky.map((x, i) => {
    const c = telefonCislo(x.z?.telefon);
    return `<div class="zast${x.s.predano ? ' ok' : ''}"><b>${i + 1}</b><div><div class="h"><strong>${e(x.s.jmeno)}</strong><span>${cislo(x.s.kusu)} ks</span></div>
        <div class="m">${e(x.z?.adresa || 'Chybí adresa')}${x.p ? (x.p.presne ? ' · přesná poloha' : '') : ' · <span class="red">obec neznám</span>'}</div>${x.s.poznamka ? `<div class="m">${e(x.s.poznamka)}</div>` : ''}
        <div class="tel">${c ? `<a href="tel:${c}">Zavolat</a>` : ''}<button data-sms="${e(x.id)}">Napsat zprávu</button><button data-zak="${e(x.zid)}">Upravit adresu</button>${r.den === d && !x.p?.presne && x.z?.adresa && muzeGps() ? `<button data-gps="${e(x.zid)}">Jsem u něj, uložit polohu</button>` : ''}</div>${oznam(x.id, x.s)}
        <div class="a"><button data-posunz="-1" data-den-r="${r.den}" data-id="${e(x.id)}" aria-label="Posunout výš" ${i ? '' : 'disabled'}>↑</button><button data-posunz="1" data-den-r="${r.den}" data-id="${e(x.id)}" aria-label="Posunout níž" ${i < r.zastavky.length - 1 ? '' : 'disabled'}>↓</button><button data-prep="predano" data-id="${e(x.id)}" aria-pressed="${!!x.s.predano}">${x.s.predano ? '✓ Předáno' : 'Předáno'}</button></div></div></div>`;
  }).join('')}
      ${r.rucne && r.km > r.nejkratsi + 0.5 ? `<button data-seradit="${r.den}" style="width:100%;margin-top:12px">Seřadit nejkratší trasou (ušetří ${kmT(r.km - r.nejkratsi)})</button>` : ''}
      ${cesta && !r.zapsano && r.den <= d ? `<button data-cesta="${r.den}" style="width:100%;margin-top:12px">Zapsat cestu do nákladů (${koruny(cesta)})</button><button data-bezcesty="${r.den}" style="width:100%;margin-top:8px">Nezapisovat</button>` : ''}`;
  }).join('') + (dny.length ? '<p class="mut" style="font-size:14px;margin-top:18px">Kilometry jsou odhad podle obcí a částí Brna, skutečnou cestu ukáže navigace.</p>' : '<p class="mut" style="padding:28px 0">Zatím není co rozvážet. U slibu zvol „Dovézt“ a objeví se tady.</p>');
}
const zmenRozvoz = (d, co, ...dal) => zmen((st) => ({ ...st, rozvozy: { ...st.rozvozy, [d]: { ...st.rozvozy[d], ...co } } }), ...dal);
async function spoj() {
  const n = navrhSpojeni(stav, dnes(), odmitnute); if (!n) return kresli();
  const stare = Object.fromEntries(n.ids.map((id) => [id, stav.sliby[id]]));
  await zmen((st) => {
    if (n.ids.some((id) => !st.sliby[id] || st.sliby[id].predano || st.sliby[id].den !== stare[id].den)) throw stop('Sliby se mezitím změnily, podívej se na nový návrh.');
    const po = presun(st, n.ids, n.na);
    if (novaChyba(st, po, dnes())) throw stop('Vejce už mezitím někdo slíbil.');
    return po;
  }, 'Přesunuto. Dej zákazníkům vědět.', () => zmen((st) => {
    const po = { ...st, sliby: { ...st.sliby, ...Object.fromEntries(n.ids.filter((id) => st.sliby[id]).map((id) => [id, { ...st.sliby[id], den: stare[id].den, puvodne: stare[id].puvodne || '' }])) } };
    if (novaChyba(st, po, dnes())) throw stop('Vejce už mezitím někdo slíbil.');
    return po;
  }));
}
function zapisCestu(d) {
  const r = rozvozy(stav, dnes()).find((x) => x.den === d); if (!r?.km) return;
  const id = crypto.randomUUID(), c = cenaCesty(stav, r.km, r.mist, cenaNafty()), zaklad = { den: d, mesicu: 1, kdo: r.kdo || ja };
  // Nafta a řidič zvlášť, aby bylo vidět, co jsou skutečné výdaje.
  const nove = Object.fromEntries([[id, 'Doprava', c.nafta, `Rozvoz, ${kmT(r.km)}, nafta ${naKus(cenaNafty())}/l`], [id + '-r', 'Řidič', c.ridic, `Rozvoz, asi ${hodinT(c.hodin)}`]]
    .filter((x) => Math.round(x[2]) > 0).map(([k, druh, kolik, poznamka]) => [k, { druh, castka: Math.round(kolik), poznamka, ...zaklad }]));
  zmen((st) => {
    const uz = st.rozvozy[d]?.naklad; if (uz && (st.naklady[uz] || st.naklady[uz + '-r'])) throw stop('Cestu už zapsal někdo jiný.');
    return { ...st, naklady: { ...st.naklady, ...nove }, rozvozy: { ...st.rozvozy, [d]: { ...st.rozvozy[d], naklad: id } } };
  }, `Cesta ${koruny(c.celkem)} je v nákladech.`);
}
function ulozPolohu(zid) {
  const z = stav.zakaznici[zid]; if (!z) return;
  toast('Zjišťuju polohu…');
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    if (c.accuracy > 200) return toast('Poloha je teď moc nepřesná. Zkus to venku.');
    zmen((st) => ({ ...st, zakaznici: { ...st.zakaznici, [zid]: { ...st.zakaznici[zid], poloha: { lat: c.latitude, lon: c.longitude, pro: z.adresa } } } }), `${z.jmeno}: přesná poloha je uložená.`);
  }, () => toast('Polohu se nepovedlo zjistit. Povol ji appce v telefonu.'), { enableHighAccuracy: true, timeout: 15000 });
}
/* ---------- našeptávač adres ---------- */
const vybrane = new Map(); // adresa vybraná z nabídky → poloha domu
const vybranaPoloha = (a) => (vybrane.has(a) ? { ...vybrane.get(a), pro: a } : undefined);
const POLE_ADRES = { adresa: 'adrT', zAdr: 'zAdrT', roAdr: 'roT' };
let hledani = 0;
const skryjAdresy = () => { hledani++; for (const p of Object.keys(POLE_ADRES)) $(p + 'N').innerHTML = ''; };
async function napovez(pole) {
  const ja = ++hledani, text = $(pole).value, box = $(pole + 'N');
  let v = []; try { v = await navrhy(text); } catch (x) { console.warn(x); } // bez našeptávače jde adresu dopsat ručně
  if (ja !== hledani) return;
  const cela = v.find((x) => x.text === text); // dopsaná přesně, není co vybírat
  if (cela?.dum) { vybrane.set(text, { lat: cela.lat, lon: cela.lon }); $(pole).dispatchEvent(new CustomEvent('adresa')); }
  box.navrhy = v.filter((x) => x !== cela);
  box.innerHTML = (cela && !cela.dum ? '<p class="mut">Dopiš číslo domu.</p>' : '') + box.navrhy.map((x, i) => `<button type="button" data-i="${i}">${e(x.text.replace(' ,', ',').trim())}</button>`).join('');
  if (v.length && !poloha({ adresa: text })) $(POLE_ADRES[pole]).textContent = '';
}
function vyberAdresu(pole, v) {
  const i = $(pole); i.value = v.text;
  if (v.dum) { vybrane.set(v.text, { lat: v.lat, lon: v.lon }); skryjAdresy(); }
  i.dispatchEvent(new CustomEvent('adresa'));
  if (!v.dum) { i.focus(); i.setSelectionRange(v.kurzor, v.kurzor); napovez(pole); }
}
for (const pole of Object.keys(POLE_ADRES)) {
  const i = $(pole), box = Object.assign(document.createElement('div'), { id: pole + 'N', className: 'nas' });
  box.setAttribute('aria-live', 'polite'); box.setAttribute('aria-label', 'Návrhy adres'); i.after(box);
  i.addEventListener('focus', () => nactiSeznam().catch(() => {}));
  i.addEventListener('input', () => setTimeout(napovez, 0, pole)); // až po nápovědě pod polem
  i.addEventListener('adresa', () => i.oninput());
  box.addEventListener('mousedown', (ev) => ev.preventDefault()); // klávesnice zůstane otevřená
  box.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) vyberAdresu(pole, box.navrhy[b.dataset.i]); });
}
// Pod adresou hned ukáže, jestli ji appka umí zařadit do trasy.
function napovedaAdresy(a, kam, kdo) {
  const p = a.trim() ? poloha({ adresa: a.trim(), poloha: vybranaPoloha(a.trim()) || kdo?.poloha }, poloha(stav.start)?.bod) : null;
  $(kam).textContent = !a.trim() ? '' : !p ? 'Tuhle obec neznám. Připiš do závorky větší obec poblíž.' : p.presne ? 'Přesnou polohu domu znám.' : `Do trasy zařadím podle místa: ${p.nazev}`;
}

const jakCasto = (r) => ({ 7: 'každý týden', 14: 'každé 2 týdny', 28: 'každé 4 týdny' }[r.dnu] || `každých ${r.dnu} dní`) + ', ' + datum(r.dalsi, { weekday: 'long' }) + (r.odpo ? ' odpoledne' : '');

/* ---------- opakovaný slib ---------- */
let upravaO = null;
function otevriOpak(id) {
  const r = stav.opakovani[id]; if (!r) return;
  upravaO = id; $('dlgOT').textContent = r.jmeno; $('oT').textContent = `Opakuje se ${jakCasto(r)}. Jednotlivý termín změníš nebo vynecháš přímo u slibu v seznamu.`;
  $('oKs').value = r.kusu; $('oCena').value = r.cena || ''; $('oPozn').value = r.poznamka; $('oE').textContent = '';
  $('dlgO').showModal();
}
// Pravidlo i jeho nevyřízené sliby od dneška; nove = null je odstraní.
function zmenOpak(st, id, nove) {
  const d = dnes(), sliby = {}, { [id]: r, ...opakovani } = st.opakovani;
  if (!r) throw stop('Tohle opakování mezitím někdo ukončil.');
  for (const [k, s] of Object.entries(st.sliby)) {
    if (s.opak !== id || s.predano || s.zaplaceno || s.den < d) sliby[k] = s;
    else if (nove) sliby[k] = { ...s, ...nove };
  }
  if (nove) opakovani[id] = { ...r, ...nove };
  return { ...st, sliby, opakovani };
}
async function ulozOpak(ev) {
  ev.preventDefault();
  const id = upravaO, kusu = cele($('oKs').value), cena = Number($('oCena').value || 0);
  $('oE').textContent = !(kusu > 0) ? 'Zadej počet jako celé číslo.' : !(cena >= 0) ? 'Cena nesmí být záporná.' : ''; if ($('oE').textContent) return;
  try {
    await sklad.zmen((st) => {
      const po = zmenOpak(st, id, { kusu, cena, poznamka: $('oPozn').value.trim() }), x = novaChyba(st, po, dnes());
      if (kusu > st.opakovani[id].kusu && tydneVolno(po, dnes()) < 0) throw stop('Tolik slepice pravidelně nesnesou.');
      if (x) throw stop(`Nevyjde to: ${denText(x.den)} by chybělo ${cislo(x.chybi)} ks.`);
      return po;
    });
    $('dlgO').close(); toast('Další termíny jsou upravené.');
  } catch (x) { console.error(x); $('oE').textContent = popisChyby(x); }
}
async function ukonciOpak() {
  const id = upravaO, r = stav.opakovani[id]; if (!r) return;
  const jeho = Object.fromEntries(Object.entries(stav.sliby).filter(([, s]) => s.opak === id && !s.predano && !s.zaplaceno && s.den >= dnes()));
  if (await zmen((st) => zmenOpak(st, id, null), `${r.jmeno}: opakování je ukončené.`, () => zmen((st) => {
    const po = { ...st, opakovani: { ...st.opakovani, [id]: r }, sliby: { ...st.sliby, ...jeho } };
    if (novaChyba(st, po, dnes())) throw stop('Vejce už mezitím někdo slíbil.');
    return po;
  }))) $('dlgO').close();
}

/* ---------- zpráva zákazníkovi ---------- */
let smsId = null, nabizim = null; // nabizim = komu se právě píše nabídka přebytku
function otevriSms(id) {
  const s = stav.sliby[id]; if (!s) return;
  smsId = id; nabizim = null; $('sSeg').hidden = false; $('dlgST').textContent = `Zpráva: ${s.jmeno}`;
  const c = telefonCislo(stav.zakaznici[zakaznikSlibu(stav, s)]?.telefon); $('sPos').hidden = !c; $('sPos').dataset.cislo = c || '';
  sablona(s.predano ? 'platba' : 'hotovo'); $('dlgS').showModal();
}
function sablona(typ) {
  const s = stav.sliby[smsId]; if (!s) return;
  document.querySelectorAll('[data-sablona]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sablona === typ));
  const ucet = stav.ucty[s.kdo] || stav.ucty[ja], ks = `${cislo(s.kusu)} ks`, podpis = ja || s.kdo;
  $('sText').value = {
    hotovo: `Dobrý den, vajíčka (${ks}) máme pro vás připravená.${s.cena && !s.zaplaceno ? ` Cena je ${kc(s.cena)}.` : ''}`,
    termin: `Dobrý den, vajíčka (${ks}) pro vás budeme mít v termínu ${datum(s.den, { weekday: 'long', day: 'numeric', month: 'numeric' })}${s.odpo ? ' odpoledne.' : ''} Hodí se vám to?`,
    platba: `Dobrý den, prosíme o zaplacení ${s.cena ? kc(s.cena) + ' ' : ''}za vajíčka (${ks}).${ucet ? ` Účet ${ucet}, variabilní symbol ${symbol(s)}.` : ''} Děkujeme.`,
  }[typ] + (podpis ? ` ${podpis}` : '');
  odkazSms();
}
const odkazSms = () => { $('sPos').href = `sms:${$('sPos').dataset.cislo}?&body=${encodeURIComponent($('sText').value)}`; };

/* ---------- záloha ---------- */
async function stahniZalohu() {
  if (zkusebni && self !== top) return toast('Stáhnout zálohu půjde až na vlastní adrese appky.');
  try {
    const text = JSON.stringify({ typ: 'vajicka-zaloha', verze: 1, vytvoreno: new Date().toISOString(), stav, archiv: await sklad.archiv() }, null, 1);
    const f = new File([text], `vajicka-zaloha-${dnes()}.json`, { type: 'application/json' });
    if (/iPhone|iPad/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] });
    else { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }
    pamet.set('zaloha', dnes()); kresli(); toast('Záloha je připravená.');
  } catch (x) { if (x.name !== 'AbortError') { console.error(x); toast('Zálohu se nepovedlo vytvořit.'); } }
}
async function nactiZalohu() {
  const f = $('zalF').files[0]; $('zalF').value = ''; if (!f) return;
  let o = null, novy = null; try { o = JSON.parse(await f.text()); novy = overZalohu(o); } catch { /* není to záloha */ }
  if (!novy) return toast('Tohle není záloha z téhle appky.');
  const kdy = new Date(o.vytvoreno);
  $('obnT').textContent = `Záloha${isNaN(kdy) ? '' : ' z ' + kdy.toLocaleString('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' })}: sliby ${Object.keys(novy.sliby).length}, zákazníci ${Object.keys(novy.zakaznici).length}, náklady ${Object.keys(novy.naklady).length}. Nahradí současná data u celé rodiny.`;
  $('obnAno').onclick = async () => { const stary = stav; if (await zmen(() => structuredClone(novy), 'Data jsou obnovená ze zálohy.', () => zmen(() => structuredClone(stary), 'Vráceno zpět.'))) $('obn').hidden = true; };
  $('obnNe').onclick = () => { $('obn').hidden = true; };
  $('obn').hidden = false; $('obn').scrollIntoView({ block: 'center' });
}

function kresliZakazniky(q) {
  const vse = Object.values(stav.sliby);
  const videt = Object.entries(stav.zakaznici).filter(([, z]) => !q || `${z.jmeno} ${z.telefon} ${z.adresa || ''} ${z.poznamka} ${z.kdo}`.toLocaleLowerCase('cs').includes(q)).sort((a, b) => a[1].jmeno.localeCompare(b[1].jmeno, 'cs'));
  $('dluhy').innerHTML = '<button class="hl" data-zak="" style="width:100%;margin-top:10px">+ Nový zákazník</button>';
  $('seznam').innerHTML = videt.map(([id, z]) => {
    const jeho = vse.filter((s) => zakaznikSlibu(stav, s) === id), ceka = jeho.filter((s) => !s.predano).reduce((n, s) => n + s.kusu, 0);
    const dluh = jeho.filter((s) => s.predano && !s.zaplaceno).reduce((n, s) => n + (+s.cena || 0), 0);
    return `<div class="s"><button class="t" data-zak="${e(id)}"><span><strong>${e(z.jmeno)}</strong><span class="m">${z.kdo ? 'zákazník: ' + e(z.kdo) : 'společný zákazník'}${ceka ? ` · slíbeno ${cislo(ceka)} ks` : ''}${dluh ? ` · <span class="red">dluží ${kc(dluh)}</span>` : ''}</span>${z.adresa ? `<span class="m">${e(z.adresa)}</span>` : ''}${z.poznamka ? `<span class="m">${e(z.poznamka)}</span>` : ''}</span><span class="m" style="flex:none">Upravit</span></button>${volat(z)}
      <div class="a"><button data-slibit="${e(id)}">Slíbit vajíčka</button></div></div>`;
  }).join('') || `<p class="mut" style="padding:28px 0">${q ? 'Nikdo takový tu není.' : 'Zatím žádní zákazníci. Uloží se sami s prvním slibem.'}</p>`;
}

const smazUpravu = (st, id) => { const { [id]: _, ...zb } = st.upravy; return { ...st, upravy: zb }; };

/* ---------- co je nového ---------- */
const textNovinky = (n) => `${n.co === 'slib' ? 'Nový slib' : 'Vydáno'}: ${n.jmeno} ${cislo(n.kusu)} ks${n.co === 'slib' ? ` na ${denText(n.den)}${n.odpo ? ' odpoledne' : ''}` : ''}${n.kdo ? ` (${n.kdo})` : ''}`;
let ohlaseno = Date.now();
// Když má někdo appku otevřenou a jiný telefon něco zapíše, ukáže se to hned.
function ohlasNove(prvni) {
  const v = novinky(stav, ohlaseno, zarizeni); if (!v.length) return;
  ohlaseno = Math.max(ohlaseno, v[0].cas); if (!prvni) toast(textNovinky(v[0]));
}

/* ---------- společné pro zápisy chovu ---------- */
const smazZaznam = (kde, id, text) => { const x = stav[kde][id]; return x ? zmen((st) => { const { [id]: _, ...zb } = st[kde]; return { ...st, [kde]: zb }; }, text, () => zmen((st) => ({ ...st, [kde]: { ...st[kde], [id]: x } }), 'Vráceno zpět.')) : Promise.resolve(); };
async function ulozDialog(dlg, tlacitko, chyba, uprav, text) {
  $(tlacitko).disabled = true; $(chyba).textContent = '';
  try { await sklad.zmen(uprav); $(dlg).close(); toast(text); }
  catch (x) { console.error(x); $(chyba).textContent = popisChyby(x); }
  $(tlacitko).disabled = false;
}
const zivaKrmiva = () => Object.entries(stav.krmiva).filter(([, k]) => !k.konec);
const datumCely = (d) => datum(d, { day: 'numeric', month: 'numeric', year: 'numeric' });

/* ---------- denní zápis ---------- */
let krmRadky = [], denCas = 0;
function otevriDen(d) { $('dDen').max = dnes(); $('dDen').value = d; nactiDen(d); $('dlgDen').showModal(); if (!zapsano(stav, d)) $('dVejce').focus(); }
function nactiDen(d) {
  const z = stav.denne[d]; denCas = z?.cas || 0;
  $('dVejce').value = z?.vejce ?? ''; $('dVejce').placeholder = `Průměr je ${cislo(snaskaDne(stav, d))}`;
  krmRadky = z?.krmeni ? Object.entries(z.krmeni).map(([id, x]) => ({ id, davka: x.davka, kg: x.kg, puvodni: x.davka })) : predvyplnKrmeni(stav, d);
  $('dE').textContent = ''; $('dSmaz').hidden = !z; kresliKrmeni();
}
// Uložená váha platí, dokud někdo nezmění dávku. Pozdější úprava odměrky starý zápis nemění.
const kgRadku = (r) => (r.kg !== undefined && +r.davka === r.puvodni ? r.kg : (+r.davka || 0) * (stav.krmiva[r.id]?.kgOdmerka || 0));
function kresliKrmeni() {
  const maji = zivaKrmiva(), nabidka = (r) => [...maji, ...(maji.some(([id]) => id === r.id) || !stav.krmiva[r.id] ? [] : [[r.id, stav.krmiva[r.id]]])].filter(([id]) => id === r.id || !krmRadky.some((x) => x.id === id));
  $('dKrm').innerHTML = krmRadky.map((r, i) => { const k = stav.krmiva[r.id], jm = e(k?.nazev || 'Smazané krmivo'); return `<div class="krmR"><select data-r="${i}" aria-label="Krmivo">${nabidka(r).map(([id, x]) => `<option value="${e(id)}" ${id === r.id ? 'selected' : ''}>${e(x.nazev)}</option>`).join('')}</select><button type="button" data-bezkrm="${i}" aria-label="Odebrat ${jm}">Odebrat</button>
    <div class="po"><button type="button" data-krok="-0.5" data-r="${i}" aria-label="Ubrat půl odměrky, ${jm}">−</button><input data-r="${i}" type="number" inputmode="decimal" min="0" max="1000" step="0.01" value="${e(r.davka)}" aria-label="Počet odměrek, ${jm}"><button type="button" data-krok="0.5" data-r="${i}" aria-label="Přidat půl odměrky, ${jm}">+</button></div><p class="mut" id="krmT${i}"></p></div>`; }).join('')
    || `<p class="mut" style="margin-top:6px">${maji.length ? 'Nic nesypáno.' : 'Krmivo zatím nemáte zapsané. Vejce jdou uložit i bez něj.'}</p>`;
  $('dDalsi').textContent = maji.length ? '+ Další krmivo' : '+ Založit první krmivo'; $('dDalsi').hidden = !!maji.length && maji.every(([id]) => krmRadky.some((r) => r.id === id));
  souhrnKrmeni();
}
function souhrnKrmeni() {
  const s = skladKrmiva(stav, dnes()), driv = stav.denne[$('dDen').value]?.krmeni || {};
  krmRadky.forEach((r, i) => {
    const k = stav.krmiva[r.id], v = kgRadku(r), zbude = (s[r.id]?.zbyva || 0) + (driv[r.id]?.kg || 0) - v;
    $('krmT' + i).textContent = `${desetinne(+r.davka || 0)} × ${k?.odmerka || 'odměrka'} = ${kg(v)}. ${zbude < 0 ? 'Podle zápisů tolik na skladu není, nezapomněl někdo zapsat nákup?' : `Ve skladu zbude ${kg(zbude)}.`}`;
    $('krmT' + i).className = zbude < 0 ? 'red' : 'mut';
  });
}
async function ulozDen(ev) {
  ev.preventDefault(); const d = $('dDen').value, text = $('dVejce').value, vejce = text === '' ? null : cele(text);
  const chyba = !d || d > dnes() ? 'Vyber dnešek nebo dřívější den.' : text !== '' && !(vejce >= 0) || !$('dVejce').validity.valid ? 'Počet vajec zadej jako celé číslo.' : krmRadky.some((r) => !(+r.davka >= 0)) ? 'Dávka nesmí být záporná.' : '';
  const krmeni = zivaKrmiva().length || krmRadky.length ? Object.fromEntries(krmRadky.filter((r) => +r.davka > 0).map((r) => [r.id, { davka: +r.davka, kg: kgRadku(r) }])) : null;
  $('dE').textContent = chyba || (vejce === null && !Object.keys(krmeni || {}).length ? 'Zapiš posbíraná vejce nebo krmení.' : ''); if ($('dE').textContent) return;
  await ulozDialog('dlgDen', 'dUloz', 'dE', (st) => {
    const z = st.denne[d]; if ((z?.cas || 0) !== denCas) throw stop(`Tenhle den mezitím zapsal ${z?.kdo || 'někdo jiný'}. Zavři okno a otevři zápis znovu.`);
    return { ...st, denne: { ...st.denne, [d]: { vejce, krmeni, kdo: ja, cas: Date.now() } } };
  }, `Zápis za ${denText(d)} je uložený.`);
}
async function smazDen() { const d = $('dDen').value; if (stav.denne[d]) { $('dlgDen').close(); await smazZaznam('denne', d, 'Denní zápis je smazaný.'); } }

/* ---------- odpis vajec ---------- */
const DUVODY = { doma: 'Doma', rozdano: 'Rozdáno', rozbite: 'Rozbité' };
let duvod = 'doma', odpisJiste = false;
function otevriOdpis() { duvod = 'doma'; odpisJiste = false; $('odKs').value = $('odKomu').value = $('odE').textContent = ''; kresliOdpis(); $('dlgOdp').showModal(); $('odKs').focus(); }
function kresliOdpis() {
  document.querySelectorAll('[data-duvod]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.duvod === duvod));
  $('odKomuB').hidden = duvod !== 'rozdano'; const n = cele($('odKs').value);
  $('odUloz').textContent = odpisJiste ? 'Přesto odepsat' : `Odepsat${n > 0 ? ` ${cislo(n)} ks` : ''}`; if (!odpisJiste) $('odE').textContent = '';
  const v = Object.entries(stav.odpisy).sort((a, b) => b[1].cas - a[1].cas).slice(0, 10);
  $('odSez').innerHTML = v.length ? `<h2 style="margin-top:24px">Poslední odpisy</h2>${v.map(([id, o]) => `<div class="li"><span><b>${cislo(o.kusu)} ks</b> <span class="mut" style="font-size:14px">${e([DUVODY[o.duvod], o.komu, denText(o.den), o.kdo && `zapsal(a) ${o.kdo}`].filter(Boolean).join(' · '))}</span></span><button type="button" data-odsmaz="${e(id)}">Smazat</button></div>`).join('')}` : '';
}
async function ulozOdpis(ev) {
  ev.preventDefault(); const kusu = cele($('odKs').value), id = crypto.randomUUID();
  if (!(kusu > 0)) { $('odE').textContent = 'Zadej počet jako celé číslo.'; return; }
  const o = { kusu, duvod, komu: duvod === 'rozdano' ? $('odKomu').value.trim() : '', den: dnes(), cas: Date.now(), kdo: ja }, po = { ...stav, odpisy: { ...stav.odpisy, [id]: o } };
  const chyba = stav.zasoba && !odpisJiste && novaChyba(stav, po, dnes());
  if (chyba) { odpisJiste = true; kresliOdpis(); $('odE').textContent = `Pak bude ${denText(chyba.den)} chybět ${cislo(chyba.chybi)} ks na slíbená vejce.`; return; }
  await ulozDialog('dlgOdp', 'odUloz', 'odE', (st) => ({ ...st, odpisy: { ...st.odpisy, [id]: o } }), `Odepsáno ${cislo(kusu)} ks.`);
}

/* ---------- krmivo ---------- */
function kresliKrmivo() {
  const d = dnes(), s = skladKrmiva(stav, d), vse = Object.entries(stav.krmiva);
  const karta = ([id, k]) => { const x = s[id]; return `<div class="s"><button class="t" data-krmivo="${e(id)}"><span><strong>${e(k.nazev)}</strong><span class="m">${x.vystaci !== null && x.zbyva > 0 ? `${x.vystaci ? `vystačí asi na ${dnuText(x.vystaci)}` : 'nevystačí ani na den'} · ` : ''}${x.cenaKg ? `${naKus(x.cenaKg)}/kg · ` : ''}${e(k.odmerka)} ${desetinne(k.kgOdmerka)} kg</span></span><span class="n ${x.zbyva < 0 ? 'red' : ''}">${kg(Math.max(0, x.zbyva))}</span></button>
    ${x.zbyva < -0.05 ? `<p class="red" style="font-size:14px;margin-top:4px">Podle zápisů se zkrmilo o ${kg(-x.zbyva)} víc, než bylo na skladu. Doplň nákup nebo sklad srovnej.</p>` : ''}<div class="a"><button data-nakup="${e(id)}">+ Naskladnit</button><button data-srovnat="${e(id)}">Srovnat sklad</button></div></div>`; };
  const ziva = vse.filter(([, k]) => !k.konec), stara = vse.filter(([, k]) => k.konec);
  let h = `<h2 style="margin-top:12px">Sklad krmiva</h2>${ziva.map(karta).join('') || '<p class="mut">Založ každé krmivo, které slepicím dáváte. Spotřeba se pak odečítá z denního zápisu.</p>'}
    <button class="hl" data-krmivo="" style="width:100%;min-height:52px;font-weight:800;margin-top:14px">+ Přidat krmivo</button>${ziva.length ? `<button data-denne="${d}" style="width:100%;margin-top:8px">Zapsat dnešní krmení</button>` : ''}`;
  const o = obdobiKrmiv(stav, d);
  if (vse.length) h += '<h2>Porovnání krmiv</h2>' + (o.length ? `<p class="mut">Je to vodítko, ne důkaz. Snášku mění i délka dne, pelichání a stáří slepic. Když v kurníku přisvěcujete, délka dne hraje menší roli.</p>${o.map((u, i) => [u, o[i - 1]]).slice(-6).reverse().map(([u, p]) => obdobi1(u, p)).join('')}` : '<p class="mut">Ukáže se, jakmile bude v denních zápisech krmení i vejce.</p>');
  if (stara.length) h += `<h2>Už nepoužívaná</h2>${stara.map(karta).join('')}`;
  const poh = Object.entries(stav.sklad).sort((a, b) => b[1].cas - a[1].cas).slice(0, 10);
  if (poh.length) h += `<h2>Poslední pohyby na skladu</h2>${poh.map(([id, p]) => `<div class="li"><span><b>${p.druh === 'nakup' ? '+' : 'Zbývá '}${kg(p.kg)}</b> ${e(stav.krmiva[p.krmivo]?.nazev || '')}<span class="mut" style="display:block;font-size:14px">${e([p.druh === 'nakup' ? (p.castka ? koruny(p.castka) : 'bez ceny') : 'srovnání skladu', datumCely(p.den), p.poznamka, p.kdo].filter(Boolean).join(' · '))}</span></span><button data-pohsmaz="${e(id)}">Smazat</button></div>`).join('')}`;
  $('n-krmivo').innerHTML = h;
}
function obdobi1(u, p) {
  const jm = u.ids.map((id) => stav.krmiva[id]?.nazev || 'Smazané krmivo').join(' + '), r = (a, b) => `<span>${a}</span><b>${b}</b>`;
  const ted = u.na100 ?? u.denne, driv = p && (u.na100 !== null && p.na100 !== null ? p.na100 : u.na100 === null && p.na100 === null ? p.denne : null), zmena = driv ? (ted / driv - 1) * 100 : null;
  // Delší den snášku zvedá, kratší sráží. Kolik přesně, se z dat oddělit nedá, proto jen upozornění.
  const svetla = p ? u.svetlo - p.svetlo : 0, jiny = `Den byl průměrně o ${hodinT(Math.abs(svetla))} ${svetla > 0 ? 'delší' : 'kratší'} než u předchozího krmiva.`;
  const oSvetle = Math.abs(svetla) < 1 ? '' : u.dost && zmena !== null && p.zapisu >= 3 && Math.abs(zmena) >= 3 ? `${jiny} ${zmena > 0 === svetla > 0 ? `${zmena > 0 ? 'Vyšší' : 'Nižší'} snášku tak mohlo způsobit i světlo, nejen krmivo.` : `Snáška přesto ${zmena > 0 ? 'stoupla' : 'klesla'}, světlo to tedy nevysvětluje.`}` : `${jiny} Počítej s tím, že snášku mění i světlo.`;
  return `<div class="s"><strong>${e(jm)}</strong><span class="m">${e(datumCely(u.od))} až ${e(datumCely(u.konec))} · zapsaných dní: ${cislo(u.zapisu)}</span><div class="tb">${r('Vajec denně', cislo(u.denne) + ' ks')}${u.na100 !== null ? r('Vajec denně na 100 nosnic', desetinne(Math.round(u.na100 * 10) / 10)) : ''}${u.dost && zmena !== null && p.zapisu >= 3 ? r('Snáška proti předchozímu', `${zmena > 0 ? '+' : ''}${desetinne(Math.round(zmena * 10) / 10)} %`) : ''}${r('Délka dne průměrně', hodinT(u.svetlo))}${r('Krmiva denně', kg(u.kgDen))}${u.gVejce ? r('Krmiva na vejce', cislo(u.gVejce) + ' g') : ''}${u.kcDen ? r('Stojí denně', koruny(u.kcDen)) : ''}${u.kcVejce ? r('Krmivo na vejce', naKus(u.kcVejce)) : ''}</div>
    ${u.dost ? '' : '<p class="mut" style="font-size:14px;margin-top:6px">Zatím krátké na závěr, počkej aspoň na 14 zapsaných dní.</p>'}${oSvetle ? `<p style="font-size:14px;margin-top:6px">${oSvetle}</p>` : ''}${u.nesouOd !== u.nesouDo || (p && p.nesouDo !== u.nesouOd) ? `<p style="font-size:14px;margin-top:6px">Pozor, změnil se i počet nosnic: ${cislo(p ? p.nesouDo : u.nesouOd)} → ${cislo(u.nesouDo)}.</p>` : ''}</div>`;
}
let upravaK = null;
function otevriKrmivo(id) {
  const k = id ? stav.krmiva[id] : null; if (id && !k) return; upravaK = id || null;
  $('dlgKrmT').textContent = k ? 'Upravit krmivo' : 'Nové krmivo'; $('kNaz').value = k?.nazev || ''; $('kOd').value = k?.odmerka || ''; $('kKg').value = k?.kgOdmerka || ''; $('kZas').value = $('kCena').value = $('kE').textContent = '';
  $('kNove').hidden = !!k; $('kKonec').hidden = !k; $('kKonec').textContent = !k ? '' : k.konec ? 'Zase používáme' : krmeno(id) ? 'Už nepoužíváme' : 'Smazat krmivo';
  $('dlgKrm').showModal(); if (!k) $('kNaz').focus();
}
const krmeno = (id) => Object.values(stav.denne).some((z) => z.krmeni?.[id]);
async function ulozKrmivo(ev) {
  ev.preventDefault(); const nazev = $('kNaz').value.trim(), kgOdmerka = Number($('kKg').value), zas = Number($('kZas').value || 0), castka = Number($('kCena').value || 0), id = upravaK, klic = id || crypto.randomUUID();
  const chyba = !nazev ? 'Napiš název krmiva.' : !(kgOdmerka > 0) ? 'Zadej, kolik kg se vejde do jedné odměrky.' : !(zas >= 0) || !(castka >= 0) ? 'Zásoba ani cena nesmí být záporná.' : castka && !zas ? 'K ceně doplň i kolik kg máte.' : Object.entries(stav.krmiva).some(([x, k]) => x !== id && k.nazev.toLocaleLowerCase('cs') === nazev.toLocaleLowerCase('cs')) ? 'Krmivo s tímhle názvem už máte.' : '';
  $('kE').textContent = chyba; if (chyba) return;
  await ulozDialog('dlgKrm', 'kUloz', 'kE', (st) => ({ ...st, krmiva: { ...st.krmiva, [klic]: { konec: false, ...st.krmiva[klic], nazev, odmerka: $('kOd').value.trim() || 'kýbl', kgOdmerka } },
    sklad: !id && zas ? { ...st.sklad, [crypto.randomUUID()]: { krmivo: klic, druh: 'nakup', kg: zas, castka, den: dnes(), cas: Date.now(), poznamka: 'zásoba na začátku', kdo: ja } } : st.sklad }), `${nazev}: uloženo.`);
}
async function ukonciKrmivo() {
  const id = upravaK, k = stav.krmiva[id]; if (!k) return; const smazat = !k.konec && !krmeno(id), drive = { k, sklad: Object.fromEntries(Object.entries(stav.sklad).filter(([, p]) => p.krmivo === id)) };
  if (await zmen((st) => {
    if (!smazat) return { ...st, krmiva: { ...st.krmiva, [id]: { ...st.krmiva[id], konec: !k.konec } } };
    if (Object.values(st.denne).some((z) => z.krmeni?.[id])) throw stop('Tímhle krmivem už mezitím někdo krmil.');
    const { [id]: _, ...krmiva } = st.krmiva; return { ...st, krmiva, sklad: Object.fromEntries(Object.entries(st.sklad).filter(([, p]) => p.krmivo !== id)) };
  }, smazat ? `${k.nazev}: krmivo je smazané.` : `${k.nazev}: ${k.konec ? 'zase se nabízí' : 'už se nebude nabízet'}.`, () => zmen((st) => ({ ...st, krmiva: { ...st.krmiva, [id]: drive.k }, sklad: { ...st.sklad, ...drive.sklad } }), 'Vráceno zpět.'))) $('dlgKrm').close();
}
let pohybK = null, pohybD = 'nakup';
function otevriPohyb(id, druh) {
  const k = stav.krmiva[id]; if (!k) return; pohybK = id; pohybD = druh; const nakup = druh === 'nakup';
  $('dlgPohT').textContent = `${nakup ? 'Naskladnit' : 'Srovnat sklad'}: ${k.nazev}`; $('pT').textContent = nakup ? 'Zapiš nákup nebo vlastní krmivo. Bez ceny se počítá zdarma.' : `Podle zápisů má zbývat ${kg(Math.max(0, skladKrmiva(stav, dnes())[id].zbyva))}. Rozdíl se započítá do nákladů na krmivo.`;
  $('pKgL').textContent = nakup ? 'Kolik kg' : 'Kolik kg opravdu zbývá'; $('pNak').hidden = !nakup; $('pUloz').textContent = nakup ? 'Naskladnit' : 'Srovnat sklad';
  $('pKg').value = $('pCena').value = $('pPozn').value = $('pE').textContent = ''; $('pDen').value = $('pDen').max = dnes(); $('dlgPoh').showModal(); $('pKg').focus();
}
async function ulozPohyb(ev) {
  ev.preventDefault(); const nakup = pohybD === 'nakup', x = $('pKg').value, n = Number(x), castka = Number($('pCena').value || 0), den = nakup ? $('pDen').value : dnes();
  const chyba = x === '' || !(nakup ? n > 0 : n >= 0) ? 'Zadej váhu v kg.' : nakup && !(castka >= 0) ? 'Cena nesmí být záporná.' : !den || den > dnes() ? 'Vyber dnešek nebo dřívější den.' : ''; $('pE').textContent = chyba; if (chyba) return;
  const p = { krmivo: pohybK, druh: pohybD, kg: n, castka: nakup ? castka : 0, den, cas: Date.now(), poznamka: $('pPozn').value.trim(), kdo: ja };
  await ulozDialog('dlgPoh', 'pUloz', 'pE', (st) => { if (!st.krmiva[p.krmivo]) throw stop('Tohle krmivo mezitím někdo smazal.'); return { ...st, sklad: { ...st.sklad, [crypto.randomUUID()]: p } }; }, nakup ? `Naskladněno ${kg(n)}.` : 'Sklad je srovnaný.');
}

/* ---------- slepice ---------- */
const UBYTKY = { uhynula: 'uhynulo', vyrazena: 'vyřazeno', prodana: 'prodáno' };
function kresliSlepice() {
  const d = dnes(), c = slepic(stav, d), sk = Object.entries(stav.slepice).sort((a, b) => (a[1].den < b[1].den ? -1 : 1));
  const posl = Object.keys(stav.denne).filter((x) => zapsano(stav, x) && x <= d && rozdilDnu(x, d) < 14 && slepic(stav, x).nesou).sort().slice(-7), nesly = posl.reduce((n, x) => n + slepic(stav, x).nesou, 0);
  let h = `<h2 style="margin-top:12px">Slepice</h2>`;
  if (sk.length) h += `<p class="big" style="font-size:56px">${cislo(c.celkem)}<small>slepic</small></p><p>${c.nesou === c.celkem ? 'Všechny už nesou.' : `Z toho nese ${cislo(c.nesou)}.`}${nesly ? ` Naposledy snášejí ${cislo(posl.reduce((n, x) => n + stav.denne[x].vejce, 0) / nesly * 100)} vajec denně na 100 nosnic.` : ''}</p>`;
  h += sk.map(([id, s]) => { const n = zivych(stav, id, d), vek = vekSlepic(s, d); return `<div class="s"><button class="t" data-skupina="${e(id)}"><span><strong>${e(s.nazev)}</strong><span class="m">${vek ? `stáří ${e(vek)}` : 'stáří neznámé'} · od ${e(datumCely(s.den))}${s.nese > d ? ` · mají začít nést ${e(datumCely(s.nese))}` : ''}</span></span><span class="n">${cislo(n)} ks</span></button>${n ? `<div class="a"><button data-ubytek="${e(id)}">Zapsat úbytek</button></div>` : ''}</div>`; }).join('') || '<p class="mut">Zapiš slepice, které teď máte. Každý další nákup přidej jako novou skupinu, ať se nemíchá stáří.</p>';
  h += '<button class="hl" data-skupina="" style="width:100%;min-height:52px;font-weight:800;margin-top:14px">+ Přidat slepice</button><button data-dokup style="width:100%;margin-top:8px">Vyplatí se dokoupit slepice?</button>';
  const ub = Object.entries(stav.ubytky).sort((a, b) => (a[1].den < b[1].den ? 1 : -1)).slice(0, 10);
  if (ub.length) h += `<h2>Úbytky</h2>${ub.map(([id, u]) => `<div class="li"><span><b>−${cislo(u.pocet)}</b> <span class="mut" style="font-size:14px">${e([stav.slepice[u.skupina]?.nazev, UBYTKY[u.duvod], datumCely(u.den), u.kdo].filter(Boolean).join(' · '))}</span></span><button data-ubsmaz="${e(id)}">Smazat</button></div>`).join('')}`;
  $('n-slepice').innerHTML = h;
}
// Výpočet nanečisto, nic se neukládá.
const POLE_DOKUPU = { pocet: 'qKs', cenaKs: 'qCena', tydnu: 'qTyd', roky: 'qRok', na100: 'qSn', krmivo: 'qKrm', dalsi: 'qDal', cena: 'qVej', prodano: 'qPro' };
let obalyKs = 0;
function otevriDokup() {
  const p = podkladyDokupu(stav, dnes()), h = (n, m = 100) => (n === null ? '' : Math.round(n * m) / m); obalyKs = p.obaly;
  $('qKs').value = 20; $('qRok').value = 2; $('qPro').value = 100; $('qCena').value = h(p.cenaKs, 1); $('qTyd').value = p.tydnu ?? ''; $('qSn').value = p.na100 === null ? '' : Math.min(100, h(p.na100, 1)); $('qKrm').value = h(p.krmivo); $('qDal').value = h(p.dalsi); $('qVej').value = h(p.cena);
  $('qSnT').textContent = p.snaskaZ === 'zapis' ? 'Vaše snáška za posledních 30 dní. Za celou dobu bývá jiná, v zimě a se stářím klesá.' : p.snaskaZ ? 'Z nastaveného průměru a počtu nosnic. Zpřesní se po týdnu denních zápisů.' : 'Zatím nemáte zapsané slepice, doplň odhad.';
  $('qKrmT').textContent = p.krmivo === null ? 'Z vašich zápisů to zatím nejde spočítat. Doplní se samo po týdnu zapsaného krmení s cenou.' : 'Z vašich zápisů za posledních 30 dní.';
  $('qVejT').textContent = p.cenaZ === 'prodej' ? 'Průměr z vašich prodejů za poslední tři měsíce.' : p.cenaZ ? 'Cena z Nastavení.' : '';
  kresliDokup(); $('dlgKup').showModal();
}
function kresliDokup() {
  const v = Object.fromEntries(Object.entries(POLE_DOKUPU).map(([k, id]) => [k, $(id).value === '' ? null : Number($(id).value)])), box = $('qV');
  const chybi = [['pocet', 'počet slepic'], ['cenaKs', 'cenu slepice'], ['tydnu', 'za kolik týdnů začnou nést'], ['na100', 'snášku'], ['krmivo', 'krmivo'], ['cena', 'cenu vejce'], ['prodano', 'kolik vajec prodáte']].filter(([k]) => v[k] === null).map((x) => x[1]);
  box.className = '';
  if (chybi.length) { box.innerHTML = `Doplň ${e(chybi.length > 1 ? `${chybi.slice(0, -1).join(', ')} a ${chybi.at(-1)}` : chybi[0])}.`; $('qR').innerHTML = ''; return; }
  if (Object.values(v).some((x) => x < 0) || !(v.pocet > 0) || v.prodano > 100 || v.na100 > 100) { box.className = 'ne'; box.textContent = 'Zkontroluj čísla. Počet musí být aspoň jedna, snáška i prodej nejvýš 100.'; $('qR').innerHTML = ''; return; }
  const r = dokup({ ...v, dalsi: v.dalsi || 0, obaly: obalyKs }), doba = v.roky === 1 ? 'Za rok' : `Za ${v.roky} ${v.roky < 5 ? 'roky' : 'let'}`, mes = r.zaplacenoMesicu === null ? 0 : Math.max(1, Math.ceil(r.zaplacenoMesicu)), volnych = stav.zasoba ? vyhled(stav, dnes())[0].volnych : 0;
  const li = (n, h) => `<div class="li p"><span>${n}</span><b>${h}</b></div>`;
  box.className = r.zisk > 0 ? '' : 'ne';
  box.innerHTML = `${r.zisk > 0 ? `Vyplatí se. ${doba} přinesou ${koruny(r.zisk)}.` : `Nevyplatí se. ${doba} proděláte ${koruny(-r.zisk)}.`}${r.zisk > 0 && mes ? `<p style="font-weight:400;font-size:14px;margin-top:4px">Zaplatí se zhruba za ${mes} ${mes === 1 ? 'měsíc' : mes < 5 ? 'měsíce' : 'měsíců'}.</p>` : ''}${jePrebytek(stav, dnes(), volnych) ? `<p class="red" style="font-size:14px;margin-top:4px">Teď máte ${cislo(volnych)} volných vajec. Nejdřív zvaž, jestli prodáte i ta navíc.</p>` : ''}`;
  $('qR').innerHTML = li('Vajec navíc týdně', `${cislo(r.tydne)} ks`) + li('Stačí prodat', r.staciProdat === null ? '<span class="red">nestačí ani všechna</span>' : `${Math.ceil(r.staciProdat - 1e-6)} % vajec navíc`) + li('Slepice koupit nejvýš za', r.cenaNejvic > 0 ? koruny(Math.floor(r.cenaNejvic)) : '<span class="red">ani zadarmo</span>')
    + li('Tržby navíc', koruny(r.trzby)) + li('Koupě slepic', koruny(-r.koupe)) + li('Krmivo', koruny(-r.krmivo)) + (r.dalsi ? li('Další péče', koruny(-r.dalsi)) : '') + (r.obaly > 0.5 ? li('Obaly', koruny(-r.obaly)) : '');
}
let upravaG = null, neseRucne = false;
const vekZadany = () => ($('gVek').value === '' ? null : Number($('gVek').value));
const dopoctiNese = () => { if (!neseRucne && $('gDen').value) $('gNese').value = neseOd($('gDen').value, vekZadany(), $('gVekJ').value); };
function otevriSkupinu(id) {
  const s = id ? stav.slepice[id] : null; if (id && !s) return; upravaG = id || null; neseRucne = !!s;
  $('dlgSleT').textContent = s ? 'Upravit slepice' : 'Přidat slepice'; $('gNaz').value = s?.nazev || ''; $('gKs').value = s?.pocet || ''; $('gDen').max = dnes(); $('gDen').value = s?.den || dnes(); $('gVek').value = s?.vek ?? ''; $('gVekJ').value = s?.vekJ || 't'; $('gNese').value = s?.nese || ''; $('gCena').value = s?.cena || ''; $('gE').textContent = ''; $('gSmaz').hidden = !s;
  const rozlozeno = stav.naklady['slepice-' + id]?.mesicu || 24; $('gRok').innerHTML = [...new Set([1, 12, 24, 36, 48, 60, rozlozeno])].sort((a, b) => a - b).map((m) => `<option value="${m}">${m === 1 ? 'Započítat hned celou' : m % 12 ? `${m} měsíců` : LETA(m)}</option>`).join(''); $('gRok').value = rozlozeno;
  dopoctiNese(); $('dlgSle').showModal(); if (!s) $('gNaz').focus();
}
async function ulozSkupinu(ev) {
  ev.preventDefault(); const nazev = $('gNaz').value.trim(), pocet = cele($('gKs').value), den = $('gDen').value, vek = vekZadany(), nese = $('gNese').value, cena = Number($('gCena').value || 0), id = upravaG, klic = id || crypto.randomUUID(), nak = 'slepice-' + klic;
  const ubylo = Object.values(stav.ubytky).reduce((n, u) => (u.skupina === id ? n + u.pocet : n), 0);
  const chyba = !nazev ? 'Napiš název skupiny.' : !(pocet > 0) ? 'Zadej počet jako celé číslo.' : pocet < ubylo ? `Z téhle skupiny už ubylo ${ubylo}, počet nemůže být menší.` : !den || den > dnes() ? 'Vyber dnešek nebo dřívější den.' : vek !== null && !(vek >= 0) ? 'Stáří nesmí být záporné.' : !nese ? 'Vyber, od kdy nesou.' : !(cena >= 0) ? 'Cena nesmí být záporná.' : '';
  $('gE').textContent = chyba; if (chyba) return;
  await ulozDialog('dlgSle', 'gUloz', 'gE', (st) => {
    const { [nak]: puvodni, ...naklady } = st.naklady;
    if (cena) naklady[nak] = { kdo: ja, ...puvodni, mesicu: +$('gRok').value, druh: 'Nové slepice', castka: cena, den, poznamka: `${nazev}, ${pocet} ks` };
    return { ...st, naklady, slepice: { ...st.slepice, [klic]: { nazev, pocet, den, vek, vekJ: $('gVekJ').value, nese, cena } } };
  }, `${nazev}: uloženo.`);
}
async function smazSkupinu() {
  const id = upravaG, s = stav.slepice[id], nak = 'slepice-' + id; if (!s) return; const n = stav.naklady[nak], ub = Object.fromEntries(Object.entries(stav.ubytky).filter(([, u]) => u.skupina === id));
  if (await zmen((st) => { const { [id]: _, ...slepice } = st.slepice, { [nak]: __, ...naklady } = st.naklady; return { ...st, slepice, naklady, ubytky: Object.fromEntries(Object.entries(st.ubytky).filter(([, u]) => u.skupina !== id)) }; }, `${s.nazev}: skupina je smazaná.`,
    () => zmen((st) => ({ ...st, slepice: { ...st.slepice, [id]: s }, ubytky: { ...st.ubytky, ...ub }, naklady: n ? { ...st.naklady, [nak]: n } : st.naklady }), 'Vráceno zpět.'))) $('dlgSle').close();
}
function otevriUbytek(id) {
  const d = dnes(), sk = Object.entries(stav.slepice).filter(([x]) => zivych(stav, x, d)).sort((a, b) => ((narozeni(a[1]) || a[1].den) < (narozeni(b[1]) || b[1].den) ? -1 : 1)); if (!sk.length) return;
  $('bSk').innerHTML = sk.map(([x, s]) => `<option value="${e(x)}">${e(s.nazev)} (${cislo(zivych(stav, x, d))} ks)</option>`).join(''); $('bSk').value = id || sk[0][0];
  $('bKs').value = 1; $('bDen').value = $('bDen').max = d; $('bDuv').value = 'uhynula'; $('bE').textContent = ''; $('dlgUby').showModal();
}
async function ulozUbytek(ev) {
  ev.preventDefault(); const u = { skupina: $('bSk').value, pocet: cele($('bKs').value), duvod: $('bDuv').value, den: $('bDen').value, kdo: ja };
  const chyba = !(u.pocet > 0) ? 'Zadej počet jako celé číslo.' : !u.den || u.den > dnes() || u.den < stav.slepice[u.skupina]?.den ? 'Vyber den, kdy už jste je měli, nejpozději dnešek.' : ''; $('bE').textContent = chyba; if (chyba) return;
  await ulozDialog('dlgUby', 'bUloz', 'bE', (st) => { if (zivych(st, u.skupina, dnes()) < u.pocet) throw stop('Tolik slepic v téhle skupině není.'); return { ...st, ubytky: { ...st.ubytky, [crypto.randomUUID()]: u } }; }, `Úbytek ${cislo(u.pocet)} ks je zapsaný.`);
}

let upravaZ = null;
function otevriZakaznika(id) {
  const z = id ? stav.zakaznici[id] : null; if (id && !z) return;
  upravaZ = id || null; skryjAdresy();
  $('dlgZT').textContent = z ? 'Upravit zákazníka' : 'Nový zákazník';
  $('zAdr').value = z?.adresa || ''; napovedaAdresy($('zAdr').value, 'zAdrT', z);
  $('zJmeno').value = z?.jmeno || ''; $('zTel').value = z?.telefon || ''; $('zPozn').value = z?.poznamka || '';
  $('zKdo').innerHTML = volbyLidi(z ? z.kdo : ja); $('zKdo').options[0].textContent = 'Společný';
  $('zE').textContent = ''; $('zSmaz').hidden = !z; $('dlgZ').showModal();
}
async function ulozZak(ev) {
  ev.preventDefault();
  const id = upravaZ, klic = id || crypto.randomUUID();
  const z = { jmeno: $('zJmeno').value.trim(), telefon: $('zTel').value.trim(), adresa: $('zAdr').value.trim(), poznamka: $('zPozn').value.trim(), kdo: $('zKdo').value };
  const chyba = !z.jmeno ? 'Napiš jméno.' : z.telefon && !telefonCislo(z.telefon) ? 'Telefon nesedí, zkontroluj číslo.' : ''; $('zE').textContent = chyba; if (chyba) return;
  try {
    await sklad.zmen((st) => {
      const jiny = najdiZakaznika(st, z.jmeno);
      if (jiny && jiny !== id) throw stop('Zákazník s tímhle jménem už existuje. Přidej třeba příjmení nebo ulici.');
      if (id && !st.zakaznici[id]) throw stop('Tohohle zákazníka mezitím někdo smazal.');
      // Přejmenování se propíše i do jeho slibů.
      const sliby = Object.fromEntries(Object.entries(st.sliby).map(([k, s]) => [k, id && zakaznikSlibu(st, s) === id ? { ...s, zakaznik: id, jmeno: z.jmeno } : s]));
      const opakovani = Object.fromEntries(Object.entries(st.opakovani).map(([k, r]) => [k, id && zakaznikSlibu(st, r) === id ? { ...r, zakaznik: id, jmeno: z.jmeno } : r]));
      return { ...st, sliby, opakovani, zakaznici: { ...st.zakaznici, [klic]: { dovoz: false, ...st.zakaznici[id], ...z, ...(vybranaPoloha(z.adresa) ? { poloha: vybranaPoloha(z.adresa) } : {}) } } };
    });
    $('dlgZ').close(); toast(`${z.jmeno}: uloženo.`);
  } catch (x) { console.error(x); $('zE').textContent = popisChyby(x); }
}

const vyplni = (id, h) => { if (document.activeElement !== $(id)) $(id).value = h; };
function kresliNastaveni() {
  const d = dnes();
  $('zasT').textContent = stav.zasoba ? `Podle výpočtu má být doma ${cislo(Math.max(0, zasobaDnes(stav, d)))} ks${sberZapocten(stav, d) ? '' : ' bez dnešního sběru'}. Naposledy spočítáno: ${denText(stav.zasoba.den)}` : 'Zatím nespočítáno.';
  $('zalT').textContent = pamet.get('zaloha') ? `Naposledy z tohoto telefonu: ${denText(pamet.get('zaloha'))}` : 'Z tohoto telefonu zatím žádná záloha.';
  const upr = Object.entries(stav.upravy).sort((a, b) => b[1].cas - a[1].cas).slice(0, 10);
  $('upravy').innerHTML = (upr.length ? '<p class="mut" style="margin-top:14px">Starší úpravy počtu</p>' : '') + upr.map(([id, u]) => `<div class="li"><span><b>${u.kusu > 0 ? '+' : '−'}${cislo(Math.abs(u.kusu))} ks</b> <span class="mut" style="font-size:14px">${e(denText(u.den))}${u.kdo ? ' · ' + e(u.kdo) : ''}${u.poznamka ? ' · ' + e(u.poznamka) : ''}</span></span>${stav.zasoba && u.cas > stav.zasoba.cas ? `<button data-upsmaz="${e(id)}">Smazat</button>` : '<span class="mut" style="font-size:14px">před přepočtem</span>'}</div>`).join('');
  const sn = [...stav.snaska].sort((a, b) => (a.od < b.od ? -1 : 1)), plati = sn.filter((z) => z.od <= d).pop() || sn[0];
  $('snaska').innerHTML = sn.map((z) => `<div class="li" style="min-height:48px"><span>od ${datum(z.od, { day: 'numeric', month: 'numeric', year: 'numeric' })}: <b>${cislo(z.kusu)} ks denně</b>${z === plati ? ' (teď)' : ''}</span>${sn.length > 1 && z !== plati ? `<button data-snsmaz="${e(z.od)}">Smazat</button>` : ''}</div>`).join('');
  vyplni('cena', stav.cena || ''); vyplni('domu', stav.domuTydne || 0); $('domuB').hidden = !stav.domuTydne; kresliSber();
  vyplni('roAdr', stav.start?.adresa || ''); vyplni('roSp', stav.spotreba || ''); vyplni('roHod', stav.hodina || ''); vyplni('roNaf', stav.nafta || ''); vyplni('roRy', stav.rychlost); vyplni('roMin', stav.minut); kresliCenuCesty(); napovedaAdresy($('roAdr').value, 'roT', stav.start);
  $('lide').innerHTML = stav.lide.map((l) => `<div class="li"><span>${e(l)}</span><button data-lsmaz="${e(l)}">Odebrat</button></div>`).join('') || '<p class="mut">Přidej jména všech, kdo budou vajíčka slibovat.</p>';
  $('ja').innerHTML = volbyLidi(ja);
  $('ucty').innerHTML = Object.entries(stav.ucty).map(([j, u]) => `<div class="li"><span>${e(j)}<span class="mut" style="display:block;font-size:14px">${e(u)}</span></span><button data-ucsmaz="${e(j)}">Smazat</button></div>`).join('');
  if (document.activeElement !== $('ucKdo')) $('ucKdo').innerHTML = volbyLidi($('ucKdo').value || ja);
}

/* ---------- náklady a vyhodnocení ---------- */
const DRUHY = ['Krmivo', KURNIK, 'Vitamíny', 'Podestýlka', 'Veterinář', 'Nové slepice', 'Obaly', 'Energie a voda', 'Doprava', 'Řidič', 'Vybavení', 'Ostatní'];
const koruny = (n) => cislo(n || 0) + ' Kč';
const naKus = (n) => n.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Kč';
const kg = (n) => (Math.round(n * 10) / 10).toLocaleString('cs-CZ', { maximumFractionDigits: 1 }) + ' kg';
const desetinne = (n) => n.toLocaleString('cs-CZ', { maximumFractionDigits: 2 });
const dnuText = (n) => `${cislo(n)} ${n === 1 ? 'den' : n > 1 && n < 5 ? 'dny' : 'dní'}`;
const naDnu = (n) => (n ? `asi na ${dnuText(n)}` : 'nevystačí ani na den');
const krmivoRucne = (m) => Object.values(stav.naklady).reduce((n, x) => (x.druh === 'Krmivo' ? n + podilNakladu(x, m) : n), 0);
let nakl = 'penize', obdobi = 'mesic', mesic = dnes().slice(0, 7), upravaN = null;

function kresliNaklady() {
  document.querySelectorAll('#v-naklady [data-nakl]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.nakl === nakl));
  for (const x of ['penize', 'krmivo', 'slepice', 'provoz']) $('n-' + x).hidden = x !== nakl;
  if (nakl === 'krmivo') return kresliKrmivo();
  if (nakl === 'slepice') return kresliSlepice();
  if (nakl === 'provoz') return kresliProvoz();
  const ted = dnes().slice(0, 7), rok = obdobi === 'rok';
  const r = rok ? vyhodnotRok(stav, mesic.slice(0, 4), ted) : vyhodnot(stav, mesic);
  document.querySelectorAll('[data-obd]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.obd === obdobi));
  const max = Math.max(1, r.trzby, r.nakladyProdej), nyni = rok ? mesic.slice(0, 4) === ted.slice(0, 4) : mesic === ted;
  const konec = rok ? mesic.slice(0, 4) >= ted.slice(0, 4) : mesic >= ted;
  $('vysl').innerHTML = `<div class="per"><button data-posun="-1" aria-label="Předchozí období">‹</button><b>${rok ? mesic.slice(0, 4) : e(datum(mesic + '-01', { month: 'long', year: 'numeric' }))}</b><button data-posun="1" aria-label="Další období" ${konec ? 'disabled' : ''}>›</button></div>
    <h1 style="margin-top:16px">${r.zisk < 0 ? 'Ztráta' : 'Zisk'} z prodeje${nyni ? ' zatím' : ''}</h1><p class="big" style="font-size:56px">${cislo(Math.abs(r.zisk))}<small>Kč</small></p>
    <div class="cmp"><span>Tržby</span><span><i class="t" style="width:${r.trzby / max * 100}%"></i></span><b>${koruny(r.trzby)}</b><span>Náklady</span><span><i style="width:${Math.max(0, r.nakladyProdej / max * 100)}%"></i></span><b>${koruny(r.nakladyProdej)}</b></div>`;

  const radek = (n, h) => `<div class="li p"><span>${n}</span><b>${h}</b></div>`;
  const rucne = rok ? r.mesice.reduce((n, m) => n + krmivoRucne(m.mesic), 0) : krmivoRucne(mesic);
  let h = r.krmivo.kc && rucne ? `<div class="al">Krmivo se tu možná počítá dvakrát: ${koruny(rucne)} je zapsáno částkou a ${koruny(r.krmivo.kc)} podle spotřeby ze skladu. Pokud jde o stejný nákup, smaž ho dole v Zapsaných nákladech.</div>` : '';
  const zn = (n) => `<span class="${n < -0.5 ? 'red' : ''}">${n > 0.5 ? '+' : ''}${koruny(n)}</span>`, mala = (t) => `<span class="mut" style="font-size:14px;display:block">${t}</span>`, obch = maSazbu(stav, 'obchod');
  h += `<h2>Vyplatí se to?</h2>${radek('Zisk z prodeje', zn(r.zisk))}`;
  if (r.doma) h += radek(`${r.uspora < 0 ? 'Vejce domů vyšla dráž' : 'Ušetřeno za vejce domů'}${mala(`${cislo(r.doma)} ks ${obch ? 'by v obchodě stálo' : 'by se prodalo za'} ${koruny(r.domaObchod)}, vás stála ${koruny(r.domaKc)}`)}`, zn(r.uspora));
  if (r.rozdanoKc) h += radek(`Rozdaná vejce${mala(`${cislo(r.rozdano)} ks za to, co vás stála`)}`, zn(-r.rozdanoKc));
  if (r.doma || r.rozdanoKc) h += radek('<b>Celkem pro rodinu</b>', zn(r.prinos));
  if (r.prace) h += radek(`Vaše práce${mala(`${hodinCislo(r.hodin)}${r.pece < r.prace - 0.5 ? ' i s rozvozem' : ''}`)}`, zn(-r.prace)) + radek('<b>Po odečtení práce</b>', zn(r.poPraci)) + (r.hodin ? radek('Hodina práce vám vynese', koruny(r.prinos / r.hodin)) : '');
  const chybiTu = [r.doma && !obch && 'cenu vejce v obchodě', !Object.values(stav.prubezne).some((p) => p.druh === 'prace') && 'svůj čas', !Object.values(stav.naklady).some((n) => n.druh === KURNIK) && 'kurník', !Object.values(stav.prubezne).some((p) => p.druh === 'elektrina') && 'elektřinu'].filter(Boolean);
  if (chybiTu.length) h += `<div class="al" style="border-color:var(--line)">Pro přesnější výsledek doplň ${chybiTu.length > 1 ? `${chybiTu.slice(0, -1).join(', ')} a ${chybiTu.at(-1)}` : chybiTu[0]}.<button data-nakl="provoz" style="margin-top:8px;width:100%">Otevřít Provoz</button></div>`;
  h += '<h2>Na jedno vejce</h2>';
  h += r.naVejce ? radek('Stojí vás', naKus(r.naVejce)) : '';
  h += r.krmivo.kc && r.krmivo.vejce ? radek('Z toho krmivo ze skladu', naKus(r.krmivo.kc / r.krmivo.vejce)) : '';
  h += r.pece && r.zatim > r.rozbite ? radek('Stojí vás i s prací', naKus(r.naVejce + r.pece / (r.zatim - r.rozbite))) : '';
  h += r.kusu ? radek('Prodáváte průměrně za', naKus(r.trzby / r.kusu)) : '';
  if (r.nezaplaceno) h += radek('Z tržeb ještě nezaplaceno', `<span class="red">${koruny(r.nezaplaceno)}</span>`);
  if (r.ceka) h += radek('Přibude po předání slíbených', koruny(r.ceka));
  const kam = (nazev, ks) => radek(nazev, `${cislo(ks)} ks`);
  h += `<h2>Kam šla vejce</h2>${kam(nyni ? 'Sneseno zatím' : 'Sneseno', r.zatim)}${kam('Prodáno', r.kusu)}${kam('Doma', r.doma)}${kam('Rozdáno', r.rozdano)}${kam('Rozbité', r.rozbite)}<button data-odepsat style="width:100%;margin-top:10px">Odepsat vejce nebo opravit odpis</button>`;
  const druhy = Object.entries(r.druhy).sort((a, b) => b[1] - a[1]);
  if (druhy.length) h += `<h2>Za co utrácíte</h2>${druhy.map(([d, c]) => `<div style="padding:8px 0"><div class="row" style="justify-content:space-between"><span>${e(d)}</span><b>${koruny(c)}</b></div><span class="bar" style="margin-top:4px"><i style="width:${Math.max(0, c / druhy[0][1] * 100)}%"></i></span></div>`).join('')}${r.krmivo.kc ? `<p class="mut" style="font-size:14px">Krmivo ze skladu: zkrmeno ${kg(r.krmivo.kg)}.${r.krmivo.odhadDnu ? ` Dny bez zápisu (${r.krmivo.odhadDnu}) jsou odhad.` : ''}</p>` : ''}${r.domaKc + r.rozdanoKc > 0.5 ? `<p class="mut" style="font-size:14px">Z toho ${koruny(r.domaKc + r.rozdanoKc)} stála vejce snědená doma a rozdaná. Do nákladů na prodej se nepočítají.</p>` : ''}`;
  if (rok && r.mesice.length) h += `<h2>Po měsících</h2><table class="rok"><thead><tr><th>Měsíc</th><th>Tržby</th><th>Náklady</th><th>Zisk</th></tr></thead><tbody>${r.mesice.map((m) => `<tr><td>${e(datum(m.mesic + '-01', { month: 'long' }))}</td><td>${cislo(m.trzby)}</td><td>${cislo(m.nakladyProdej)}</td><td class="${m.zisk < 0 ? 'red' : ''}"><b>${cislo(m.zisk)}</b></td></tr>`).join('')}</tbody></table>`;
  const sem = Object.entries(stav.naklady).filter(([, n]) => (rok ? r.mesice.some((m) => podilNakladu(n, m.mesic)) : podilNakladu(n, mesic))).sort((a, b) => (a[1].den < b[1].den ? 1 : -1));
  h += `<h2>Zapsané náklady</h2>` + (sem.map(([id, n]) => `<div class="s"><button class="t" data-nak="${e(id)}"><span><strong>${e(n.druh)}</strong><span class="m">${e(datum(n.den, { day: 'numeric', month: 'numeric', year: 'numeric' }))}${n.mesicu > 1 ? ` · na ${n.mesicu} měs., ${koruny(n.castka / n.mesicu)} měsíčně` : ''}${n.kdo ? ' · ' + e(n.kdo) : ''}</span>${n.poznamka ? `<span class="m">${e(n.poznamka)}</span>` : ''}</span><span class="n">${koruny(n.castka)}</span></button></div>`).join('') || '<p class="mut">Za tohle období tu nic není.</p>');
  $('rozbor').innerHTML = h;
}

function otevriNaklad(id, majetek) {
  const n = id ? stav.naklady[id] : null; if (id && !n) return;
  upravaN = id || null;
  $('dlgNT').textContent = n ? 'Upravit náklad' : 'Přidat náklad';
  const samy = [Object.keys(stav.krmiva).length && 'Krmivo', Object.keys(stav.slepice).length && 'Nové slepice'].filter(Boolean); $('nKrm').hidden = !samy.length || !!n;
  $('nDruh').innerHTML = [...new Set([...DRUHY.filter((x) => !samy.includes(x)), ...(n ? [n.druh] : [])])].map((d) => `<option>${e(d)}</option>`).join('');
  $('nDruh').value = n?.druh || (majetek ? KURNIK : DRUHY.find((x) => x !== KURNIK && !samy.includes(x)));
  $('nMes').innerHTML = [1, 2, 3, 4, 6, 12, 24, 36, 48, 60, 96, 120, 180, 240, 360].map((m) => `<option value="${m}">${m === 1 ? 'Jen na tento měsíc' : m >= 12 ? LETA(m) : `${m} ${m < 5 ? 'měsíce' : 'měsíců'}`}</option>`).join('');
  $('nMes').value = n?.mesicu || (majetek ? 120 : 1); $('nCastka').value = n?.castka || ''; $('nDen').value = n?.den || dnes(); $('nDen').max = dnes();
  $('nPozn').value = n?.poznamka || ''; $('nE').textContent = ''; $('nSmaz').hidden = !n;
  rozpis(); $('dlgN').showModal();
}
const rozpis = () => { const m = +$('nMes').value, c = +$('nCastka').value; $('nRoz').textContent = m > 1 && c > 0 ? `Do vyhodnocení se započítá ${koruny(c / m)} měsíčně${m >= 24 ? ', i zpětně od data nákupu' : ''}.` : ''; };

async function ulozNaklad(ev) {
  ev.preventDefault();
  const castka = Number($('nCastka').value), den = $('nDen').value, id = upravaN, klic = id || crypto.randomUUID();
  const chyba = !(castka > 0) ? 'Zadej částku.' : !den ? 'Vyber datum.' : ''; $('nE').textContent = chyba; if (chyba) return;
  const novy = { druh: $('nDruh').value, castka, den, mesicu: +$('nMes').value, poznamka: $('nPozn').value.trim() };
  $('nUloz').disabled = true;
  try {
    await sklad.zmen((st) => {
      if (id && !st.naklady[id]) throw stop('Tenhle náklad mezitím někdo smazal.');
      return { ...st, naklady: { ...st.naklady, [klic]: { kdo: ja, ...st.naklady[id], ...novy } } };
    });
    $('dlgN').close(); toast(`${novy.druh}: ${koruny(castka)} uloženo.`);
  } catch (x) { console.error(x); $('nE').textContent = popisChyby(x); }
  $('nUloz').disabled = false;
}


/* ---------- provoz: sazby, elektřina, práce, kurník ---------- */
const MESICE = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const JAK = { d: 'denně', t: 'týdně', m: 'měsíčně' };
const sezona = (p) => (p.mesOd && p.mesDo ? `${MESICE[p.mesOd - 1]} až ${MESICE[p.mesDo - 1]}` : '');
const hodinCislo = (n) => `${(Math.round(n * 10) / 10).toLocaleString('cs-CZ')} h`;
function kresliProvoz() {
  const d = dnes(), v = Object.entries(stav.prubezne), kwh = sazba(stav, 'kwh', d), hod = sazba(stav, 'hodina', d);
  const plati = (p) => p.od <= d && (!p.do || d <= p.do);
  const radek = ([id, p]) => {
    const el = p.druh === 'elektrina', mnoz = (el ? kwhDenne(p) : hodinDenne(p)) * 30.4375, ted = bezi(p, d);
    const popis = [el ? (p.kwh ? `${desetinne(p.kwh)} kWh měsíčně` : `${desetinne(p.w)} W, ${desetinne(p.h)} h denně`) : `${desetinne(p.minut)} min ${JAK[p.jak]}`, sezona(p), p.do ? `${plati(p) ? 'do' : 'skončilo'} ${datumCely(p.do)}` : p.od > d ? `od ${datumCely(p.od)}` : !ted ? 'teď neběží' : ''].filter(Boolean).join(' · ');
    return `<div class="s"><button class="t" data-prubezne="${e(id)}"><span><strong>${e(p.nazev)}</strong><span class="m">${e(popis)}</span></span><span class="n" style="text-align:right">${koruny(mnoz * (el ? kwh : hod))}<span class="m" style="font-weight:400">za měsíc${el ? `, ${desetinne(Math.round(mnoz * 10) / 10)} kWh` : `, ${hodinCislo(mnoz)}`}</span></span></button></div>`;
  };
  const cast = (druh) => v.filter(([, p]) => p.druh === druh).sort((a, b) => plati(b[1]) - plati(a[1]) || (a[1].od < b[1].od ? -1 : 1)).map(radek).join('');
  const s = (co, jedn, nahrada) => (maSazbu(stav, co) ? `${naKus(sazba(stav, co, d))}${jedn}` : `<span class="mut" style="font-weight:400">${nahrada}</span>`), li = (n, h) => `<div class="li p"><span>${n}</span><b>${h}</b></div>`;
  const maj = Object.entries(stav.naklady).filter(([, n]) => n.mesicu >= 24 || n.druh === KURNIK).sort((a, b) => b[1].castka - a[1].castka);
  $('n-provoz').innerHTML = `<h2 style="margin-top:12px">S čím se počítá</h2>${li('Elektřina', s('kwh', '/kWh', 'nezadáno'))}${li('Hodina vaší práce', s('hodina', '', hod ? `${koruny(hod)} jako řidič` : 'nezadáno'))}${li('Vejce v obchodě', s('obchod', '', 'nezadáno'))}<button data-sazby style="width:100%;margin-top:10px">Upravit</button>
    <h2>Kurník, slepice a vybavení</h2><p class="mut">Velký nákup se rozloží na celou dobu, kdy bude sloužit. Do každého měsíce se započítá jen jeho díl.</p>${maj.map(([id, n]) => { const o = odpis(n, d); return `<div class="s"><button class="t" data-nak="${e(id)}"><span><strong>${e(n.poznamka || n.druh)}</strong><span class="m">${e(koruny(n.castka))}, ${e(datumCely(n.den))} · zbývá odepsat ${e(koruny(o.zbyva))}</span></span><span class="n" style="text-align:right">${koruny(o.podil < 1 ? n.castka / n.mesicu : 0)}<span class="m" style="font-weight:400">za měsíc</span></span></button><span class="bar" style="margin-top:8px;height:8px"><i style="width:${o.podil * 100}%"></i></span></div>`; }).join('')}<button class="hl" data-majetek style="width:100%;margin-top:12px">+ Přidat kurník nebo vybavení</button>
    <h2>Elektřina</h2>${cast('elektrina') || '<p class="mut">Světlo, topení v napáječce, líheň a podobně.</p>'}${v.some(([, p]) => p.druh === 'elektrina') && !maSazbu(stav, 'kwh') ? '<p class="red" style="margin-top:8px">Doplň nahoře cenu za kWh, jinak se elektřina počítá zdarma.</p>' : ''}<button class="hl" data-novyprub="elektrina" style="width:100%;margin-top:12px">+ Přidat spotřebič</button>
    <h2>Vaše práce</h2>${cast('prace') || '<p class="mut">Krmení, sběr, úklid. Čas za volantem se bere ze zapsaných rozvozů.</p>'}<button class="hl" data-novyprub="prace" style="width:100%;margin-top:12px">+ Přidat práci</button>`;
}
function otevriSazby() {
  const d = dnes(); for (const [id, co] of [['sKwh', 'kwh'], ['sHod', 'hodina'], ['sObch', 'obchod']]) $(id).value = maSazbu(stav, co) ? sazba(stav, co, d) : '';
  $('sHod').placeholder = stav.hodina ? `${stav.hodina} jako řidič` : ''; $('sOd').value = d; $('sOdB').hidden = !stav.sazby.length; $('sE').textContent = ''; $('dlgSaz').showModal();
}
async function ulozSazby(ev) {
  ev.preventDefault(); const od = $('sOd').value, nove = {};
  for (const [id, co] of [['sKwh', 'kwh'], ['sHod', 'hodina'], ['sObch', 'obchod']]) { const x = $(id).value; if (x === '') continue; if (!(Number(x) >= 0)) { $('sE').textContent = 'Hodnoty nesmí být záporné.'; return; } if (!maSazbu(stav, co) || Number(x) !== sazba(stav, co, od || dnes())) nove[co] = Number(x); }
  if (!od) { $('sE').textContent = 'Vyber, od kdy to platí.'; return; }
  if (!Object.keys(nove).length) return $('dlgSaz').close();
  await ulozDialog('dlgSaz', 'sUloz', 'sE', (st) => ({ ...st, sazby: [...st.sazby.filter((z) => z.od !== od), { ...st.sazby.find((z) => z.od === od), od, ...nove }] }), 'Uloženo.');
}
let upravaP = null, prubDruh = 'elektrina';
function otevriPrubezne(id, druh) {
  const p = id ? stav.prubezne[id] : null; if (id && !p) return; upravaP = id || null; prubDruh = p?.druh || druh; const el = prubDruh === 'elektrina';
  $('dlgProT').textContent = el ? (p ? 'Upravit spotřebič' : 'Nový spotřebič') : p ? 'Upravit práci' : 'Nová práce'; $('vNaz').placeholder = el ? 'Třeba světlo v kurníku' : 'Třeba krmení a sběr'; $('vEl').hidden = !el; $('vPr').hidden = el;
  $('vNaz').value = p?.nazev || ''; $('vW').value = p?.w || ''; $('vH').value = p?.h || ''; $('vKwh').value = p?.kwh || ''; $('vMin').value = p?.minut || ''; $('vJak').value = p?.jak || 'd'; $('vMod').value = p?.mesOd || ''; $('vMdo').value = p?.mesDo || '';
  $('vOd').value = p?.od || stav.snaska.map((z) => z.od).sort()[0] || dnes(); $('vDo').value = p?.do || ''; $('vE').textContent = ''; $('vSmaz').hidden = !p; nahledPrubezne(); $('dlgPro').showModal(); if (!p) $('vNaz').focus();
}
const ctiPrubezne = () => { const n = (id) => Number($(id).value || 0), el = prubDruh === 'elektrina'; return { druh: prubDruh, nazev: $('vNaz').value.trim(), od: $('vOd').value, do: $('vDo').value, mesOd: n('vMod'), mesDo: n('vMdo'), ...(el ? { w: n('vW'), h: n('vH'), kwh: n('vKwh') } : { minut: n('vMin'), jak: $('vJak').value }), kdo: ja }; };
function nahledPrubezne() {
  const p = ctiPrubezne(), el = p.druh === 'elektrina', n = (el ? kwhDenne(p) : hodinDenne(p)) * 30.4375, c = sazba(stav, el ? 'kwh' : 'hodina', dnes());
  $('vT').textContent = n > 0 ? `Za měsíc ${el ? `${desetinne(Math.round(n * 10) / 10)} kWh` : hodinCislo(n)}${c ? `, to je ${koruny(n * c)}` : ''}.` : '';
}
async function ulozPrubezne(ev) {
  ev.preventDefault(); const p = ctiPrubezne(), el = p.druh === 'elektrina', id = upravaP, klic = id || crypto.randomUUID();
  const chyba = !p.nazev ? 'Napiš název.' : el && !(p.kwh > 0) && !(p.w > 0 && p.h > 0) ? 'Zadej příkon a hodiny denně, nebo spotřebu za měsíc.' : el && p.h > 24 ? 'Den má jen 24 hodin.' : !el && !(p.minut > 0) ? 'Zadej, kolik minut to zabere.' : !p.od ? 'Vyber, od kdy se to počítá.' : p.do && p.do < p.od ? 'Konec nemůže být dřív než začátek.' : !p.mesOd !== !p.mesDo ? 'Vyber oba měsíce, nebo nech celý rok.' : '';
  $('vE').textContent = chyba; if (chyba) return;
  await ulozDialog('dlgPro', 'vUloz', 'vE', (st) => ({ ...st, prubezne: { ...st.prubezne, [klic]: p } }), `${p.nazev}: uloženo.`);
}
const LETA = (m) => (m === 12 ? 'Rok' : `${m / 12} ${m < 60 ? 'roky' : 'let'}`);

/* ---------- QR platba ---------- */
let qrId = null;
function otevriQr(id) {
  const s = stav.sliby[id]; if (!s) return;
  if (!(+s.cena > 0)) { otevriSlib(id); $('slibE').textContent = 'Pro QR platbu doplň cenu.'; $('castka').focus(); return; }
  const drzet = $('dlgQ').open && qrId === id ? $('qrKdo').value : ''; // překreslení nesmí přepnout zvolený účet
  qrId = id;
  const maji = Object.keys(stav.ucty);
  $('qrNe').hidden = !!maji.length; $('qrAno').hidden = !maji.length;
  if (maji.length) {
    $('qrKdo').innerHTML = maji.map((j) => `<option>${e(j)}</option>`).join('');
    $('qrKdo').value = [drzet, s.kdo, ja, maji[0]].find((j) => maji.includes(j));
    kresliQr();
  }
  if (!$('dlgQ').open) $('dlgQ').showModal();
}
function kresliQr() {
  const s = stav.sliby[qrId], ucet = stav.ucty[$('qrKdo').value];
  if (!s || !ucet) return $('dlgQ').close();
  nakresli($('qrK'), textPlatby(naIban(ucet), s));
  $('qrC').textContent = kc(s.cena); $('qrP').textContent = `${s.jmeno}, ${cislo(s.kusu)} ks`;
  $('qrU').textContent = `Účet ${ucet}, variabilní symbol ${symbol(s)}`;
}
const soubor = () => new Promise((ok) => $('qrK').toBlob((b) => ok(new File([b], 'qr-platba-vajicka.png', { type: 'image/png' })), 'image/png'));

const volbyLidi = (v) => `<option value="">Vyber jméno</option>` + [...new Set([...stav.lide, ...(v ? [v] : [])])].map((l) => `<option ${l === v ? 'selected' : ''}>${e(l)}</option>`).join('');

/* ---------- formulář slibu ---------- */
function kresliNabidku() {
  const t = $('jmeno').value, presne = najdiZakaznika(stav, t);
  const v = presne ? [] : nabidni(stav, t, Infinity), dalsi = v.length - 5;
  $('nabidka').innerHTML = v.slice(0, 5).map(([id, z]) => `<button type="button" data-vyber="${e(id)}">${e(z.jmeno)}</button>`).join('') + (dalsi > 0 ? `<p class="mut" style="width:100%;font-size:14px;margin:4px 0 0">${t.trim() ? `Další shody: ${cislo(dalsi)}. Piš dál a nabídka se zúží.` : `Další zákazníky (${cislo(dalsi)}) najdeš, když začneš psát jméno.`}</p>` : '');
}
function vyberZakaznika(id) {
  const z = stav.zakaznici[id]; if (!z) return;
  skryjAdresy(); $('jmeno').value = z.jmeno; $('telefon').value = z.telefon || ''; $('adresa').value = z.adresa || ''; if (!uprava) dovoz = !!z.dovoz; telefonZ = id; kresliPredani(); $('nabidka').innerHTML = '';
}
let telefonZ = null; // čí telefon je právě předvyplněný
function pisuJmeno() {
  const id = najdiZakaznika(stav, $('jmeno').value);
  if (id && id !== telefonZ) return vyberZakaznika(id);
  if (!id && telefonZ) { telefonZ = null; $('telefon').value = $('adresa').value = ''; kresliPredani(); } // jiný člověk, cizí číslo pryč
  kresliNabidku();
}

function kresliPredani() {
  $('vyzvedne').setAttribute('aria-pressed', !dovoz); $('dovezt').setAttribute('aria-pressed', dovoz); $('adrBox').hidden = !dovoz;
  napovedaAdresy($('adresa').value, 'adrT', stav.zakaznici[telefonZ]);
  kresliCestu();
}
// Už při slibování ukáže, jestli se dovoz vyplatí.
function kresliCestu() {
  const box = $('cestaT'), adresa = $('adresa').value.trim(), s = uprava && stav.sliby[uprava], k = cele($('kusu').value), d = dnes();
  box.hidden = true; box.className = '';
  if (!dovoz || !adresa || s?.predano || !(stav.spotreba > 0 || stav.hodina > 0)) return;
  if (!poloha(stav.start)) { box.hidden = false; box.textContent = 'Zadej v Nastavení, odkud vyjíždíte, a spočítám, jestli se cesta vyplatí.'; return; }
  const zak = stav.zakaznici[telefonZ], p = poloha({ adresa, poloha: vybranaPoloha(adresa) || zak?.poloha }, poloha(stav.start).bod); if (!p) return;
  const den = !azBudou ? $('den').value : k > 0 && stav.zasoba ? posud(stav, d, { kusu: k, naDen: d, bezSlibu: uprava }).nejblizsi : '';
  const c = cestaNavic(stav, d, { id: uprava, zid: telefonZ, den: den && den < d ? d : den, bod: p.bod }, cenaNafty()); if (!c) return;
  const cesta = Math.round(c.celkem), cena = Number($('castka').value || 0), zbude = Math.round(cena - cesta), odKusu = k > 0 && cena > 0 ? Math.ceil(cesta / (cena / k)) : 0;
  const verdiktCesty = !(cena > 0) ? `Cesta přijde na ${koruny(cesta)}.` : zbude > 0 ? `Cesta se vyplatí, zbude po ní ${koruny(zbude)}.` : `Cesta se nevyplatí. Stojí ${koruny(cesta)}, vejce ${koruny(cena)}.`;
  const jak = c.uzTam ? 'K tomuhle zákazníkovi se ten den už jede, cesta nic nepřidá.'
    : `${c.jinych ? 'Ten den se už jede jinam, tahle zastávka přidá' : 'Cesta tam i zpět:'} ${kmT(c.km)}, ${koruny(cesta)} (nafta ${koruny(c.nafta)}, řidič ${koruny(c.ridic)}).`;
  box.hidden = false; box.className = cena > 0 && zbude <= 0 ? 'ne' : '';
  box.innerHTML = `<b>${e(verdiktCesty)}</b><p>${e(jak)}${cena > 0 && zbude <= 0 ? ` Vyplatilo by se od ${cislo(Math.max(odKusu, k + 1))} ks.` : ''}</p>`;
}
function otevriSlib(id, naDen, zak) {
  const s = id ? stav.sliby[id] : null;
  if (id && !s) return;
  skryjAdresy(); uprava = id || null; azBudou = !!s?.azBudou; odpo = !!s?.odpo; castkaRucne = false;
  $('dlgT').textContent = s ? 'Upravit slib' : 'Slíbit vajíčka';
  $('kdo').innerHTML = volbyLidi(s ? s.kdo : ja);
  $('kdoBox').hidden = !stav.lide.length;
  $('jmeno').value = s?.jmeno || ''; $('kusu').value = s?.kusu || '';
  $('den').value = s?.den || naDen || dnes(); $('den').min = s && s.den < dnes() ? s.den : dnes(); $('den').max = plusDny(dnes(), 365);
  $('castka').value = s ? (s.cena || '') : ''; $('pozn').value = s?.poznamka || '';
  $('opak').value = '0';
  telefonZ = null; $('telefon').value = $('adresa').value = ''; dovoz = !!s?.dovoz; kresliPredani();
  const z = zak || (s && zakaznikSlibu(stav, s)); if (z) vyberZakaznika(z); else kresliNabidku();
  $('smazat').hidden = !s; $('slibE').textContent = ''; $('ulozit').textContent = s ? 'Uložit změny' : 'Slíbit';
  hlidejDoplatek(); verdikt(); $('dlg').showModal();
  if (!s) $(z ? 'kusu' : 'jmeno').focus();
}

// Cena celkem podle počtu. Upravovaný slib si drží svou cenu za kus.
function dopocti() {
  const k = cele($('kusu').value), s = uprava && stav.sliby[uprava];
  const zaKus = s?.cena && s.kusu ? s.cena / s.kusu : stav.cena;
  if (!castkaRucne) $('castka').value = k > 0 && zaKus ? cenaZa(k, zaKus) : '';
  hlidejDoplatek();
}
function hlidejDoplatek() {
  const s = uprava && stav.sliby[uprava], rozdil = s?.zaplaceno ? Math.round((Number($('castka').value || 0) - (+s.cena || 0)) * 100) / 100 : 0;
  $('doplatek').textContent = rozdil ? `Slib už je zaplacený: ${rozdil > 0 ? 'chybí doplatek' : 'máte vrátit'} ${kc(Math.abs(rozdil))}.` : '';
  kresliCestu();
}

let odpo = false; // slib až na odpoledne, smí počítat i s vejci, která slepice ten den teprve snesou
const opakuje = () => (azBudou || uprava ? 0 : +$('opak').value);
function verdikt() { posudSlib(); kresliCestu(); }
function posudSlib() {
  const k = cele($('kusu').value), d = dnes(), box = $('verdikt'), hotovy = uprava && stav.sliby[uprava]?.predano;
  $('naDen').setAttribute('aria-pressed', !azBudou); $('azBudou').setAttribute('aria-pressed', azBudou);
  $('den').hidden = $('castBox').hidden = azBudou;
  $('kdykoli').setAttribute('aria-pressed', !odpo); $('odpoledne').setAttribute('aria-pressed', odpo);
  $('castT').textContent = odpo ? 'Počítají se i vejce, která slepice ten den teprve snesou.' : 'Počítají se jen vejce, která už budou doma.';
  $('opakBox').hidden = azBudou || !!uprava;
  box.className = ''; $('ulozit').disabled = false;
  if (hotovy) { box.textContent = 'Vejce už jsou předaná.'; return; }
  if (!stav.zasoba) { box.className = 'ne'; box.textContent = 'Nejdřív v Přehledu zadej, kolik vajec je doma.'; $('ulozit').disabled = true; return; }
  if (azBudou) {
    if (!(k > 0)) { box.textContent = 'Zadej počet a najdu nejbližší termín.'; return; }
    const p = posud(stav, d, { kusu: k, naDen: d, bezSlibu: uprava });
    if (p.nejblizsi) box.textContent = `Budou ${denText(p.nejblizsi)} – rovnou je zarezervuju.`;
    else { box.className = 'ne'; box.textContent = 'Tolik vajec nebude ani za rok.'; $('ulozit').disabled = true; }
    return;
  }
  const nd = $('den').value;
  if (!nd) { box.textContent = 'Vyber den.'; return; }
  const nabidniDen = (x, naOdpo = odpo, text = `Dát termín ${denText(x)}${naOdpo ? ' odpoledne' : ''}`) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'hl', textContent: text });
    b.onclick = () => { $('den').value = x; odpo = naOdpo; verdikt(); }; box.append(b);
  };
  if (opakuje() && k > 0) {
    const o = posudOpak(stav, d, { kusu: k, dnu: opakuje(), dalsi: nd, odpo });
    if (o.vyjde) { box.textContent = 'Vyjde to na celý rok dopředu.' + (odpo ? ' Pokaždé ale záleží na tom, co slepice ten den snesou.' : ''); return; }
    box.className = 'ne'; $('ulozit').disabled = true;
    if (!o.chyba) { box.textContent = `Tolik slepice pravidelně nesnesou. Na opakované sliby zbývá průměrně ${cislo(o.volno)} ks týdně.`; return; }
    box.textContent = `Nevyjde to pravidelně: ${denText(o.chyba.den)} by chybělo ${cislo(o.chyba.chybi)} ks. ` + (o.nejblizsi ? 'Pomůže začít později.' : 'Zkus menší počet nebo delší rozestup.');
    if (o.nejblizsi) nabidniDen(o.nejblizsi);
    return;
  }
  const p = posud(stav, d, { kusu: k > 0 ? k : 1, naDen: nd, odpo, bezSlibu: uprava }), cast = odpo ? ' odpoledne' : '';
  if (!(k > 0)) { box.textContent = `Na ${kdy(nd)}${cast} je volných ${cislo(p.volnych)} ks.${!odpo && p.volnychOdpo > p.volnych ? ` Až na odpoledne ${cislo(p.volnychOdpo)} ks, s rizikem.` : ''}`; return; }
  if (p.vyjde && !odpo && p.riziko > p.rizikoPred) {
    box.className = 'riz'; box.textContent = `Vyjde to, zbude ještě ${cislo(p.volnych - k)} ks.`;
    box.append(Object.assign(document.createElement('p'), { textContent: `Na odpolední sliby ten den pak ale musí slepice snést ${cislo(p.riziko)} ks místo ${cislo(p.rizikoPred)}.` }));
    return;
  }
  if (p.vyjde && odpo && p.riziko) {
    const slaby = nejslabsiSber(stav, d);
    box.className = 'riz'; box.textContent = `Jde to, ale s rizikem: ${cislo(p.riziko)} ks musí slepice ten den ještě snést.`;
    box.append(Object.assign(document.createElement('p'), { textContent: `Počítám s ${cislo(snaskaDne(stav, nd))} ks za den. ${slaby !== null && slaby < p.riziko ? `Nejslabší sběr za poslední 2 týdny byl ale ${cislo(slaby)} ks, takže to nemusí vyjít.` : `Zbude ještě ${cislo(p.volnych - k)} ks.`}` }));
    return;
  }
  if (p.vyjde) { box.textContent = `Vyjde to. Zbude ještě ${cislo(p.volnych - k)} ks.`; return; }
  box.className = 'ne'; $('ulozit').disabled = true;
  box.textContent = `Na ${kdy(nd)}${cast} jde slíbit jen ${cislo(p.volnych)} ks. ` + (p.nejblizsi || p.nejblizsiOdpo ? '' : 'Tolik vajec nebude ani za rok.');
  // Napřed dřívější termín s rizikem, pak první jistý.
  if (p.nejblizsiOdpo && (!p.nejblizsi || p.nejblizsiOdpo < p.nejblizsi)) nabidniDen(p.nejblizsiOdpo, true, `Risknout ${denText(p.nejblizsiOdpo)} odpoledne`);
  if (p.nejblizsi) nabidniDen(p.nejblizsi, false, `Jistý termín ${denText(p.nejblizsi)}`);
}
const kdy = (d) => ({ dnes: 'dnešek', zítra: 'zítřek' }[denText(d)] || denText(d));

async function ulozSlib(ev) {
  ev.preventDefault();
  const jmeno = $('jmeno').value.trim(), kusu = cele($('kusu').value), naDen = $('den').value, d = dnes(), id = uprava;
  const cena = Number($('castka').value || 0), kdo = $('kdo').value, telefon = $('telefon').value.trim(), adresa = dovoz ? $('adresa').value.trim() : '', veze = dovoz, naOdpo = !azBudou && odpo, novyZ = crypto.randomUUID();
  const chyba = !jmeno ? 'Napiš, komu vajíčka slibuješ.' : !(kusu > 0) ? 'Zadej počet jako celé číslo.' : !azBudou && !naDen ? 'Vyber den.'
    : stav.lide.length && !kdo ? 'Vyber, kdo slibuje.' : !(cena >= 0) ? 'Cena nesmí být záporná.' : telefon && !telefonCislo(telefon) ? 'Telefon nesedí, zkontroluj číslo.' : '';
  if (!chyba && veze && !adresa) { $('slibE').textContent = 'Napiš, kam vejce dovézt.'; return; }
  $('slibE').textContent = chyba; if (chyba) return;
  const az = azBudou, dnu = opakuje(), poznamka = $('pozn').value.trim(), klic = id || crypto.randomUUID();
  let vysledek = naDen;
  $('ulozit').disabled = true;
  try {
    await sklad.zmen((st) => {
      const puvodni = id ? st.sliby[id] : null;
      if (id && !puvodni) throw stop('Tenhle slib mezitím někdo zrušil.');
      if (dnu) {
        const u = ulozZakaznika(st, { jmeno, telefon, kdo, adresa, poloha: vybranaPoloha(adresa), dovoz: veze }, novyZ), r = { dovoz: veze, odpo: naOdpo, zakaznik: u.id, jmeno: u.jmeno, kusu, dnu, dalsi: naDen, cena, poznamka, kdo };
        const o = posudOpak(st, d, r);
        if (!o.vyjde) throw stop('Vejce už nejsou volná na všechny termíny. Zkus jiný začátek nebo menší počet.');
        return { ...u.stav, opakovani: { ...u.stav.opakovani, [klic]: r } };
      }
      if (!puvodni?.predano) {
        const p = posud(st, d, { kusu, naDen: az ? d : naDen, odpo: naOdpo, bezSlibu: id });
        if (az && !p.nejblizsi) throw stop('Tolik vajec nebude ani za rok.');
        if (!az && !p.vyjde) throw stop('Někdo tě předběhl a vejce už nejsou volná. Vyber jiný termín.');
        if (az) vysledek = p.nejblizsi;
      } else vysledek = puvodni.den;
      const u = ulozZakaznika(st, { jmeno, telefon, kdo, adresa, poloha: vybranaPoloha(adresa), dovoz: veze }, novyZ); st = u.stav;
      st.sliby = { ...st.sliby, [klic]: { zaplaceno: false, predano: 0, vytvoreno: Date.now(), tel: zarizeni, zapsal: ja || kdo, ...puvodni, dovoz: veze, odpo: naOdpo, puvodne: puvodni?.den === vysledek ? puvodni.puvodne || '' : '', jmeno: u.jmeno, zakaznik: u.id, kusu, den: vysledek, azBudou: az, cena, poznamka, kdo } };
      return st;
    });
    if (kdo && !ja) nastavJa(kdo);
    $('dlg').close(); toast(id ? 'Změny jsou uložené.' : `${jmeno}: ${cislo(kusu)} ks, ${denText(vysledek)}${naOdpo ? ' odpoledne' : ''}${dnu ? ' a dál pravidelně' : ''}`);
  } catch (x) { console.error(x); verdikt(); $('slibE').textContent = popisChyby(x); }
}

/* ---------- akce ---------- */
const nastavJa = (j) => { ja = j; pamet.set('ja', j); };
const prepni = (id, pole, na) => zmen((st) => {
  if (!st.sliby[id]) throw stop('Tenhle slib mezitím někdo zrušil.');
  st.sliby = { ...st.sliby, [id]: { ...st.sliby[id], [pole]: na, ...(pole === 'predano' && na ? { telV: zarizeni, vydal: ja } : {}) } }; return st;
}, ...(na ? [`${stav.sliby[id].jmeno}: ${pole === 'predano' ? 'předáno' : 'zaplaceno'}.`, () => prepni(id, pole, pole === 'predano' ? 0 : false)] : []));
let sber = ''; // odpověď na „Je v tom už dnešní sběr?“
const kresliSber = () => {
  document.querySelectorAll('.sberQ').forEach((x) => { x.hidden = !!stav && zapsano(stav, dnes()); }); // po zápisu sběru je odpověď jasná
  document.querySelectorAll('[data-sber]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sber === sber));
};
async function ulozZasobu(v) {
  const n = cele(v), uz = zapsano(stav, dnes()), bezSberu = !uz && sber === 'ne';
  if (!(n >= 0)) return toast('Zadej celé číslo.');
  if (!uz && !sber) return toast('Vyber, jestli je v tom už dnešní sběr.');
  const ok = await zmen((st) => ({ ...st, zasoba: { pocet: n, den: dnes(), cas: Date.now(), bezSberu } }), 'Zásoba je uložená.');
  if (ok) { sber = ''; kresliSber(); }
  return ok;
}

document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (!b || !stav) return;
  const D = b.dataset;
  if (D.v || D.jdi) { pohled = D.v || D.jdi; kresli(); scrollTo(0, 0); }
  else if (D.uprav) otevriSlib(D.uprav);
  else if (D.den) otevriSlib(null, D.den);
  else if (D.filtr) { filtr = D.filtr; kresli(); }
  else if (D.prep) { const s = stav.sliby[D.id]; if (s) prepni(D.id, D.prep, s[D.prep] ? (D.prep === 'predano' ? 0 : false) : (D.prep === 'predano' ? Date.now() : true)); }
  else if ('jdirozvoz' in D) { pohled = 'sliby'; filtr = 'rozvoz'; kresli(); scrollTo(0, 0); }
  else if ('nastroz' in D) { pohled = 'nastaveni'; kresli(); $('roAdr').scrollIntoView({ block: 'center' }); $('roAdr').focus({ preventScroll: true }); }
  else if ('spojit' in D) spoj();
  else if ('nespojit' in D) { const n = navrhSpojeni(stav, dnes(), odmitnute); if (n) odmitnute.add(n.klic); kresli(); }
  else if (D.seradit) zmenRozvoz(D.seradit, { poradi: null });
  else if (D.cesta) zapisCestu(D.cesta);
  else if (D.bezcesty) zmenRozvoz(D.bezcesty, { bezNakladu: true }, 'Cesta se nezapíše.');
  else if (D.gps) ulozPolohu(D.gps);
  else if (D.sber) { sber = D.sber; kresliSber(); }
  else if (D.vi) zmen((st) => (st.sliby[D.vi] ? { ...st, sliby: { ...st.sliby, [D.vi]: { ...st.sliby[D.vi], puvodne: '' } } } : st));
  else if (D.posunz) {
    const v = rozvozy(stav, dnes()).find((x) => x.den === D.denR)?.zastavky.map((x) => x.id) || [], i = v.indexOf(D.id), j = i + +D.posunz;
    if (i >= 0 && j >= 0 && j < v.length) { [v[i], v[j]] = [v[j], v[i]]; zmenRozvoz(D.denR, { poradi: v }); }
  }
  else if (D.opak) otevriOpak(D.opak);
  else if (D.sms) otevriSms(D.sms);
  else if (D.sablona) sablona(D.sablona);
  else if (D.prumer) { const od = plusDny(dnes(), 1), kusu = +D.prumer; zmen((st) => ({ ...st, snaska: [...st.snaska.filter((z) => z.od !== od), { od, kusu }] }), `Od zítřka se počítá ${cislo(kusu)} ks denně.`); }
  else if (D.zavri) $(D.zavri).close();
  else if (D.nakl) { nakl = D.nakl; pohled = 'naklady'; kresli(); scrollTo(0, 0); }
  else if (D.denne) otevriDen(D.denne);
  else if ('odepsat' in D) otevriOdpis();
  else if (D.duvod) { duvod = D.duvod; kresliOdpis(); }
  else if (D.odsmaz) smazZaznam('odpisy', D.odsmaz, 'Odpis je smazaný.').then(kresliOdpis);
  else if ('videno' in D) { pamet.set('videno', Date.now()); kresli(); }
  else if ('krmivo' in D) otevriKrmivo(D.krmivo);
  else if (D.nakup) otevriPohyb(D.nakup, 'nakup');
  else if (D.srovnat) otevriPohyb(D.srovnat, 'stav');
  else if (D.pohsmaz) smazZaznam('sklad', D.pohsmaz, 'Pohyb na skladu je smazaný.');
  else if ('skupina' in D) otevriSkupinu(D.skupina);
  else if ('sazby' in D) otevriSazby();
  else if ('majetek' in D) otevriNaklad(null, true);
  else if (D.prubezne) otevriPrubezne(D.prubezne);
  else if (D.novyprub) otevriPrubezne(null, D.novyprub);
  else if ('ubytek' in D) otevriUbytek(D.ubytek);
  else if (D.ubsmaz) smazZaznam('ubytky', D.ubsmaz, 'Úbytek je smazaný.');
  else if (D.krok) { const r = krmRadky[D.r]; r.davka = Math.max(0, Math.round(((+r.davka || 0) + +D.krok) * 100) / 100); kresliKrmeni(); }
  else if (D.bezkrm) { krmRadky.splice(+D.bezkrm, 1); kresliKrmeni(); }
  else if (D.upsmaz) zmen((st) => smazUpravu(st, D.upsmaz), 'Úprava je smazaná.');
  else if ('zak' in D) otevriZakaznika(D.zak);
  else if (D.vyber) { vyberZakaznika(D.vyber); $('kusu').focus(); }
  else if (D.nabidnout) otevriNabidku(D.nabidnout);
  else if (D.nenabizet) oznacNabidku(D.nenabizet, 'Znovu navrhnu nejdřív za týden.');
  else if ('nabvse' in D) { nabVse = !nabVse; kresli(); }
  else if ('dokup' in D) otevriDokup();
  else if (D.slibit) otevriSlib(null, null, D.slibit);
  else if (D.qr) otevriQr(D.qr);
  else if (D.ucsmaz) zmen((st) => { const { [D.ucsmaz]: _, ...zb } = st.ucty; return { ...st, ucty: zb }; }, `${D.ucsmaz}: účet je smazaný.`);
  else if (D.nak) otevriNaklad(D.nak);
  else if (D.obd) { obdobi = D.obd; if (mesic > dnes().slice(0, 7)) mesic = dnes().slice(0, 7); kresli(); }
  else if (D.posun) { const m = plusMesic(mesic, D.posun * (obdobi === 'rok' ? 12 : 1)), t = dnes().slice(0, 7); mesic = m > t ? t : m; kresli(); }
  else if (D.ks) { $('kusu').value = D.ks; dopocti(); verdikt(); }
  else if (D.snsmaz) zmen((st) => ({ ...st, snaska: st.snaska.filter((z) => z.od !== D.snsmaz) }), 'Změna snášky je smazaná.');
  else if (D.lsmaz) zmen((st) => ({ ...st, lide: st.lide.filter((l) => l !== D.lsmaz) }), `${D.lsmaz}: odebráno.`, () => zmen((st) => ({ ...st, lide: [...new Set([...st.lide, D.lsmaz])] })));
});
$('rychle').innerHTML = [10, 20, 30, 60].map((n) => `<button type="button" data-ks="${n}">${n}</button>`).join('');
$('plus').onclick = () => otevriSlib();
$('vyzvedne').onclick = () => { dovoz = false; kresliPredani(); };
$('dovezt').onclick = () => { dovoz = true; kresliPredani(); if (!$('adresa').value) $('adresa').focus(); };
$('adresa').oninput = kresliPredani;
$('zAdr').oninput = () => napovedaAdresy($('zAdr').value, 'zAdrT', stav.zakaznici[upravaZ]);
$('roAdr').oninput = () => napovedaAdresy($('roAdr').value, 'roT', stav.start);
$('seznam').addEventListener('change', (ev) => { if (ev.target.dataset.jede) zmenRozvoz(ev.target.dataset.jede, { kdo: ev.target.value }); });
$('fRo').onsubmit = (ev) => { ev.preventDefault(); const adresa = $('roAdr').value.trim(), cesta = nastaveniCesty(); if (Object.values(cesta).some((x) => x < 0)) return toast('Hodnoty nesmí být záporné.'); document.activeElement?.blur(); skryjAdresy(); zmen((st) => ({ ...st, start: adresa ? { ...st.start, adresa, ...(vybranaPoloha(adresa) ? { poloha: vybranaPoloha(adresa) } : {}) } : null, ...cesta }), 'Uloženo.'); };
for (const id of ['roSp', 'roHod', 'roNaf', 'roRy', 'roMin']) $(id).oninput = kresliCenuCesty;
$('opak').onchange = verdikt;
$('fOpak').onsubmit = ulozOpak; $('oKonec').onclick = ukonciOpak; $('zavritO').onclick = () => $('dlgO').close();
$('oKs').oninput = () => { const r = stav.opakovani[upravaO], k = cele($('oKs').value); if (r?.cena && k > 0) $('oCena').value = cenaZa(k, r.cena / r.kusu); };
$('sText').oninput = odkazSms; $('sPos').onclick = nabidkaOdeslana;
$('sKop').onclick = async () => { try { await navigator.clipboard.writeText($('sText').value); $('sKop').textContent = 'Zkopírováno'; nabidkaOdeslana(); } catch { $('sText').select(); $('sKop').textContent = 'Označeno, zkopíruj ručně'; } setTimeout(() => { $('sKop').textContent = 'Zkopírovat text'; }, 2500); };
$('zaloha').onclick = stahniZalohu; $('obnovit').onclick = () => $('zalF').click(); $('zalF').onchange = nactiZalohu;
$('znovu').hidden = !zkusebni; $('znovu').onclick = () => { if ($('znovu').dataset.jiste) return sklad.znovu(); $('znovu').dataset.jiste = 1; $('znovu').textContent = 'Opravdu vymazat všechno?'; setTimeout(() => { delete $('znovu').dataset.jiste; $('znovu').textContent = 'Vymazat ukázku a začít znovu'; }, 4000); };
$('fDen').onsubmit = ulozDen; $('dDen').onchange = () => { if ($('dDen').value) nactiDen($('dDen').value); }; $('dSmaz').onclick = smazDen;
$('dDalsi').onclick = () => { if (!zivaKrmiva().length) { $('dlgDen').close(); return otevriKrmivo(''); } const jine = zivaKrmiva().find(([id]) => !krmRadky.some((r) => r.id === id)); if (jine) { krmRadky.push({ id: jine[0], davka: '' }); kresliKrmeni(); } };
$('dKrm').addEventListener('input', (ev) => { const r = krmRadky[ev.target.dataset.r]; if (!r) return; if (ev.target.tagName === 'SELECT') { r.id = ev.target.value; kresliKrmeni(); } else { r.davka = ev.target.value; souhrnKrmeni(); } });
$('fOdp').onsubmit = ulozOdpis; $('odKs').oninput = () => { odpisJiste = false; kresliOdpis(); };
$('fKrm').onsubmit = ulozKrmivo; $('kKonec').onclick = ukonciKrmivo;
$('fPoh').onsubmit = ulozPohyb;
$('fSle').onsubmit = ulozSkupinu; $('gSmaz').onclick = smazSkupinu;
for (const id of ['gDen', 'gVek', 'gVekJ']) $(id).oninput = dopoctiNese;
$('gNese').oninput = () => { neseRucne = $('gNese').value !== ''; };
$('fUby').onsubmit = ulozUbytek; $('fKup').addEventListener('input', kresliDokup); $('fKup').onsubmit = (ev) => { ev.preventDefault(); document.activeElement?.blur(); };
$('fSaz').onsubmit = ulozSazby; $('fPro').onsubmit = ulozPrubezne; $('fPro').addEventListener('input', nahledPrubezne);
$('vSmaz').onclick = async () => { const id = upravaP, p = stav.prubezne[id]; if (p) { $('dlgPro').close(); await smazZaznam('prubezne', id, `${p.nazev}: smazáno.`); } };
$('nDruh').onchange = () => { if ($('nDruh').value === KURNIK && $('nMes').value === '1') { $('nMes').value = 120; rozpis(); } };
$('jmeno').oninput = pisuJmeno;
$('zavritZ').onclick = () => $('dlgZ').close();
$('fZak').onsubmit = ulozZak;
$('zSmaz').onclick = async () => {
  const id = upravaZ, z = stav.zakaznici[id]; if (!z) return;
  if (await zmen((st) => { const { [id]: _, ...zb } = st.zakaznici; return { ...st, zakaznici: zb }; }, `${z.jmeno}: zákazník je smazaný, sliby zůstaly.`,
    () => zmen((st) => ({ ...st, zakaznici: { ...st.zakaznici, [id]: z } })))) $('dlgZ').close();
};
$('qrKdo').onchange = kresliQr;
$('qrNast').onclick = () => { $('dlgQ').close(); pohled = 'nastaveni'; kresli(); $('ucCislo').scrollIntoView({ block: 'center' }); };
$('qrZap').onclick = async () => { const id = qrId; $('dlgQ').close(); await prepni(id, 'zaplaceno', true); };
try { $('qrPos').hidden = !navigator.canShare?.({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }); } catch { /* sdílení tu není */ }
$('qrPos').onclick = async () => {
  try { await navigator.share({ files: [await soubor()] }); }
  catch (x) { if (x.name !== 'AbortError') { $('qrPos').hidden = true; $('qrU').textContent = 'Odsud to poslat nejde. Ukaž kód na displeji nebo udělej snímek obrazovky.'; } }
};
$('fUc').onsubmit = async (ev) => {
  ev.preventDefault(); const j = $('ucKdo').value, u = $('ucCislo').value.trim();
  const chyba = !j ? 'Vyber, čí je to účet. Jména přidáš výš v části Rodina.' : !naIban(u) ? 'Číslo účtu nesedí. Zkontroluj ho i s kódem banky.' : '';
  $('ucE').textContent = chyba; if (chyba) return;
  if (await zmen((st) => ({ ...st, ucty: { ...st.ucty, [j]: u } }), `${j}: účet je uložený.`)) $('ucCislo').value = '';
};
$('plusN').onclick = () => otevriNaklad();
$('zavritN').onclick = () => $('dlgN').close();
$('fNak').onsubmit = ulozNaklad;
$('nCastka').oninput = $('nMes').onchange = rozpis;
$('nSmaz').onclick = async () => {
  const id = upravaN, n = stav.naklady[id]; if (!n) return;
  if (await zmen((st) => { const { [id]: _, ...zb } = st.naklady; return { ...st, naklady: zb }; }, 'Náklad je smazaný.',
    () => zmen((st) => ({ ...st, naklady: { ...st.naklady, [id]: n } })))) $('dlgN').close();
};
$('zavrit').onclick = () => $('dlg').close();
$('naDen').onclick = () => { azBudou = false; verdikt(); };
$('azBudou').onclick = () => { azBudou = true; verdikt(); };
$('kusu').oninput = () => { dopocti(); verdikt(); };
$('den').oninput = verdikt;
$('kdykoli').onclick = () => { odpo = false; verdikt(); };
$('odpoledne').onclick = () => { odpo = true; verdikt(); };
$('castka').oninput = () => { castkaRucne = $('castka').value !== ''; hlidejDoplatek(); };
$('fSlib').onsubmit = ulozSlib;
$('smazat').onclick = async () => {
  const id = uprava, s = stav.sliby[id]; if (!s) return;
  if (await zmen((st) => { const { [id]: _, ...zb } = st.sliby; return { ...st, sliby: zb }; }, `Slib pro ${s.jmeno} je zrušený.`,
    () => zmen((st) => {
      if (!s.predano && !posud(st, dnes(), { kusu: s.kusu, naDen: s.den, odpo: !!s.odpo }).vyjde) throw stop('Vejce už mezitím někdo slíbil.');
      return { ...st, sliby: { ...st.sliby, [id]: s } };
    }))) $('dlg').close();
};
$('hledat').oninput = kresliSliby;
$('fZas').onsubmit = async (ev) => { ev.preventDefault(); if (await ulozZasobu($('zas').value)) $('zas').value = ''; };
$('fSn').onsubmit = async (ev) => {
  ev.preventDefault(); const od = $('snOd').value, kusu = cele($('snK').value);
  if (!od || !(kusu >= 0)) return toast('Vyplň datum a celé číslo.');
  if (await zmen((st) => ({ ...st, snaska: [...st.snaska.filter((z) => z.od !== od), { od, kusu }] }), `Od ${datum(od)} se počítá ${kusu} ks denně.`)) $('fSn').reset();
};
$('fOb').onsubmit = (ev) => { ev.preventDefault(); const cena = Number($('cena').value || 0), domuTydne = Number($('domu').value || 0); document.activeElement?.blur(); ulozCenu(cena, domuTydne); };
async function ulozCenu(cena, domuTydne) {
  const stara = stav.cena; $('prep').hidden = true;
  if (!await zmen((st) => ({ ...st, cena, domuTydne }), 'Uloženo.') || !(cena > 0) || cena === stara) return;
  const n = kPrepoctu(stav, stara, cena).length; if (!n) return;
  $('prepT').textContent = `Přepočítat na ${kc(cena)} za kus i sliby, které ještě nejsou zaplacené? Počet: ${n}. Ručně domluvené ceny zůstanou.`;
  $('prepAno').onclick = async () => { if (await zmen((st) => prepocti(st, stara, cena), 'Nezaplacené sliby mají novou cenu.')) $('prep').hidden = true; };
  $('prepNe').onclick = () => { $('prep').hidden = true; };
  $('prep').hidden = false; $('prep').scrollIntoView({ block: 'center' });
}
$('fLi').onsubmit = async (ev) => { ev.preventDefault(); const j = $('novy').value.trim(); if (j && await zmen((st) => ({ ...st, lide: [...new Set([...st.lide, j])] }))) $('novy').value = ''; };
$('ja').onchange = () => { nastavJa($('ja').value); toast('Uloženo pro tenhle telefon.'); };
$('odhlasit').hidden = zkusebni; $('odhlasit').onclick = () => sklad.odhlas();
$('fLogin').onsubmit = async (ev) => {
  ev.preventDefault(); $('loginE').textContent = '';
  try { const email = $('email').value.trim(); await sklad.prihlas(email, $('heslo').value); $('heslo').value = ''; pamet.set('email', email); } catch (x) { $('loginE').textContent = popisChyby(x).replace(', nic se neuložilo', ''); }
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) { kresli(); dopisOpakovane(); } });
setInterval(() => { if (!document.activeElement?.matches('input,select')) kresli(); }, 6e5);

// Opakované sliby, kterým se blíží termín, zapíše první otevřený telefon.
let dopisuje = false;
async function dopisOpakovane() {
  if (dopisuje || !sklad || !stav || !jeCoZapsat(stav, dnes())) return;
  dopisuje = true;
  try { await sklad.zmen((st) => st); } catch (x) { console.error(x); } finally { dopisuje = false; }
}
$('zk').hidden = !zkusebni;
$('email').value = pamet.get('email') || '';
nactiNaftu().then((n) => { if (!n || (naftaAuto && n.den < naftaAuto.den)) return; naftaAuto = n; pamet.set('nafta', JSON.stringify(n)); if (stav && !document.activeElement?.matches('input,select,textarea')) kresli(); });
try {
  sklad = await otevri({
    data: (s) => { const prvni = !stav; stav = s; ukaz('app'); kresli(); dopisOpakovane(); ohlasNove(prvni); },
    prihlaseni: (ano) => { stav = null; for (const d of ['dlg', 'dlgN', 'dlgQ', 'dlgZ', 'dlgO', 'dlgS', 'dlgDen', 'dlgOdp', 'dlgKrm', 'dlgPoh', 'dlgSle', 'dlgUby', 'dlgSaz', 'dlgPro', 'dlgKup']) if ($(d).open) $(d).close(); ukaz(ano ? 'cekani' : 'login'); },
    chyba: (x) => { stav = null; ukaz('cekani'); $('cekT').textContent = popisChyby(x).replace(', nic se neuložilo', ''); },
  });
} catch (x) { console.error(x); $('cekT').textContent = 'Appku se nepodařilo spustit. Zkontroluj údaje v config.js.'; }
