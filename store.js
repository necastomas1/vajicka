// Ukládání dat: sdílená databáze Firebase, nebo zkušební režim v prohlížeči.
import { firebaseConfig } from './config.js';
import { dnes, vychoziStav, uklid } from './logic.js';

export const zkusebni = !firebaseConfig;
const spoj = (d) => ({ ...vychoziStav(dnes()), ...(d || {}) });

export async function otevri({ data, prihlaseni, chyba }) {
  return zkusebni ? otevriZkusebni(data, prihlaseni) : otevriFirebase(data, prihlaseni, chyba);
}

async function otevriFirebase(data, prihlaseni, chyba) {
  const f = await import('./vendor/firebase.js');
  const app = f.initializeApp(firebaseConfig);
  const auth = f.getAuth(app), db = f.getFirestore(app);
  if (firebaseConfig.emulator) {
    f.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    f.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  const ref = f.doc(db, 'rodina', 'vajicka');
  let konec = null, stara = null; // stara = data z verze 1, před prvním zápisem se odloží do zálohy
  async function odlozStara() {
    const z = stara; stara = null; if (!z) return;
    const kam = f.doc(db, 'zalohy', 'pred-verzi-2');
    try { await f.runTransaction(db, async (t) => { if (!(await t.get(kam)).exists()) t.set(kam, { vytvoreno: new Date().toISOString(), stav: z }); }); }
    catch (x) { console.warn('Stará data se nepodařilo odložit', x); } // nová verze starý obsah nemaže, zápis může pokračovat
  }
  f.onAuthStateChanged(auth, (u) => {
    if (konec) { konec(); konec = null; }
    prihlaseni(!!u);
    if (u) konec = f.onSnapshot(ref, (s) => {
      if (!s.exists() && s.metadata.fromCache) return; // ještě nevíme, jestli je databáze prázdná
      stara = s.exists() && !s.data().verze ? s.data() : null;
      data(spoj(s.data()));
    }, chyba);
  });
  return {
    prihlas: (email, heslo) => f.signInWithEmailAndPassword(auth, email, heslo),
    odhlas: () => f.signOut(auth),
    // Transakce: když dva slibují naráz, druhý se spočítá znovu z čerstvých dat.
    archiv: async () => Object.fromEntries((await f.getDocs(f.collection(db, 'archiv'))).docs.map((x) => [x.id, x.data()])),
    zmen: (uprav) => odlozStara().then(() => f.runTransaction(db, async (t) => {
      const s = await t.get(ref);
      const v = uklid(uprav(spoj(s.data())), Date.now());
      t.set(ref, v.stav);
      for (const [id, o] of Object.entries(v.archiv)) t.set(f.doc(db, 'archiv', id), o);
    })),
  };
}

// Ukázka bez databáze: začíná prázdná a ukládá jen do tohoto telefonu.
const KLIC = 'vajicka-ukazka', ZBYTKY = ['vajicka-zkouska', 'vajicka-ja', 'vajicka-zaloha', 'vajicka-nafta'];
const smaz = (klice) => { try { klice.forEach((k) => localStorage.removeItem(k)); } catch { /* bez úložiště */ } };
if (zkusebni) { try { if (!localStorage.getItem(KLIC)) smaz(ZBYTKY); } catch { /* bez úložiště */ } }

function otevriZkusebni(data, prihlaseni) {
  let stav = vychoziStav(dnes());
  try { stav = spoj(JSON.parse(localStorage.getItem(KLIC))); } catch { /* bez úložiště */ }
  setTimeout(() => { prihlaseni(true); data(stav); });
  return {
    prihlas: async () => {}, odhlas: async () => {}, archiv: async () => ({}),
    znovu: () => { smaz([KLIC, ...ZBYTKY]); location.reload(); },
    zmen: async (uprav) => {
      stav = uklid(uprav(structuredClone(stav)), Date.now()).stav;
      try { localStorage.setItem(KLIC, JSON.stringify(stav)); } catch { /* bez úložiště */ }
      data(stav);
    },
  };
}
