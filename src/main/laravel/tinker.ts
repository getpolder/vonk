import runnerSource from './runner.php?raw'
import { t } from '@shared/i18n'
import type { ExecResult, TinkerOptions, TinkerResult } from '@shared/types'

export interface TinkerPayload extends TinkerOptions {
  code: string
}

/** Bouwt het PHP-script dat via stdin naar `php` gaat. */
export function buildRunnerScript(payload: TinkerPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')
  return runnerSource.replace('__VONK_PAYLOAD__', encoded)
}

const MARKER = /__VONK_RESULT_BEGIN__([A-Za-z0-9+/=]*)__VONK_RESULT_END__/

/** Haalt het resultaat uit de stdout van de runner. */
export function parseRunnerOutput(exec: ExecResult): TinkerResult {
  const match = exec.stdout.match(MARKER)
  if (!match) {
    return {
      ok: false,
      output: exec.stdout,
      dump: null,
      json: null,
      type: null,
      error: {
        class: 'VonkRunnerError',
        message:
          exec.stderr.trim() ||
          t('No result received from the runner (exit code {code})', { code: exec.exitCode ?? t('unknown') }),
        file: '',
        line: 0,
        trace: ''
      },
      queries: [],
      durationMs: exec.durationMs,
      memoryPeakMb: 0,
      rolledBack: false,
      raw: { stdout: exec.stdout, stderr: exec.stderr, exitCode: exec.exitCode }
    }
  }
  const parsed = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8')) as TinkerResult
  // Output die buiten de buffer om naar stdout ging (bv. warnings vóór boot) niet kwijtraken.
  const stray = exec.stdout.replace(match[0], '').trim()
  if (stray) parsed.output = `${stray}\n${parsed.output}`
  if (exec.stderr.trim()) parsed.output = `${parsed.output}${parsed.output ? '\n' : ''}[stderr]\n${exec.stderr.trim()}`
  return parsed
}

/** Quote een argument voor een POSIX shell. */
export function shq(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/** Quote voor de lokale shell (cmd.exe op Windows, anders POSIX). */
export function localQuote(value: string): string {
  return process.platform === 'win32' ? `"${value.replace(/"/g, '\\"')}"` : shq(value)
}

export function tinkerCommand(path: string, phpBinary: string): string {
  return `cd ${shq(path)} && ${shq(phpBinary)} -d display_errors=stderr -d html_errors=0`
}
