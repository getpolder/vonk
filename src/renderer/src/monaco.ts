import * as monaco from 'monaco-editor/editor/editor.api'
// editor.api bevat alleen de kern: suggesties, zoeken, folding e.d. zitten in de editor-features.
import 'monaco-editor/features/register.all'
import 'monaco-editor/languages/definitions/shell/register'
import { conf as phpConf, language as phpLanguage } from 'monaco-editor/languages/definitions/php/php'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import { loader } from '@monaco-editor/react'
import { registerCompletion } from './completion'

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
    // Na -> of :: en binnen strings neemt de schema-autocomplete het over.
    const prefix = model.getLineContent(position.lineNumber).slice(0, word.startColumn - 1)
    if (/(->|::)\s*$/.test(prefix) || /['"][\w.]*$/.test(prefix)) return { suggestions: [] }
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
    'editor.background': '#1f1f23',
    'editor.lineHighlightBackground': '#242428',
    'editor.lineHighlightBorder': '#00000000',
    'editorLineNumber.foreground': '#52525b',
    'editorLineNumber.activeForeground': '#a1a1aa',
    'editorGutter.background': '#1f1f23',
    'editorWidget.background': '#27272a',
    'editorWidget.border': '#3f3f46',
    'editorWidget.foreground': '#e4e4e7',
    'editorSuggestWidget.background': '#27272a',
    'editorSuggestWidget.border': '#3f3f46',
    'editorSuggestWidget.foreground': '#d4d4d8',
    'editorSuggestWidget.selectedBackground': '#3f3f46',
    'editorSuggestWidget.selectedForeground': '#fafafa',
    'editorSuggestWidget.selectedIconForeground': '#fafafa',
    'editorSuggestWidget.highlightForeground': '#fbbf24',
    'editorSuggestWidget.focusHighlightForeground': '#fbbf24',
    'list.hoverBackground': '#323236',
    'list.activeSelectionForeground': '#fafafa',
    'list.focusOutline': '#00000000'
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
    'editor.lineHighlightBackground': '#fafafa',
    'editor.lineHighlightBorder': '#00000000',
    'editorLineNumber.foreground': '#c4c4cc',
    'editorLineNumber.activeForeground': '#52525b',
    'editorWidget.border': '#d4d4d8',
    'editorWidget.background': '#ffffff',
    'editorWidget.foreground': '#18181b',
    'editorSuggestWidget.background': '#ffffff',
    'editorSuggestWidget.border': '#e2e2e6',
    'editorSuggestWidget.foreground': '#3f3f46',
    'editorSuggestWidget.selectedBackground': '#f4f4f5',
    'editorSuggestWidget.selectedForeground': '#18181b',
    'editorSuggestWidget.selectedIconForeground': '#18181b',
    'editorSuggestWidget.highlightForeground': '#b45309',
    'editorSuggestWidget.focusHighlightForeground': '#b45309',
    'list.hoverBackground': '#f4f4f5',
    'list.activeSelectionForeground': '#18181b',
    'list.focusOutline': '#00000000'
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

registerCompletion(monaco)
