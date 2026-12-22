/// <reference types="vite/client" />
import type { VonkApi } from '@shared/api'

declare global {
  interface Window {
    vonk: VonkApi
  }
  /** Versie uit package.json, ingevuld door Vite. */
  const __APP_VERSION__: string
}
