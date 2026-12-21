/** Nederlandse vertalingen, per gebied in een eigen bestand. */
import { app } from './nl/app'
import { components } from './nl/components'
import { main } from './nl/main'
import { views } from './nl/views'
import { views2 } from './nl/views2'

export const nl: Record<string, string> = { ...main, ...app, ...components, ...views, ...views2 }
