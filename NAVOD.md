# Vajíčka – zprovoznění

Názvy tlačítek ve Firebase a na GitHubu se můžou časem mírně lišit.

## 1. Firebase (sdílená data)

1. Otevři https://console.firebase.google.com, přihlas se Google účtem a založ projekt, třeba `vajicka`. Google Analytics nepotřebuješ. Zůstaň na bezplatném tarifu Spark.
2. **Authentication** → Get started → zapni **Email/Password**.
3. V záložce **Users** přidej společný rodinný účet: e-mail a dlouhé heslo. Ani jedno nepiš do souborů. V **Settings → User actions** vypni zakládání a mazání účtů.
4. U uživatele zkopíruj **User UID**.
5. **Firestore Database** → Create database → umístění v Evropě → **production mode**.
6. Záložka **Rules**: vlož celý obsah souboru `firestore.rules`, místo `SEM_VLOZ_UID` dej zkopírované UID a klepni na Publish.
7. **Project settings** → Your apps → webová appka (`</>`) → zaregistruj ji bez Hostingu. Zobrazí se `firebaseConfig`.
8. V souboru `config.js` nahraď `null` těmito údaji:

```js
export const firebaseConfig = {
  apiKey: "...",
  authDomain: "...",
  projectId: "...",
  appId: "...",
};
```

Tyhle údaje nejsou tajné, smí být ve veřejném repozitáři. Data chrání heslo a pravidla z kroku 6.

## 2. GitHub Pages (stránka)

1. Založ veřejný repozitář, třeba `vajicka`, a nahraj do něj celý obsah této složky včetně podsložky `vendor`.
2. **Settings → Pages** → Deploy from a branch → `main`, složka `/ (root)` → Save.
3. Za pár minut poběží na `https://TVOJE-JMENO.github.io/vajicka/`.

## 3. Telefony

1. Otevři odkaz. iPhone: Safari → Sdílet → **Přidat na plochu**. Android: Chrome → nabídka → **Přidat na plochu**.
2. Spusť appku z plochy a přihlas se rodinným e-mailem a heslem.
3. První z vás zadá, kolik je doma vajec. V Nastavení pak doplňte jména, cenu a letní snášku.

## Jak to počítá

- Volná vejce = vejce doma + očekávaná snáška − všechny sliby. Odepsaná vejce (doma, rozdáno, rozbité) se odečtou hned.
- Zapsaný sběr nahradí pro ten den průměr. Dny bez zápisu se počítají průměrem.
- Na den předání se počítají jen vejce sebraná nejpozději den předem. Co slepice snesou dnes, jde slíbit až na zítra.
- Jakmile zapíšeš dnešní sběr, jdou dnešní vejce slíbit hned.
- **Až odpoledne:** u slibu na konkrétní den jde zvolit, že si zákazník přijde až odpoledne. Pak se počítá i s tím, co slepice ten den teprve snesou (podle průměru). Appka ukáže, kolik vajec riskuješ, a porovná to s nejslabším sběrem za poslední 2 týdny.
- V den předání Přehled připomene, kolik vajec musí slepice ještě snést. Po zápisu sběru hned uvidíš, jestli to vyšlo, případně komu dát vědět.
- Vejce slíbená na později nejdou slíbit na dřív, pokud by pak chyběla.
- Nevyzvednutý slib dál drží vejce, dokud ho neodškrtneš nebo nezrušíš.
- Výhled je odhad z průměru. Jednou týdně zadej skutečný počet, appka to po 7 dnech připomene.
- Vyřízené a zaplacené sliby se po 30 dnech přesunou do archivu v databázi.
- Bez internetu nejde slib uložit. Je to schválně, jinak by se zase slibovalo dvakrát.

## Denní zápis, krmivo a slepice

- **Přehled → Zapsat dnešní sběr a krmení.** Jednou denně posbíraná vejce a počet odměrek. Včerejší krmení je předvyplněné. Vynechaný den jde doplnit zpětně.
- **Náklady → Krmivo.** Každé krmivo má vlastní zásobu a váhu odměrky. Nákup zapiš přes **Naskladnit**, skutečný zbytek občas přes **Srovnat sklad**.
- Krmivo jde do nákladů podle toho, co se zkrmilo, v průměrné ceně z nákupů. Stejný nákup už nezapisuj mezi náklady, počítal by se dvakrát.
- Zapomenuté krmení se odhadne z posledních zápisů, nejdéle na 14 dní.
- Porovnání krmiv potřebuje aspoň 14 zapsaných dní. První týden po změně se do snášky nebere, krmivo se projeví se zpožděním.
- U porovnání je i průměrná délka dne (od východu do západu slunce v okolí Brna). Když se proti předchozímu krmivu liší aspoň o hodinu, appka upozorní, že snášku mohlo změnit světlo.
- **Náklady → Slepice → Vyplatí se dokoupit slepice?** Výpočet nanečisto. Snášku, krmivo a cenu vejce předvyplní z vašich zápisů, všechno jde přepsat.
- **Náklady → Slepice.** Každý nákup je vlastní skupina, stáří se počítá samo. Úbytek se odečte ze zvolené skupiny.
- **Odepsat vejce** na Přehledu eviduje, kolik jste snědli, rozdali nebo rozbili. Do zisku se to nepočítá.
- **Co je nového** na Přehledu ukazuje sliby a vydaná vejce zapsané na jiném telefonu. Zprávy na zamčený telefon zatím nechodí.

## Náklady a vyhodnocení

- Zisk z prodeje = tržby − náklady na prodaná vejce. Tržba se počítá v měsíci, kdy vejce předáte, i když ještě nejsou zaplacená.
- Nákup, který vystačí déle, rozložte na víc měsíců. Každý měsíc pak nese stejný díl.
- Náklad na vejce = náklady ÷ snesená vejce bez rozbitých. Rozvoz a obaly nesou jen prodaná vejce.
- Vejce snědená doma a rozdaná se z nákladů na prodej odečtou za to, kolik vás stála. Na prodeji tak nevydělají ani neprodělají.
- Úspora doma = kolik by stejná vejce stála v obchodě − kolik stála vás.
- Vaše práce (péče i řízení) není výdaj, ukazuje se zvlášť pod ziskem.
- **Náklady → Provoz:** cena elektřiny, hodiny práce a vejce v obchodě, spotřebiče, pravidelná práce a kurník. Velký nákup se rozloží na roky, po které bude sloužit.
- V běžícím měsíci přibývají rozložené náklady po dnech, jednorázové se počítají celé hned.

## Opakované sliby, zprávy a záloha

- U nového slibu zvol **Opakovat**. Termíny na 14 dní dopředu se zapisují jako běžné sliby, vzdálenější jen rezervují vejce.
- Vynechat jeden termín: otevři ho v seznamu a zruš. Ukončit celé opakování: **Sliby → Opakované sliby**.
- **Napsat zprávu** připraví text SMS. Odešleš ji sám ze svého telefonu.
- **Nastavení → Stáhnout zálohu** uloží všechna data do souboru. Obsahuje kontakty a účty, nedávej ho na GitHub.
- Obnova ze zálohy nahradí současná data u celé rodiny.

## Rozvoz

- U slibu zvol **Dovézt** a zadej adresu. V Nastavení vyplň, odkud vyjíždíte, spotřebu a kolik stojí hodina řidiče.
- Při psaní adresy se nabízejí skutečné adresy do 50 km od Stanoviště včetně Brna. Vyber ulici, dopiš číslo a ťukni na dům, appka si uloží jeho přesnou polohu. Adresu, která v nabídce není, napiš ručně.
- Hledá se přímo v telefonu, psaná adresa se nikam neposílá. Seznam je ze státního registru RÚIAN (ČÚZK, licence CC BY 4.0) a GitHub ho obnovuje čtvrtletně. Ručně: repozitář → **Actions → Adresy → Run workflow**.
- Hned při slibování uvidíš, kolik cesta stojí a jestli se vyplatí. Když se ten den už někam jede, počítá se jen to, co nová zastávka přidá. Náklady na slepice v tom nejsou.
- Cenu nafty jednou týdně doplní GitHub z otevřených dat Českého statistického úřadu (licence CC BY 4.0, průměr za celou ČR). Vlastní cenu zadáš v **Upřesnit výpočet**. Obnovu spustíš i ručně: repozitář → **Actions → Cena nafty → Run workflow**.
- Kilometry i čas se počítají tam i zpět. Do nákladů se zapíše nafta a řidič zvlášť.
- **Sliby → Rozvoz** seřadí zastávky, odhadne kilometry a otevře trasu v Google Maps (potřebuje nainstalovanou aplikaci, v prohlížeči zvládne jen tři zastávky).
- Když jde ušetřit spojením dvou dnů a vejce na to budou, appka to navrhne. Zákazníkovi dej vědět o změně.
- Trasa se počítá přímo v telefonu podle obcí a částí Brna (data GeoNames, licence CC BY 4.0). Adresy se nikam neposílají, dokud neotevřeš Google Maps.
- Přesnější polohu uložíš u zákazníka tlačítkem **Jsem u něj, uložit polohu**.

## Zákazníci

- Zákazník se uloží sám s prvním slibem. Příště ho vyber z nabídky pod jménem.
- Seznam je v **Sliby → Zákazníci**: telefon, poznámka a čí zákazník to je.
- **Komu nabídnout přebytek** se na Přehledu ukáže, když je volných vajec aspoň na dva dny snášky (nejméně 30). Navrhne zákazníky, kteří nemají nic slíbeného a nebrali déle než obvykle. Po nabídce se zákazník týden nenavrhuje nikomu z rodiny.
- Kontakty vidí každý, kdo zná rodinné heslo. Ve veřejném repozitáři nejsou.

## QR platba

- V Nastavení si každý uloží svůj účet. Čísla účtů jsou jen v databázi, nikdy je nepiš do souborů na GitHubu.
- U slibu klepni na **QR platba**. Předvyplní se účet toho, kdo vejce slíbil, a jde přepnout.
- Appka nevidí do banky. Až peníze přijdou, označte slib jako zaplacený. Platbu poznáte podle variabilního symbolu.

Změna hesla: ve Firebase otevři **Authentication → Users** a u rodinného účtu zvol **Reset password**. Účet nemaž, nový by měl jiné UID a databáze by ho nepustila.
