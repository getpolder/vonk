import { describe, expect, it } from 'vitest'
import { _internal, setActiveSchema } from '../src/renderer/src/completion'
import type { SiteSchema } from '../src/shared/types'

const schema: SiteSchema = {
  laravel: '12.0.0',
  php: '8.3.0',
  fetchedAt: 0,
  models: [
    {
      name: 'User',
      class: 'App\\Models\\User',
      table: 'users',
      columns: [{ name: 'email', type: 'varchar', nullable: false }],
      relations: [{ name: 'posts', type: 'hasMany', related: 'Post' }],
      scopes: ['active']
    },
    {
      name: 'Post',
      class: 'App\\Models\\Post',
      table: 'posts',
      columns: [{ name: 'title', type: 'varchar', nullable: false }],
      relations: [{ name: 'author', type: 'belongsTo', related: 'User' }],
      scopes: []
    }
  ]
}
setActiveSchema(schema)
const { resolveChain, currentExpression } = _internal
const kind = (expr: string, full = '') => {
  const r = resolveChain(expr, full)
  return r.model ? `${r.kind}:${r.model.name}` : r.kind
}

describe('autocomplete-ketens', () => {
  it('volgt builder, model en collectie', () => {
    expect(kind('User::where("a", 1)->active()')).toBe('builder:User')
    expect(kind('User::where(fn($q) => $q->where("x", [1,2]))->first()')).toBe('instance:User')
    expect(kind('User::all()')).toBe('collection:User')
    expect(kind('User::find(1)->posts')).toBe('collection:Post')
    expect(kind('User::find(1)->posts()')).toBe('builder:Post')
    expect(kind('Post::first()->author')).toBe('instance:User')
    expect(kind('User::get()->first()->posts->first()->author')).toBe('instance:User')
  })

  it('kent variabelen uit eerdere toewijzingen', () => {
    const full = '$u = User::firstWhere("email", "a@b.nl");\n$p = $u->posts->first();\n'
    expect(kind('$u', full)).toBe('instance:User')
    expect(kind('$p->author', full)).toBe('instance:User')
  })

  it('pakt de expressie in de huidige statement', () => {
    expect(currentExpression('$a = 1;\n$x = User::query()\n    ->where("a", 1)\n    ')).toBe(' User::query()\n    ->where("a", 1)\n    ')
    expect(currentExpression('dump(User::first()')).toBe('User::first()')
  })
})
