<?php
/*
 * Vonk runner — wordt via stdin naar `php` gestuurd in de projectroot van een Laravel-app.
 * Boot de applicatie, voert de code uit en schrijft één JSON-resultaat tussen markers naar stdout.
 * Alles hier is geprefixed met __vonk zodat het niet botst met gebruikerscode.
 */

$__vonkPayload = json_decode(base64_decode('__VONK_PAYLOAD__'), true);
$__vonkStart = microtime(true);
$__vonkDone = false;
$__vonkQueries = [];
$__vonkRolledBack = false;

function __vonk_emit(array $data): void
{
    global $__vonkDone;
    if ($__vonkDone) {
        return;
    }
    $__vonkDone = true;
    while (ob_get_level() > 0) {
        $data['output'] = (string) ob_get_clean() . ($data['output'] ?? '');
    }
    $json = json_encode($data, JSON_INVALID_UTF8_SUBSTITUTE | JSON_PARTIAL_OUTPUT_ON_ERROR);
    fwrite(STDOUT, "\n__VONK_RESULT_BEGIN__" . base64_encode((string) $json) . "__VONK_RESULT_END__\n");
}

function __vonk_base(array $extra = []): array
{
    global $__vonkStart, $__vonkQueries, $__vonkRolledBack;

    return array_merge([
        'ok' => true,
        'output' => '',
        'dump' => null,
        'json' => null,
        'type' => null,
        'error' => null,
        'queries' => $__vonkQueries,
        'durationMs' => round((microtime(true) - $__vonkStart) * 1000, 2),
        'memoryPeakMb' => round(memory_get_peak_usage(true) / 1048576, 2),
        'rolledBack' => $__vonkRolledBack,
    ], $extra);
}

function __vonk_error(Throwable $e): array
{
    return [
        'class' => get_class($e),
        'message' => $e->getMessage(),
        'file' => $e->getFile(),
        'line' => $e->getLine(),
        'trace' => $e->getTraceAsString(),
    ];
}

register_shutdown_function(function () {
    $err = error_get_last();
    if ($err !== null && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR], true)) {
        __vonk_emit(__vonk_base([
            'ok' => false,
            'error' => [
                'class' => 'FatalError',
                'message' => $err['message'],
                'file' => $err['file'],
                'line' => $err['line'],
                'trace' => '',
            ],
        ]));
    } else {
        __vonk_emit(__vonk_base(['ok' => false, 'error' => [
            'class' => 'Exit', 'message' => 'Script beëindigd met exit/die', 'file' => '', 'line' => 0, 'trace' => '',
        ]]));
    }
});

/**
 * Maakt van de laatste expressie een return, zoals tinker/Tinkerwell doen.
 * Werkt op tokens zodat strings en comments geen invloed hebben.
 */
function __vonk_prepare_code(string $code): string
{
    $code = preg_replace('/^\s*<\?php\b/', '', $code);
    $code = rtrim($code);
    if ($code === '') {
        return 'return null;';
    }

    $tokens = token_get_all('<?php ' . $code);
    array_shift($tokens);
    $offset = 0;
    $positions = [];
    foreach ($tokens as $i => $t) {
        $positions[$i] = $offset;
        $offset += strlen(is_array($t) ? $t[1] : $t);
    }

    $significant = function (int $from) use ($tokens): ?int {
        for ($j = $from; $j < count($tokens); $j++) {
            $t = $tokens[$j];
            if (is_array($t) && in_array($t[0], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT], true)) {
                continue;
            }
            return $j;
        }
        return null;
    };

    // Statements die met een blok eindigen (geen puntkomma na de laatste }).
    $blockStatements = [T_IF, T_FOREACH, T_FOR, T_WHILE, T_SWITCH, T_TRY, T_CLASS, T_INTERFACE, T_TRAIT, T_NAMESPACE, T_DECLARE];
    if (defined('T_ENUM')) {
        $blockStatements[] = T_ENUM;
    }
    $continuations = [T_ELSE, T_ELSEIF, T_CATCH, T_FINALLY];

    $depth = 0;
    $lastBoundary = 0; // byte-offset waar de laatste statement begint
    $stmtFirst = null; // eerste token van de huidige statement op diepte 0
    $stmtNamedFunction = false;
    $trimmedEnd = strlen($code);
    // Laatste ; aan het eind telt niet als grens.
    $lastSig = null;
    for ($i = count($tokens) - 1; $i >= 0; $i--) {
        $t = $tokens[$i];
        if (is_array($t) && in_array($t[0], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT], true)) {
            continue;
        }
        $lastSig = $i;
        break;
    }
    if ($lastSig !== null && $tokens[$lastSig] === ';') {
        $trimmedEnd = $positions[$lastSig];
    }

    foreach ($tokens as $i => $t) {
        if ($positions[$i] >= $trimmedEnd) {
            break;
        }
        $isTrivia = is_array($t) && in_array($t[0], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT, T_OPEN_TAG], true);
        if ($depth === 0 && $stmtFirst === null && !$isTrivia) {
            $stmtFirst = is_array($t) ? $t[0] : $t;
            if ($stmtFirst === T_FUNCTION) {
                $n = $significant($i + 1);
                $stmtNamedFunction = $n !== null && is_array($tokens[$n]) && $tokens[$n][0] === T_STRING;
            }
        }
        $text = is_array($t) ? $t[1] : $t;
        if (is_array($t) && in_array($t[0], [T_CURLY_OPEN, T_DOLLAR_OPEN_CURLY_BRACES], true)) {
            $depth++;
            continue;
        }
        if (in_array($text, ['(', '[', '{'], true)) {
            $depth++;
        } elseif (in_array($text, [')', ']', '}'], true)) {
            $depth--;
            if ($text === '}' && $depth === 0 && (in_array($stmtFirst, $blockStatements, true) || $stmtNamedFunction)) {
                $next = $significant($i + 1);
                $continues = $next !== null && is_array($tokens[$next]) && in_array($tokens[$next][0], $continuations, true);
                if (!$continues) {
                    $lastBoundary = $positions[$i] + 1;
                    $stmtFirst = null;
                    $stmtNamedFunction = false;
                }
            }
        } elseif ($text === ';' && $depth === 0) {
            $lastBoundary = $positions[$i] + 1;
            $stmtFirst = null;
            $stmtNamedFunction = false;
        }
    }

    $head = substr($code, 0, $lastBoundary);
    $last = trim(substr($code, $lastBoundary, $trimmedEnd - $lastBoundary));
    if ($last === '') {
        return $code . ";\nreturn null;";
    }

    $lastTokens = token_get_all('<?php ' . $last);
    array_shift($lastTokens);
    $first = null;
    foreach ($lastTokens as $t) {
        if (is_array($t) && in_array($t[0], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT], true)) {
            continue;
        }
        $first = $t;
        break;
    }
    $noReturn = [
        T_RETURN, T_ECHO, T_IF, T_FOREACH, T_FOR, T_WHILE, T_DO, T_SWITCH, T_CLASS, T_INTERFACE, T_TRAIT,
        T_USE, T_THROW, T_UNSET, T_TRY, T_NAMESPACE, T_GLOBAL, T_ABSTRACT, T_FINAL, T_DECLARE, T_GOTO,
        T_BREAK, T_CONTINUE, T_CONST,
    ];
    if (defined('T_ENUM')) {
        $noReturn[] = T_ENUM;
    }
    $isNamedFunction = is_array($first) && $first[0] === T_FUNCTION && preg_match('/^function\s*&?\s*[A-Za-z_]/', $last);
    if ($first === null || (is_array($first) && in_array($first[0], $noReturn, true)) || $isNamedFunction) {
        return $code . ";\nreturn null;";
    }

    return $head . "\nreturn " . $last . ';';
}

function __vonk_dump($value): string
{
    if (class_exists(\Symfony\Component\VarDumper\Cloner\VarCloner::class)) {
        $cloner = new \Symfony\Component\VarDumper\Cloner\VarCloner();
        $cloner->setMaxItems(500);
        $dumper = new \Symfony\Component\VarDumper\Dumper\CliDumper(null, null, \Symfony\Component\VarDumper\Dumper\AbstractDumper::DUMP_LIGHT_ARRAY);
        $dumper->setColors(false);
        return rtrim((string) $dumper->dump($cloner->cloneVar($value), true));
    }
    return var_export($value, true);
}

function __vonk_json($value)
{
    try {
        if ($value instanceof \Illuminate\Contracts\Support\Arrayable) {
            $value = $value->toArray();
        } elseif ($value instanceof \JsonSerializable) {
            $value = $value->jsonSerialize();
        } elseif (is_object($value) && method_exists($value, 'toArray')) {
            $value = $value->toArray();
        } elseif (is_object($value)) {
            return null;
        }
        $encoded = json_encode($value, JSON_INVALID_UTF8_SUBSTITUTE | JSON_PARTIAL_OUTPUT_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
        if ($encoded === false || strlen($encoded) > 2000000) {
            return null;
        }
        return json_decode($encoded, true);
    } catch (\Throwable $e) {
        return null;
    }
}

function __vonk_type($value): string
{
    if (is_object($value)) {
        return get_class($value);
    }
    return get_debug_type($value);
}

ob_start();

try {
    define('LARAVEL_START', microtime(true));
    $__vonkBase = getcwd();
    if (!file_exists($__vonkBase . '/vendor/autoload.php') || !file_exists($__vonkBase . '/bootstrap/app.php')) {
        throw new RuntimeException("Geen Laravel-project gevonden in {$__vonkBase} (vendor/autoload.php of bootstrap/app.php ontbreekt)");
    }
    require $__vonkBase . '/vendor/autoload.php';
    $app = require_once $__vonkBase . '/bootstrap/app.php';
    $app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();

    // Korte klassenamen (User i.p.v. App\Models\User), zoals tinker dat doet.
    spl_autoload_register(function ($class) use ($__vonkBase) {
        if (str_contains($class, '\\')) {
            return;
        }
        static $map = null;
        if ($map === null) {
            $map = [];
            $classmap = $__vonkBase . '/vendor/composer/autoload_classmap.php';
            if (file_exists($classmap)) {
                foreach (array_keys(require $classmap) as $fqcn) {
                    if (str_starts_with($fqcn, 'App\\')) {
                        $map[substr(strrchr('\\' . $fqcn, '\\'), 1)] ??= $fqcn;
                    }
                }
            }
        }
        $candidates = array_filter([$map[$class] ?? null, "App\\Models\\{$class}", "App\\{$class}"]);
        foreach ($candidates as $fqcn) {
            if (class_exists($fqcn)) {
                class_alias($fqcn, $class);
                return;
            }
        }
    });

    $__vonkDb = null;
    if (!empty($__vonkPayload['collectQueries']) || !empty($__vonkPayload['rollback'])) {
        $__vonkDb = $app->make('db');
    }
    if (!empty($__vonkPayload['collectQueries']) && $__vonkDb) {
        $__vonkDb->listen(function ($q) use (&$__vonkQueries) {
            if (count($__vonkQueries) < 500) {
                $__vonkQueries[] = [
                    'sql' => $q->sql,
                    'bindings' => array_map(fn ($b) => $b instanceof \DateTimeInterface ? $b->format('Y-m-d H:i:s') : (is_object($b) ? (string) json_encode($b) : $b), $q->bindings),
                    'timeMs' => $q->time,
                    'connection' => $q->connectionName,
                ];
            }
        });
    }
    if (!empty($__vonkPayload['rollback']) && $__vonkDb) {
        $__vonkDb->beginTransaction();
    }

    try {
        $__vonkResult = eval(__vonk_prepare_code($__vonkPayload['code']));
    } finally {
        if (!empty($__vonkPayload['rollback']) && $__vonkDb) {
            while ($__vonkDb->transactionLevel() > 0) {
                $__vonkDb->rollBack();
            }
            $__vonkRolledBack = true;
        }
    }

    __vonk_emit(__vonk_base([
        'dump' => __vonk_dump($__vonkResult),
        'json' => __vonk_json($__vonkResult),
        'type' => __vonk_type($__vonkResult),
    ]));
} catch (\Throwable $__vonkE) {
    __vonk_emit(__vonk_base(['ok' => false, 'error' => __vonk_error($__vonkE)]));
}
exit(0);
