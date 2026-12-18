import * as monaco from 'monaco-editor/editor/editor.api'
import 'monaco-editor/languages/definitions/shell/register'
import { conf as phpConf, language as phpLanguage } from 'monaco-editor/languages/definitions/php/php'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import { loader } from '@monaco-editor/react'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }

// PHP zonder <?php-tag: start de tokenizer direct in de PHP-staat.
monaco.languages.register({ id: 'tinker', aliases: ['PHP (tinker)'] })
monaco.languages.setLanguageConfiguration('tinker', phpConf)
monaco.languages.setMonarchTokensProvider('tinker', {
  ...phpLanguage,
  tokenizer: { ...phpLanguage.tokenizer, root: [{ include: 'phpRoot' }] }
} as monaco.languages.IMonarchLanguage)

const LARAVEL_WORDS = [
  'DB::table', 'DB::select', 'DB::statement', 'Cache::get', 'Cache::forget', 'Cache::put', 'Config::get', 'config',
  'Artisan::call', 'Queue::size', 'Schema::getColumnListing', 'Schema::hasTable', 'Storage::disk', 'Http::get',
  'Log::info', 'Mail::raw', 'Str::of', 'collect', 'now', 'today', 'env', 'app', 'route', 'url', 'dump', 'dd',
  'where', 'whereIn', 'first', 'firstOrFail', 'find', 'findOrFail', 'get', 'count', 'pluck', 'latest', 'oldest',
  'limit', 'orderBy', 'with', 'withCount', 'paginate', 'toArray', 'update', 'create', 'delete', 'exists'
]
monaco.languages.registerCompletionItemProvider('tinker', {
  provideCompletionItems(model, position) {
    const word = model.getWordUntilPosition(position)
    const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
    return {
      suggestions: LARAVEL_WORDS.map((w) => ({
        label: w,
        kind: monaco.languages.CompletionItemKind.Function,
        insertText: w,
        range
      }))
    }
  }
})

monaco.editor.defineTheme('vonk-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'variable.php', foreground: 'e8a87c' },
    { token: 'keyword.php', foreground: 'b49cf0' },
    { token: 'string.php', foreground: '9fcf8a' },
    { token: 'number.php', foreground: 'e3c27a' },
    { token: 'comment.php', foreground: '6b7380', fontStyle: 'italic' }
  ],
  colors: {
    'editor.background': '#1d2026',
    'editor.lineHighlightBackground': '#21242a',
    'editor.lineHighlightBorder': '#00000000',
    'editorLineNumber.foreground': '#4b515b',
    'editorLineNumber.activeForeground': '#a1a8b3',
    'editorGutter.background': '#1d2026',
    'editorWidget.background': '#24272e',
    'editorWidget.border': '#3a3f48'
  }
})

monaco.editor.defineTheme('vonk-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'variable.php', foreground: 'a3480f' },
    { token: 'keyword.php', foreground: '6c3fc4' },
    { token: 'string.php', foreground: '2f7a32' },
    { token: 'number.php', foreground: '9a6700' },
    { token: 'comment.php', foreground: '8a929f', fontStyle: 'italic' }
  ],
  colors: {
    'editor.background': '#ffffff',
    'editor.lineHighlightBackground': '#f8f9fa',
    'editor.lineHighlightBorder': '#00000000',
    'editorLineNumber.foreground': '#b6bcc6',
    'editorLineNumber.activeForeground': '#565f6d',
    'editorWidget.border': '#cdd2da'
  }
})

export const EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 13,
  lineHeight: 21,
  fontFamily: "'SF Mono', 'JetBrains Mono', 'Cascadia Code', Menlo, Consolas, monospace",
  scrollBeyondLastLine: false,
  tabSize: 4,
  automaticLayout: true,
  padding: { top: 12, bottom: 12 },
  renderLineHighlight: 'line',
  renderLineHighlightOnlyWhenFocus: true,
  overviewRulerLanes: 0,
  hideCursorInOverviewRuler: true,
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
  guides: { indentation: false },
  fixedOverflowWidgets: true
} as const

loader.config({ monaco })
