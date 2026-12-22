# Vonk ✦

A desktop app (macOS, Windows, Linux) for quickly running PHP/Tinker code, Artisan commands and scripts on your Laravel sites, locally and over SSH. It has a built-in MCP server, so agents (Claude Code, Cursor, …) can look up information about your sites and, with your permission, run code on them.

Vonk is made by [Polder](https://polder.work).

![Tinker with the result as a table](docs/screenshots/tinker.png)

The interface is available in **English** (default) and **Dutch**; switch under **Settings → Language**.

## Screenshots

| | |
| --- | --- |
| ![Autocomplete for the project's models, relations and scopes](docs/screenshots/autocomplete.png) | ![Comparing the same code on a local and a production site](docs/screenshots/compare.png) |
| **Autocomplete** for the site's own models, relations and scopes | **Compare** the result of the same code on several sites |
| ![Artisan with live output](docs/screenshots/artisan.png) | ![Script library with groups and parameters](docs/screenshots/scripts.png) |
| **Artisan** with live, coloured output | **Scripts** in groups, with typed parameters |
| ![Live logs with levels and stack traces](docs/screenshots/logs.png) | ![Servers and sites](docs/screenshots/servers.png) |
| **Live logs** with level filter and stack traces | **Servers & sites**, here a Ploi server reached via the SSH agent |

<details>
<summary>Dark theme</summary>

![Tinker in the dark theme](docs/screenshots/tinker-dark.png)

</details>

## Installation

### macOS (Apple Silicon)

1. Download the latest `Vonk-<version>-arm64.dmg` from [Releases](https://github.com/getpolder/vonk/releases). The repository is private, so you need to be signed in to GitHub with access to `getpolder/vonk`. With the GitHub CLI it is a single command:

   ```bash
   gh release download --repo getpolder/vonk --pattern '*.dmg' --dir ~/Downloads
   ```

2. Open the `.dmg` and drag **Vonk** to **Applications**.
3. Open Vonk for the first time. The app is signed, but not notarized by Apple. If you downloaded it with a browser, macOS will say the app "is damaged" or "cannot be verified". Remove the quarantine flag once:

   ```bash
   xattr -dr com.apple.quarantine /Applications/Vonk.app
   ```

   You can also click **Open Anyway** in **System Settings → Privacy & Security**. If you downloaded the app with `gh release download`, this step is usually not needed.

Vonk does not update itself yet. For a new version, repeat the steps above; your servers, sites and scripts are kept in `~/Library/Application Support/Vonk`.

**SSH agent:** Vonk uses the same agent as `ssh`. An `IdentityAgent` in `~/.ssh/config` (for example from 1Password) takes precedence over `SSH_AUTH_SOCK`.

### Intel Mac, Windows and Linux

There is no ready-made download for these yet. Build the app yourself (see [Development](#development)):

```bash
npm install
npm run dist       # installer for your own platform in dist/
```

### Making a release

```bash
# bump the version in package.json, commit and push, then:
npm run dist:mac   # dist/Vonk-<version>-arm64.dmg and -mac.zip
gh release create v<version> dist/Vonk-*-arm64.dmg dist/Vonk-*-arm64-mac.zip --title "Vonk <version>" --generate-notes
```

## Features

- **Tinker editor**: Monaco editor with PHP highlighting. `Cmd/Ctrl+Enter` or `Cmd/Ctrl+R` runs the code (or only the selection). The last expression is returned, as in Tinker. Short model names (`User::count()`) work. Every `dump()` appears as a separate block with its line number (click to jump to that line), `dd()` stops cleanly, and lines with output get a marker in the editor. You also get JSON, raw output and the executed queries; results beside or below the editor; the Laravel and PHP version of the last run in the status bar.
  - **Tabs**: several scratchpads side by side, each with its own code, sites and result (`Cmd/Ctrl+T` for a new tab, double-click to rename, middle-click to close; tabs with the same name get a number). Tabs are kept between sessions; "Tinker on site" from Servers or the command palette opens that site's tab or creates one.
  - **Autocomplete for your project**: Vonk reads the site's Eloquent models (columns, relations, scopes) and completes them in chains such as `User::where('…`, `$user->posts()->published()->` and `->with('…`. The schema is stored per site and refreshed daily (or via ⋯ → Refresh autocomplete).
  - **Table**: collections and arrays of models can also be shown as a sortable table (copy as TSV).
  - **Rollback**: run everything inside a database transaction that is rolled back afterwards. Configurable per site: *off by default*, *on by default* (the default for production) or *always*; with *always*, an agent cannot turn it off either. Note: mail, queues, cache and files are not rolled back.
  - **Several sites at once**: run the same code on, say, all production sites, and use **Compare** to see the results field by field, with differences highlighted.
- **Artisan**: `php artisan …` on a site with live, coloured output (tables at the right width), completion of commands and options from that site's `artisan list` (`Tab`), the syntax of the chosen command, recent commands per site (`↑`), and stopping with `Ctrl+C` or the button. On production Vonk asks for confirmation for anything that does more than read; commands such as `migrate:fresh` or `db:wipe` always need confirmation outside local sites. Open it from the sidebar, `Cmd/Ctrl+K` → *Artisan on site*, or a site's menu under Servers.
- **Servers & sites**: save SSH connections (agent, private key or password), import from `~/.ssh/config`, jump hosts, and several Laravel projects per server.
- **Quick connect**: a built-in terminal (xterm.js) per server, or open it in your own terminal app, or copy the `ssh` command.
- **Scripts**: a library of shell and Tinker snippets that you run on one or more servers/sites at once.
  - **Groups**: give a script a group (field at the top right, with suggestions), or drag it to another group. Groups can be collapsed (remembered), renamed with a double-click, and `+` creates a script directly in that group. Search also matches group names; `list_snippets` returns the group and can filter on it.
  - **Parameters**: `{{user_id:int}}`, `{{name}}` or `{{limit:int=10}}` in a script; when you run it, Vonk asks for the values (the last ones used are remembered). Text is inserted safely quoted (shell or PHP), `int` is validated. Agents pass them as `params` to `run_snippet`.
- **Live logs**: follow a site's `storage/logs/*.log`, locally or over SSH (only new bytes are fetched), with a level filter, search and expandable stack traces.
- **Activity log**: everything you and your agents run, with the result.
- **MCP server** (Streamable HTTP on `127.0.0.1:7811/mcp`) with permissions per server and site.
- **Light and dark theme**: follows the system by default; switch in Settings or with the button at the bottom right.
- **Languages**: English and Dutch, switchable in Settings without restarting.
- **Fast navigation**: `Cmd/Ctrl+K` opens the command palette (connect, Tinker on a site, scripts, pages), `Ctrl+1…9` jumps to a page, `Cmd/Ctrl+B` collapses the sidebar to icons only (remembered between sessions), `Cmd/Ctrl+S` saves a script.

## MCP

Connect an agent on the **Agents** page in the app; it has ready-made configurations with your token. For Claude Code:

```bash
claude mcp add --transport http vonk http://127.0.0.1:7811/mcp --header "Authorization: Bearer <token>"
```

### Tools

| Tool | Minimum access | What |
| --- | --- | --- |
| `list_targets` | read | Servers and sites with their permissions, environment and notes |
| `laravel_about` | read | `php artisan about --json` |
| `read_log` | read | Last lines of the newest log in `storage/logs`, optionally filtered |
| `db_query` | read | One SELECT/SHOW/EXPLAIN/DESCRIBE/WITH in a read-only transaction that is rolled back |
| `artisan` | read / confirm | Read-only commands (`route:list`, `migrate:status`, `about`, …) with read access, everything else with confirm/full |
| `run_tinker` | confirm | PHP inside the Laravel app, optionally with `rollback` (enforced on sites with rollback *always*), on several sites |
| `run_command` | confirm | Shell command on servers or in project directories |
| `list_snippets` / `run_snippet` | confirm | Scripts you explicitly made available to agents, with typed `params` |

### Access levels (per server and per site)

- **off**: invisible to agents.
- **read**: only fetch information; no code or commands that write.
- **confirm**: every run shows up as a dialog in Vonk (with the code, target and environment); you allow or deny it. Without an answer within 3 minutes, it is denied.
- **full**: run without asking.

New servers and sites get `read` by default. A shell on your own computer is never available through MCP.

## Security

- MCP only listens on `127.0.0.1`, requires a bearer token and rejects every request with an `Origin` header (blocks browsers and DNS rebinding).
- Passwords and passphrases are encrypted with the OS keychain (Electron `safeStorage`). If there is none (some Linux installations), you can only use an SSH agent or a key without a stored passphrase.
- Host keys are remembered on the first connection (trust on first use). If the key changes, Vonk refuses the connection until you explicitly trust the new key.
- Data is stored in the app's userData directory (`vonk/data.json`, `secrets.json`, `activity.json`, with file permissions 0600).

## How Tinker works

Vonk sends a small PHP script (`src/main/laravel/runner.php`) via stdin to `php` in the project directory, locally or over SSH. Nothing needs to be installed on the server. The script boots the app via `vendor/autoload.php` and `bootstrap/app.php`, runs your code with `eval`, and returns a single JSON result between markers. It uses Symfony VarDumper for the dump when available.

## Development

```bash
npm install
npm run dev        # start the app with hot reload
npm run typecheck
npm test           # unit tests; integration tests run with the variables below
npm run dist       # build installers in dist/
npm run dist:mac   # macOS Apple Silicon only (dmg + zip)
```

Integration tests against a real Laravel app and SSH server:

```bash
VONK_TEST_LARAVEL=/path/to/laravel-app \
VONK_TEST_SSH_PORT=22 VONK_TEST_SSH_KEY=~/.ssh/id_ed25519 VONK_TEST_SSH_USER=$USER \
npm test
```

### Translations

The source strings are English and are wrapped in `t('…')` (or `tn(n, one, other)` for plurals); placeholders use `{name}`. The Dutch translations live in `src/shared/i18n/nl/*.ts`. `tests/i18n.test.ts` checks that every string in `src/` has a Dutch translation with the same placeholders. Text meant for agents (MCP tool descriptions and errors) stays English and is not translated.

### Structure

```
src/main/            Electron main process
  index.ts           window, IPC, approvals, terminals
  store.ts           JSON storage + encrypted secrets + activity log
  executor.ts        running locally/over SSH, on several targets at once
  ssh/pool.ts        ssh2 connections, host key check, jump hosts
  ssh/sshConfig.ts   ~/.ssh/config import
  laravel/runner.php the PHP script that runs Tinker code
  mcp/server.ts      MCP server, tools and access control
src/preload/         safe bridge to the renderer (contextIsolation, sandbox)
src/renderer/        React UI (Monaco, xterm.js); views/ per page, ui.tsx with shared building blocks, styles.css with theme tokens
src/shared/          shared types and i18n (src/shared/i18n)
tests/               vitest (unit + integration)
docs/screenshots/    screenshots for this README
```

## Known limitations / next steps

- Local sites on Windows: Tinker works, but `read_log` uses POSIX tools (`ls`, `tail`).
- No local terminal yet (SSH only); that needs `node-pty`.
- The macOS build is ad-hoc signed but not notarized (that needs a Developer ID certificate), and there is no automatic update yet.
- Ideas: Docker/Sail sites, scheduled scripts, export/import of servers.

## About

Vonk is made by [Polder](https://polder.work). You'll find the version, links and a short note about Polder under **Settings → About**.

![The About section in Settings](docs/screenshots/about.png)

---

Made by [Polder](https://polder.work): your team's backlog, docs and chat together in one workspace.
