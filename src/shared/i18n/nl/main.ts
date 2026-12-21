export const main: Record<string, string> = {
  // main/index.ts
  'Vonk: approval requested': 'Vonk: akkoord gevraagd',
  '{client} wants to run {action} on {target}': '{client} wil {action} uitvoeren op {target}',
  'Connected as {user} on {host}': 'Verbonden als {user} op {host}',
  'php not found in PATH': 'php niet gevonden in PATH',
  'Unknown server': 'Onbekende server',

  // main/executor.ts
  'Unknown site {id}': 'Onbekende site {id}',
  'Unknown server {id}': 'Onbekende server {id}',
  '{name} (local)': '{name} (lokaal)',
  Local: 'Lokaal',
  'Tinker needs a site (Laravel project), not just a server.': 'Tinker heeft een site (Laravel-project) nodig, niet alleen een server.',
  'Artisan needs a site.': 'Artisan heeft een site nodig.',
  'artisan list failed': 'artisan list mislukt',
  'No schema received': 'Geen schema ontvangen',
  'Reading logs needs a site.': 'Logs lezen heeft een site nodig.',
  'Invalid file name': 'Ongeldige bestandsnaam',
  'File not found': 'Bestand niet gevonden',
  'Reading the log failed': 'Log lezen mislukt',
  'No log files in storage/logs': 'Geen logbestanden in storage/logs',
  '[vonk] Timeout after {s}s – process stopped.': '[vonk] Timeout na {s}s – proces afgebroken.',
  '[vonk] Cancelled.': '[vonk] Afgebroken.',

  // main/laravel/tinker.ts
  'No result received from the runner (exit code {code})': 'Geen resultaat van de runner ontvangen (exitcode {code})',
  unknown: 'onbekend',

  // main/store.ts
  'Secure storage (keychain) is not available on this system. Use an SSH key or SSH agent.':
    'Veilige opslag (keychain) is niet beschikbaar op dit systeem. Gebruik een SSH-key of SSH-agent.',

  // main/mcp/server.ts
  'Port {port} is already in use': 'Poort {port} is al in gebruik',
  'unknown agent': 'onbekende agent',
  'Insufficient MCP permissions': 'Onvoldoende MCP-rechten',
  'Rejected by user': 'Afgewezen door gebruiker',

  // main/ssh/pool.ts
  'Host key of {name} ({host}) has changed! Expected SHA256:{expected}, received SHA256:{actual}. Connection refused. Reset the fingerprint in the server settings if this is correct.':
    'Host key van {name} ({host}) is veranderd! Verwacht SHA256:{expected}, ontvangen SHA256:{actual}. Verbinding geweigerd. Reset de fingerprint in de serverinstellingen als dit klopt.',
  'No password saved for {name}.': 'Geen wachtwoord opgeslagen voor {name}.',
  'A server cannot be its own jump host.': 'Een server kan niet zijn eigen jump host zijn.',

  // main/ssh/sshConfig.ts
  'IdentityAgent is set to "none" for {host} in ~/.ssh/config.': 'IdentityAgent staat op "none" voor {host} in ~/.ssh/config.',
  'No SSH agent found. Tried: {paths}. Is your agent (e.g. 1Password) running?':
    'Geen SSH-agent gevonden. Geprobeerd: {paths}. Draait je agent (bijv. 1Password) wel?',

  // shared/types.ts
  'Off — invisible to agents': 'Uit — onzichtbaar voor agents',
  'Read only — info, logs, SELECT queries': 'Alleen lezen — info, logs, SELECT-queries',
  'Confirm — run after your approval': 'Bevestigen — uitvoeren na jouw akkoord',
  'Full — run without asking': 'Volledig — uitvoeren zonder te vragen',

  // shared/params.ts
  'Parameter "{name}" is missing.': 'Parameter "{name}" ontbreekt.',
  'Parameter "{name}" must be a whole number.': 'Parameter "{name}" moet een geheel getal zijn.',

  // shared/artisan.ts
  'No valid output from artisan list': 'Geen geldige uitvoer van artisan list'
}
