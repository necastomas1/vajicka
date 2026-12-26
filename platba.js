// QR Platba (formát SPAYD), kterou načtou české bankovní aplikace.
import qrcode from './vendor/qr.js';

const mod97 = (t) => { let z = 0; for (const c of t) z = (z * 10 + +c) % 97; return z; };
const vahy = [6, 3, 7, 9, 10, 5, 8, 4, 2, 1];
const mod11 = (c) => [...c.padStart(10, '0')].reduce((n, x, i) => n + x * vahy[i], 0) % 11 === 0;

// Vrátí IBAN z čísla účtu (19-123/0800) nebo z českého IBANu. Při překlepu null.
export function naIban(vstup) {
  const t = String(vstup).replace(/\s/g, '').toUpperCase();
  if (/^CZ\d{22}$/.test(t)) return mod97(t.slice(4) + '1235' + t.slice(2, 4)) === 1 ? t : null;
  const m = t.match(/^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/);
  if (!m || !+m[2] || !mod11(m[1] || '0') || !mod11(m[2])) return null;
  const b = m[3] + (m[1] || '').padStart(6, '0') + m[2].padStart(10, '0');
  return 'CZ' + String(98 - mod97(b + '123500')).padStart(2, '0') + b;
}

// Variabilní symbol slibu, aby šla platba poznat ve výpisu.
export const symbol = (s) => String(Math.floor(s.vytvoreno / 1000) % 1e9);

export function textPlatby(iban, s) {
  const zprava = `VAJICKA ${s.kusu} KS ${s.jmeno}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 .-]/g, ' ').replace(/ +/g, ' ').trim().slice(0, 60).trim();
  return `SPD*1.0*ACC:${iban}*AM:${(+s.cena).toFixed(2)}*CC:CZK*MSG:${zprava}*X-VS:${symbol(s)}`;
}

// Nakreslí kód do canvasu, vždy černě na bílé s okrajem.
export function nakresli(platno, text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), k = Math.floor(720 / (n + 8)), g = platno.getContext('2d');
  platno.width = platno.height = (n + 8) * k;
  g.fillStyle = '#fff'; g.fillRect(0, 0, platno.width, platno.height); g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * k, (y + 4) * k, k, k);
}
