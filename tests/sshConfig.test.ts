import { describe, expect, it } from 'vitest'
import { parseSshConfig, resolveAgentSocket } from '../src/main/ssh/sshConfig'

describe('parseSshConfig', () => {
  it('leest hosts met defaults uit Host *', () => {
    const hosts = parseSshConfig(`
Host *
  User deploy
  IdentityFile ~/.ssh/id_ed25519

Host web1 web2
  HostName %h.example.com
  Port 2222

Host db
  HostName 10.0.0.5
  User root

Host *.internal !secret
  User admin
`)
    expect(hosts).toEqual([
      { alias: 'web1', host: 'web1.example.com', port: 2222, username: 'deploy', identityFile: '~/.ssh/id_ed25519' },
      { alias: 'web2', host: 'web2.example.com', port: 2222, username: 'deploy', identityFile: '~/.ssh/id_ed25519' },
      { alias: 'db', host: '10.0.0.5', port: 22, username: 'deploy', identityFile: '~/.ssh/id_ed25519' }
    ])
  })

  it('eerste waarde wint, zoals bij OpenSSH', () => {
    const [h] = parseSshConfig('Host a\n  User first\n\nHost *\n  User second\n')
    expect(h.username).toBe('first')
  })
})

describe('resolveAgentSocket', () => {
  const op = '/home/u/Library/Group Containers/2BUA8C4S2C.com.1password/t/agent.sock'
  const base = { hosts: ['web1'], home: '/home/u' }

  it('IdentityAgent uit de config gaat voor SSH_AUTH_SOCK, zoals bij OpenSSH', () => {
    const sock = resolveAgentSocket({
      ...base,
      env: { SSH_AUTH_SOCK: '/tmp/other.sock' },
      configText: 'Host *\n  IdentityAgent "~/agent.sock"\n',
      exists: () => true
    })
    expect(sock).toBe('/home/u/agent.sock')
  })

  it('slaat een SSH_AUTH_SOCK over die niet bestaat en valt terug op 1Password', () => {
    const sock = resolveAgentSocket({
      ...base,
      env: { SSH_AUTH_SOCK: '~/.1password/agent.sock' },
      configText: '',
      exists: (p) => p === op
    })
    expect(sock).toBe(op)
  })

  it('leest IdentityAgent die naar een omgevingsvariabele verwijst', () => {
    const sock = resolveAgentSocket({
      ...base,
      env: { MY_SOCK: '/tmp/mine.sock' },
      configText: 'Host web1\n  IdentityAgent $MY_SOCK\n',
      exists: () => true
    })
    expect(sock).toBe('/tmp/mine.sock')
  })

  it('noemt de geprobeerde paden als er geen agent draait', () => {
    expect(() =>
      resolveAgentSocket({ ...base, env: { SSH_AUTH_SOCK: '/tmp/gone.sock' }, configText: '', exists: () => false })
    ).toThrow(/\/tmp\/gone\.sock/)
  })
})
