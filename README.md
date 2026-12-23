# Watch FIT

Apple Watch-edzések az iPhone Egészség appjának exportjából: kadencia, lépéshossz, talajérintési idő, függőleges kilengés, futóteljesítmény és pulzus, edzésenként. Futásból, gyaloglásból és túrából Strava-kompatibilis FIT-fájlt készít ezekkel az adatokkal. A fájlt a böngésző helyben dolgozza fel.

**App:** https://rumpleristvan.github.io/watch-fit/

## Mit csinál?

1. iPhone: **Egészség** → profilkép → **Összes egészségügyi adat exportálása**. A kész `export.zip`-et iCloud Drive-on vagy AirDroppal tedd át a Macre.
2. Az appban nyisd meg az `export.zip`-et (vagy a kicsomagolt mappából az `export.xml`-t).
3. Az app típus szerint, a legfrissebbel kezdve listázza az edzéseket.
4. Egy edzést kiválasztva látszik a lépésszámból számolt kadencia (ahogy a Fitness app számolja), a futódinamika és a pulzus: átlag, Apple saját összesítője, minimum, maximum, mintavétel, grafikonok.
5. **FIT letöltése** (futás, gyaloglás, túra): másodpercenként GPS, magasság, táv, sebesség, pulzus, kadencia, futóteljesítmény, lépéshossz, talajérintési idő és függőleges kilengés; a szünetek kimaradnak. Ha az óra már szinkronizálta az edzést a Stravára, a feltöltés előtt a régit töröld.
6. **Adatok (JSON)**: csak a kiválasztott edzés adatai, például továbbküldéshez.
7. **Összesítés** fül: választható időszakra (alapból az idei év, jan. 1.–dec. 31.) sportonként az edzések száma, az összes idő és táv; a medencés és a nyílt vízi úszás külön.

Az utolsó 180 nap edzéseinél a mért adatok az első beolvasással megvannak; régebbi edzésnél a részletekhez az app még egyszer végigolvassa a fájlt.

Az Egészség-adatok nem érhetők el webről vagy iCloud.com-ról, és a HealthKit csak iPhone-on (iPaden, órán) futó natív appból használható. Ezért kell az export.

## Telepítés

Az alkalmazás telepítés nélkül is használható a fenti címen, böngészőből. Telepítve saját ikonnal indul, és az első megnyitás után internet nélkül is működik. Minden a készüléken történik, semmi nem kerül fel sehova.

### iPhone / iPad

1. Nyisd meg a címet **Safariban** (iPhone-on csak Safariból lehet a kezdőképernyőre tenni).
2. Koppints a **Megosztás** gombra (négyzet felfelé mutató nyíllal).
3. Válaszd a **Főképernyőhöz adás** pontot, majd a **Hozzáadás** gombot.
4. Nyisd meg egyszer az ikonról internetkapcsolattal; utána offline is indul.

Használat: az Egészség-exportot a **Fájlok** appból lehet megnyitni. Egy több éves export több száz MB is lehet, ezért egyelőre a Macen ajánlott a használat.

### Android

1. Nyisd meg a címet **Chrome-ban**.
2. Ha alul megjelenik az **Alkalmazás telepítése** sáv, koppints rá. Ha nem, a jobb felső **⋮** menüben válaszd az **Alkalmazás telepítése** pontot (régebbi Chrome-ban: **Hozzáadás a kezdőképernyőhöz**).
3. Erősítsd meg a **Telepítés** gombbal. Az app az alkalmazások közé és a kezdőképernyőre kerül.

Samsung Internet böngészőben: menü (☰) → **Oldal hozzáadása** → **Kezdőképernyő**.

Androidon Apple Health-export nincs, de egy átküldött export ugyanígy megnyitható.

### Mac / Windows

- **Chrome vagy Edge:** a címsor jobb szélén megjelenő telepítés ikon (monitor lefelé mutató nyíllal), vagy menü → **Mentés és megosztás** / **Alkalmazások** → **Telepítés**.
- **Safari (macOS Sonoma vagy újabb):** **Fájl** menü → **Hozzáadás a Dockhoz**.

A telepített app saját ablakban indul, böngészősáv nélkül.

### Frissítés

Új verzió a `main` ágra feltöltés után néhány perccel kikerül; a telepített app a következő, internettel történő megnyitáskor magától frissül.

## Projekt

```
src/health/xml.ts       folyamatos (darabonkénti) XML-tag olvasó
src/health/export.ts    export.xml: edzések és a kiválasztott típusú minták egy időablakban
src/health/read.ts      fájl beolvasása: ZIP vagy XML, útvonal (GPX) a ZIP-ből
src/health/zip.ts       ZIP-olvasó a tartalomjegyzék alapján, a böngésző DecompressionStream-jével
src/health/gpx.ts       útvonal: GPS-pontok, pozíció adott másodpercben
src/health/series.ts    minták értéke adott másodpercben, kadencia csúszó ablakkal, szünetek
src/health/units.ts     mértékegységek és Egészség-dátumok
src/health/names.ts     magyar nevek, a figyelt adattípusok
src/health/workout.ts   egy edzés elemzése: kadencia, statisztikák, JSON
src/health/summary.ts   összesítés sportonként egy időszakra
src/fit/fit.ts          FIT-alapok (a swim-fit-merger repóból másolva)
src/fit/activity.ts     FIT-tevékenység: másodpercenkénti rekordok, kör, összesítő
src/ui/                 felület (magyar); format.ts: idő kiírása
public/                 manifest, service worker, ikonok (scripts/make_icons.py)
tests/                  tesztek, szintetikus exporttal (tests/helpers/synth.ts)
```

```
npm ci
npm run dev
npm test
npm run build
```

A `main` ágra feltöltés után a GitHub Actions lefuttatja a típusellenőrzést, a teszteket és a fordítást, majd kirakja az oldalt GitHub Pagesre.

Saját Egészség-exportot vagy belőle készült fájlt soha ne tegyél a repóba (`*.zip`, `export*.xml` és `tests/fixtures/personal/` ki van zárva).
