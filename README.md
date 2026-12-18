# Vonk ✦

Desktop-app (macOS, Windows, Linux) om snel PHP/tinker-code en scripts uit te voeren op je Laravel-sites, lokaal en via SSH. Met ingebouwde MCP-server, zodat agents (Claude Code, Cursor, …) informatie over je sites kunnen ophalen en, met jouw toestemming, code kunnen uitvoeren.

## Installeren

### macOS (Apple Silicon)

1. Download de nieuwste `Vonk-<versie>-arm64.dmg` via [Releases](https://github.com/getpolder/vonk/releases). De repository is privé, dus je moet ingelogd zijn op GitHub met toegang tot `getpolder/vonk`. Met de GitHub CLI gaat het in één keer:

   ```bash
   gh release download --repo getpolder/vonk --pattern '*.dmg' --dir ~/Downloads
   ```

2. Open de `.dmg` en sleep **Vonk** naar **Programma's**.
3. Open Vonk de eerste keer. De app is ondertekend, maar niet genotariseerd door Apple. Heb je hem via de browser gedownload, dan meldt macOS dat de app "beschadigd is" of "niet kan worden geverifieerd". Haal dan eenmalig de quarantainemarkering weg:

   ```bash
   xattr -dr com.apple.quarantine /Applications/Vonk.app
   ```

   Je kunt ook in **Systeeminstellingen → Privacy en beveiliging** op **Toch openen** klikken. Heb je de app met `gh release download` gedownload, dan is deze stap meestal niet nodig.

Vonk werkt nog niet automatisch bij. Voor een nieuwe versie herhaal je de stappen hierboven; je servers, sites en scripts blijven bewaard in `~/Library/Application Support/Vonk`.

**SSH-agent:** Vonk gebruikt dezelfde agent als `ssh`. Een `IdentityAgent` in `~/.ssh/config` (bijvoorbeeld van 1Password) gaat voor `SSH_AUTH_SOCK`.

### Intel-Mac, Windows en Linux

Daarvoor is nog geen kant-en-klare download. Bouw de app zelf (zie [Ontwikkelen](#ontwikkelen)):

```bash
npm install
npm run dist       # installer voor je eigen platform in dist/
```

### Een release maken

```bash
# versie ophogen in package.json, committen en pushen, daarna:
npm run dist:mac   # dist/Vonk-<versie>-arm64.dmg en -mac.zip
gh release create v<versie> dist/Vonk-*-arm64.dmg dist/Vonk-*-arm64-mac.zip --title "Vonk <versie>" --generate-notes
```

## Functies

- **Tinker-editor**: Monaco-editor met PHP-highlighting. `Cmd/Ctrl+Enter` voert uit (of alleen de selectie). De laatste expressie wordt teruggegeven, zoals bij tinker. Korte modelnamen (`User::count()`) werken. Elke `dump()` verschijnt als los blok met het regelnummer (klik om naar die regel te gaan), `dd()` stopt netjes, en regels met output krijgen een markering in de editor. Daarnaast JSON, output en uitgevoerde queries; resultaten naast of onder de editor; Laravel- en PHP-versie van de laatste uitvoering in de statusbalk.
  - **Tabbladen**: meerdere kladblokken naast elkaar, elk met eigen code, eigen sites en eigen resultaat (`Cmd/Ctrl+T` voor een nieuw tabblad, dubbelklik om te hernoemen, middelklik om te sluiten; tabbladen met dezelfde naam krijgen een volgnummer). Tabbladen blijven bewaard; "Tinker op site" vanuit Servers of het zoekvenster opent het tabblad van die site of maakt er een.
  - **Autocomplete voor je project**: Vonk leest de Eloquent-modellen van de site (kolommen, relaties, scopes) en vult ze aan in ketens als `User::where('…`, `$user->posts()->published()->` en `->with('…`. Het schema wordt per site bewaard en dagelijks ververst (of via ⋯ → Autocomplete verversen).
  - **Tabel**: collecties en arrays van modellen ook als sorteerbare tabel (kopiëren als TSV).
  - **Rollback**: draai alles in een databasetransactie die na afloop wordt teruggedraaid. Per site instelbaar: *standaard uit*, *standaard aan* (standaard voor productie) of *altijd*; bij *altijd* kan ook een agent het niet uitzetten. Let op: mails, queues, cache en bestanden worden niet teruggedraaid.
  - **Meerdere sites tegelijk**: dezelfde code op bv. alle productiesites, met **Vergelijken**: de uitkomsten per veld naast elkaar, verschillen gemarkeerd.
- **Artisan**: `php artisan …` op een site met live uitvoer in kleur (tabellen op de juiste breedte), aanvullen van commando's en opties uit `artisan list` van die site (`Tab`), de syntax van het gekozen commando, recente commando's per site (`↑`) en stoppen met `Ctrl+C` of de knop. Op productie vraagt Vonk bevestiging voor alles wat niet alleen leest; commando's als `migrate:fresh` of `db:wipe` altijd buiten lokale sites. Te openen via de zijbalk, `Cmd/Ctrl+K` → *Artisan op site*, of het menu van een site bij Servers.
- **Servers & sites**: SSH-verbindingen opslaan (agent, private key of wachtwoord), importeren uit `~/.ssh/config`, jump hosts, en per server meerdere Laravel-projecten.
- **Snel verbinden**: ingebouwde terminal (xterm.js) per server, of openen in je eigen terminal-app, of het `ssh`-commando kopiëren.
- **Scripts**: bibliotheek van shell- en tinker-snippets die je op één of meer servers/sites tegelijk uitvoert.
  - **Groepen**: geef een script een groep (veld rechtsboven, met suggesties), of sleep het naar een andere groep. Groepen klap je in (onthouden), hernoem je met dubbelklik, en met `+` maak je direct een script in die groep. Zoeken doorzoekt ook groepsnamen; `list_snippets` geeft de groep mee en kan erop filteren.
  - **Parameters**: `{{user_id:int}}`, `{{naam}}` of `{{limit:int=10}}` in een script; bij uitvoeren vraagt Vonk de waarden (de laatst gebruikte worden onthouden). Tekst wordt veilig gequote ingevoegd (shell of PHP), `int` wordt gecontroleerd. Agents geven ze mee als `params` bij `run_snippet`.
- **Live logs**: volg `storage/logs/*.log` van een site, lokaal of via SSH (alleen de nieuwe bytes worden opgehaald), met filter op niveau, zoeken en uitklapbare stacktraces.
- **Activiteitenlog**: alles wat jij en agents uitvoeren, met resultaat.
- **MCP-server** (Streamable HTTP op `127.0.0.1:7811/mcp`) met rechten per server en site.
- **Licht en donker thema**: volgt standaard het systeem; wisselen via Instellingen of de knop rechtsonder.
- **Snel navigeren**: `Cmd/Ctrl+K` opent het zoekvenster (verbinden, tinker op een site, scripts, pagina's), `Ctrl+1…9` springt naar een pagina, `Cmd/Ctrl+B` klapt de zijbalk in tot alleen iconen (onthouden tussen sessies), `Cmd/Ctrl+S` slaat een script op.

## MCP

Koppel een agent via de pagina **Agents** in de app; daar staan de kant-en-klare configuraties met je token. Voor Claude Code:

```bash
claude mcp add --transport http vonk http://127.0.0.1:7811/mcp --header "Authorization: Bearer <token>"
```

### Tools

| Tool | Minimale toegang | Wat |
| --- | --- | --- |
| `list_targets` | read | Servers en sites met hun rechten, omgeving en notities |
| `laravel_about` | read | `php artisan about --json` |
| `read_log` | read | Laatste regels van het nieuwste log in `storage/logs`, optioneel gefilterd |
| `db_query` | read | Eén SELECT/SHOW/EXPLAIN/DESCRIBE/WITH in een read-only transactie die wordt teruggedraaid |
| `artisan` | read / confirm | Read-only commando's (`route:list`, `migrate:status`, `about`, …) met leesrechten, de rest met confirm/full |
| `run_tinker` | confirm | PHP in de Laravel-app, optioneel met `rollback` (afgedwongen bij sites met rollback *altijd*), op meerdere sites |
| `run_command` | confirm | Shell-commando op servers of in projectmappen |
| `list_snippets` / `run_snippet` | confirm | Scripts die je expliciet voor agents hebt vrijgegeven, met getypeerde `params` |

### Toegangsniveaus (per server en per site)

- **off**: onzichtbaar voor agents.
- **read**: alleen informatie ophalen; geen code of schrijvende commando's.
- **confirm**: elke uitvoering verschijnt als dialoog in Vonk (met code, doel en omgeving); jij kiest toestaan of afwijzen. Na 3 minuten zonder antwoord wordt het afgewezen.
- **full**: uitvoeren zonder te vragen.

Nieuwe servers en sites krijgen standaard `read`. Shell op je eigen computer is nooit beschikbaar via MCP.

## Beveiliging

- MCP luistert alleen op `127.0.0.1`, vereist een bearer token en weigert elk verzoek met een `Origin`-header (blokkeert browsers/DNS-rebinding).
- Wachtwoorden en passphrases worden versleuteld met de keychain van het OS (Electron `safeStorage`). Is die er niet (sommige Linux-installaties), dan kun je alleen een SSH-agent of key zonder opgeslagen passphrase gebruiken.
- Host keys worden bij de eerste verbinding onthouden (trust on first use). Verandert de key, dan weigert Vonk de verbinding tot je de nieuwe key expliciet vertrouwt.
- Gegevens staan in de userData-map van de app (`vonk/data.json`, `secrets.json`, `activity.json`, met bestandsrechten 0600).

## Hoe tinker werkt

Vonk stuurt een klein PHP-script (`src/main/laravel/runner.php`) via stdin naar `php` in de projectmap, lokaal of via SSH. Er hoeft niets op de server geïnstalleerd te worden. Het script boot de app via `vendor/autoload.php` en `bootstrap/app.php`, voert je code uit met `eval`, en stuurt één JSON-resultaat terug tussen markers. Het gebruikt Symfony VarDumper voor de dump als die er is.

## Ontwikkelen

```bash
npm install
npm run dev        # app starten met hot reload
npm run typecheck
npm test           # unit tests; integratietests draaien met de variabelen hieronder
npm run dist       # installers bouwen in dist/
npm run dist:mac   # alleen macOS Apple Silicon (dmg + zip)
```

Integratietests tegen een echte Laravel-app en SSH-server:

```bash
VONK_TEST_LARAVEL=/pad/naar/laravel-app \
VONK_TEST_SSH_PORT=22 VONK_TEST_SSH_KEY=~/.ssh/id_ed25519 VONK_TEST_SSH_USER=$USER \
npm test
```

### Structuur

```
src/main/            Electron main-proces
  index.ts           venster, IPC, goedkeuringen, terminals
  store.ts           JSON-opslag + versleutelde secrets + activiteitenlog
  executor.ts        uitvoeren lokaal/SSH, op meerdere doelen tegelijk
  ssh/pool.ts        ssh2-verbindingen, host key-check, jump hosts
  ssh/sshConfig.ts   ~/.ssh/config-import
  laravel/runner.php het PHP-script dat tinker-code uitvoert
  mcp/server.ts      MCP-server, tools en toegangscontrole
src/preload/         veilige brug naar de renderer (contextIsolation, sandbox)
src/renderer/        React-UI (Monaco, xterm.js); views/ per pagina, ui.tsx met gedeelde bouwstenen, styles.css met thema-tokens
src/shared/          gedeelde types
tests/               vitest (unit + integratie)
```

## Bekende beperkingen / volgende stappen

- Lokale sites op Windows: tinker werkt, maar `read_log` gebruikt POSIX-tools (`ls`, `tail`).
- Nog geen lokale terminal (alleen SSH); daarvoor is `node-pty` nodig.
- De macOS-build is ad-hoc ondertekend maar niet genotariseerd (daarvoor is een Developer ID-certificaat nodig), en er is nog geen automatische update.
- Ideeën: autocomplete op basis van de modellen van een site, resultaten als tabel, Docker/Sail-sites, geplande scripts, export/import van servers.
