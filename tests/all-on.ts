import { DEFAULT_SETTINGS } from '../hooks/band/layout'

/** Every part switched on: what the tests of the parts themselves start from (most are off by default). */
export const ALL_ON = { ...DEFAULT_SETTINGS, enabled: Object.fromEntries(Object.keys(DEFAULT_SETTINGS.enabled).map(id => [id, true])) }
