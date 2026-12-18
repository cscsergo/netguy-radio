# NetguY Radio

Magyarországi és erdélyi magyar rádiók élő adása egy telepíthető webalkalmazásban (PWA).
Nincs szükség build lépésre, háttérszolgáltatásra vagy regisztrációra.

**Élő oldal:** https://cscsergo.github.io/netguy-radio/

## Közzététel

**GitHub Pages (jelenlegi):** a `main` ágra feltöltött minden változás pár percen belül megjelenik az élő oldalon.

**Netlify (alternatíva):** a [app.netlify.com/drop](https://app.netlify.com/drop) oldalra húzd rá a teljes mappát.

**Git-tel:** töltsd fel a mappát egy GitHub-tárolóba, majd Netlify-ban: *Add new site → Import an existing project*.
Build command: üres, Publish directory: `.` (a `netlify.toml` ezt beállítja).

A Netlify automatikusan HTTPS-t ad – ez kell a telepíthetőséghez és a streamek lejátszásához.

## Telepítés telefonra

- **iPhone (Safari):** Megosztás gomb → *Főképernyőhöz adás*.
- **Android (Chrome):** menü (⋮) → *Alkalmazás telepítése* / *Hozzáadás a kezdőképernyőhöz*.

## Új rádió hozzáadása / streamcím javítása

Minden állomás a `data/stations.json` fájlban van. Egy bejegyzés:

```json
{
  "id": "egyedi-azonosito",
  "name": "Rádió neve",
  "country": "HU",
  "city": "Város",
  "region": "Régió (a szűrőben jelenik meg)",
  "genre": "Műfaj",
  "lon": 24.56,
  "stream": "https://...",
  "logo": "logos/egyedi-azonosito.webp",
  "bg": "#ffffff",
  "fill": false,
  "color": "#9b2230",
  "featured": false
}
```

- `country`: `HU` (Magyarország) vagy `RO` (Románia).
- `stream`: **csak `https://` cím működik** (a HTTPS-oldal a `http://` hangot letiltja, különösen iPhone-on).
  MP3 vagy AAC folyam legyen, ne lejátszóoldal-link.
- `logo`: kép a `logos/` mappában, legalább 768 px széles WebP vagy PNG (kisebb kép a lejátszóban iPhone-on pixeles lesz).
- `bg`: a lekerekített négyzetes logó háttérszíne. `fill: true`, ha a logó kitölti a négyzetet (négyzetes ikon), `false`, ha átlátszó/fekvő logó, amely kisebb méretben középre kerül.
- `lon`: a város földrajzi hosszúsága (pl. Budapest `19.04`, Marosvásárhely `24.56`). Ez dönti el, hol áll az adó a főoldali hangolóskálán: a skála nyugattól keletre halad.
- `color`: az adó jellemző színe (pl. `"#9b2230"`); a lejátszóban a forgatógomb mögötti halvány fény színe.
- `featured: true` → első megnyitáskor erre áll a hangolóskála.

Módosítás után emeld meg a `sw.js` elején a `VERSION` értéket (pl. `netguy-v10`), valamint a `js/app.js` `ASSET_V` értékét és a `?v=` számokat az `index.html`-ben, hogy a telepített alkalmazások biztosan frissüljenek.

## Működés röviden

- Egyetlen `<audio>` elem szól végig: a menüváltás és a lejátszó bezárása nem állítja le az adást.
- Másik rádió választásakor az előző leáll, egyszerre csak egy szól.
- A szünet élő adásnál leállítja a letöltést; folytatáskor mindig az élő adáshoz csatlakozik.
- Ha egy stream 15 mp alatt nem indul el, vagy megszakad és egy újrapróbálás sem segít, hibaüzenet jelenik meg *Újrapróbálás* gombbal.
- Media Session API: zárolt képernyőn és a vezérlőközpontban is látszik a rádió neve és logója, működik a lejátszás/szünet és az előző/következő rádió.
- iPhone-on a weboldalak nem állíthatják a hangerőt, ott a fizikai gombok működnek (az alkalmazás ezt jelzi).
- A kedvencek a böngésző helyi tárhelyén (localStorage) maradnak meg.

## Streamek ellenőrzése

Az összes stream 2026. november 15-én ellenőrizve: HTTPS-en `audio/mpeg` vagy `audio/aac` folyamot ad.
A rádiók időnként megváltoztatják a címeiket – ha egy állomás nem szól, a `data/stations.json`-ban kell frissíteni.
