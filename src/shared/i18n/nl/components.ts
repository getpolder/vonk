export const components: Record<string, string> = {
  // ApprovalDialog.tsx
  'Agent wants to run something on production': 'Agent wil iets uitvoeren op productie',
  'Agent requests approval': 'Agent vraagt om akkoord',
  'Review the code below. Without a response, the request will be denied in {countdown}.':
    'Beoordeel de code hieronder. Zonder reactie wordt het verzoek over {countdown} afgewezen.',
  '{n} more request in the queue.': 'Nog {n} verzoek in de wachtrij.',
  '{n} more requests in the queue.': 'Nog {n} verzoeken in de wachtrij.',
  deny: 'afwijzen',
  Deny: 'Afwijzen',
  'Allow on production': 'Toestaan op productie',
  Allow: 'Toestaan',
  Agent: 'Agent',
  Action: 'Actie',
  Target: 'Doel',
  Environment: 'Omgeving',

  // CommandPalette.tsx
  'Connect to a server, open a site, find a script…': 'Verbinden met server, site openen, script zoeken…',
  'No results for “{query}”.': 'Geen resultaten voor “{query}”.',
  navigate: 'navigeren',
  open: 'openen',
  close: 'sluiten',

  // ParamsDialog.tsx
  'Fill in parameters': 'Parameters invullen',
  '“{name}” has {n} parameter. Values are inserted safely quoted.':
    '“{name}” heeft {n} parameter. Waarden worden veilig gequote ingevoegd.',
  '“{name}” has {n} parameters. Values are inserted safely quoted.':
    '“{name}” heeft {n} parameters. Waarden worden veilig gequote ingevoegd.',
  'Untitled script': 'Naamloos script',
  Run: 'Uitvoeren',
  'Must be a whole number': 'Moet een geheel getal zijn',
  'whole number': 'geheel getal',
  text: 'tekst',
  'default: {value}': 'standaard: {value}',
  '(empty)': '(leeg)',
  required: 'verplicht',

  // Results.tsx
  'No output': 'Geen output',
  Result: 'Resultaat',
  Fields: 'Velden',
  'Table ({n})': 'Tabel ({n})',
  'Stopped with dd() or exit': 'Gestopt met dd() of exit',
  'rolled back': 'teruggedraaid',
  'Your code': 'Jouw code',
  '{file}, line {line}': '{file}, regel {line}',
  'Raw output': 'Ruwe output',
  'Go to this line in the editor': 'Naar deze regel in de editor',
  'line {line}': 'regel {line}',
  'First {n} of {total} rows': 'Eerste {n} van {total} rijen',
  error: 'fout',
  'All {n} sites return the same result': 'Alle {n} sites geven hetzelfde resultaat',
  'of {n} value differs': 'van {n} waarde verschilt',
  'of {n} values differ': 'van {n} waarden verschillen',
  'Only differences': 'Alleen verschillen',
  Field: 'Veld',
  'First {n} of {total}': 'Eerste {n} van {total}',

  // TargetSelect.tsx
  'Choose a site…': 'Kies een site…',
  'Choose servers or sites…': 'Kies servers of sites…',
  '{n} targets': '{n} doelen',
  'Nothing found.': 'Niets gevonden.',
  server: 'server',
  '{n} selected': '{n} geselecteerd',
  Clear: 'Wissen',
  Done: 'Klaar'
}
