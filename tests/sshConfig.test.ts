import { describe, expect, it } from 'vitest'
import { parseSshConfig } from '../src/main/ssh/sshConfig'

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
