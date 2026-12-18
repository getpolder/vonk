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

monaco.editor.defineTheme('vonk', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'variable.php', foreground: 'f5a97f' },
    { token: 'keyword.php', foreground: 'c6a0f6' },
    { token: 'string.php', foreground: 'a6da95' },
    { token: 'number.php', foreground: 'eed49f' }
  ],
  colors: { 'editor.background': '#1b1d23', 'editor.lineHighlightBackground': '#23262e' }
})

loader.config({ monaco })
