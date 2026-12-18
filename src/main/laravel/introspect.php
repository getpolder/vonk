<?php
// Wordt via de runner uitgevoerd (in eval). Verzamelt modellen, kolommen, relaties en scopes
// voor autocomplete in Vonk. Leest alleen; draait altijd met rollback.
return (function () {
    $relationTypes = 'hasOne|hasMany|belongsTo|belongsToMany|morphTo|morphOne|morphMany|morphToMany|morphedByMany|hasOneThrough|hasManyThrough';
    $models = [];
    $appPath = app_path();
    $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($appPath, FilesystemIterator::SKIP_DOTS));
    $namespace = rtrim(app()->getNamespace(), '\\');
    foreach ($files as $file) {
        if (count($models) >= 300) {
            break;
        }
        if ($file->getExtension() !== 'php') {
            continue;
        }
        $relative = substr($file->getPathname(), strlen($appPath) + 1, -4);
        $class = $namespace . '\\' . str_replace('/', '\\', $relative);
        try {
            if (!class_exists($class)) {
                continue;
            }
            $ref = new ReflectionClass($class);
            if ($ref->isAbstract() || !$ref->isSubclassOf(\Illuminate\Database\Eloquent\Model::class)) {
                continue;
            }
        } catch (\Throwable $e) {
            continue;
        }

        $entry = ['name' => $ref->getShortName(), 'class' => $class, 'table' => null, 'columns' => [], 'relations' => [], 'scopes' => []];
        try {
            $model = new $class();
            $entry['table'] = $model->getTable();
            $schema = \Illuminate\Support\Facades\Schema::connection($model->getConnectionName());
            if (method_exists($schema, 'getColumns')) {
                foreach ($schema->getColumns($entry['table']) as $col) {
                    $entry['columns'][] = ['name' => $col['name'], 'type' => (string) ($col['type_name'] ?? $col['type'] ?? ''), 'nullable' => (bool) ($col['nullable'] ?? false)];
                }
            } else {
                foreach ($schema->getColumnListing($entry['table']) as $name) {
                    $entry['columns'][] = ['name' => $name, 'type' => '', 'nullable' => false];
                }
            }
        } catch (\Throwable $e) {
            $entry['error'] = $e->getMessage();
        }

        foreach ($ref->getMethods(ReflectionMethod::IS_PUBLIC) as $method) {
            if ($method->getDeclaringClass()->getName() !== $class && !str_starts_with($method->getDeclaringClass()->getName(), $namespace . '\\')) {
                continue;
            }
            $name = $method->getName();
            if (str_starts_with($name, 'scope') && strlen($name) > 5 && !$method->isStatic()) {
                $entry['scopes'][] = lcfirst(substr($name, 5));
                continue;
            }
            if (method_exists($method, 'getAttributes') && class_exists(\Illuminate\Database\Eloquent\Attributes\Scope::class)
                && $method->getAttributes(\Illuminate\Database\Eloquent\Attributes\Scope::class)) {
                $entry['scopes'][] = $name;
                continue;
            }
            if ($method->getNumberOfRequiredParameters() > 0 || $method->isStatic()) {
                continue;
            }
            $type = null;
            $related = null;
            $returnType = $method->getReturnType();
            if ($returnType instanceof ReflectionNamedType && is_subclass_of($returnType->getName(), \Illuminate\Database\Eloquent\Relations\Relation::class)) {
                $type = lcfirst(class_basename($returnType->getName()));
            }
            $source = '';
            if ($method->getFileName() && $method->getStartLine()) {
                $lines = @file($method->getFileName());
                if ($lines) {
                    $source = implode('', array_slice($lines, $method->getStartLine() - 1, $method->getEndLine() - $method->getStartLine() + 1));
                }
            }
            if (preg_match('/\$this->(' . $relationTypes . ')\(\s*([\\\\\w]+)::class/', $source, $m)) {
                $type ??= $m[1];
                $related = class_basename($m[2]);
            } elseif ($type === null && preg_match('/\$this->(' . $relationTypes . ')\(/', $source, $m)) {
                $type = $m[1];
            }
            if ($type !== null) {
                $entry['relations'][] = ['name' => $name, 'type' => $type, 'related' => $related];
            }
        }
        $models[] = $entry;
    }
    usort($models, fn ($a, $b) => strcmp($a['name'], $b['name']));

    return ['models' => $models, 'laravel' => app()->version(), 'php' => PHP_VERSION];
})();
