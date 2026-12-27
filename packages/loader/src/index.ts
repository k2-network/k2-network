import { isAbsolute, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { type Component, Context } from 'cordis'
import { Receiver, Transmitter, type ReceiverConfig } from '@k2-network/core'

export interface K2Config {
  receiver?: ReceiverConfig
  /** Plugin name to its config. Prefix a name with `~` to keep it switched off. */
  plugins: Record<string, unknown>
}

/** Modules to try for a plugin name, in the order they are tried. */
export function pluginModules(name: string, baseDir: string): string[] {
  if (name.startsWith('.') || isAbsolute(name)) return [pathToFileURL(resolve(baseDir, name)).href]
  const scoped = /^(@[^/]+)\/(.+)$/.exec(name)
  if (scoped) return [`${scoped[1]}/k2-network-plugin-${scoped[2]}`, name]
  return [`@k2-network/plugin-${name}`, `k2-network-plugin-${name}`]
}

export type Importer = (specifier: string) => Promise<any>

async function load(name: string, baseDir: string, importer: Importer): Promise<Component> {
  const tried = pluginModules(name, baseDir)
  for (const specifier of tried) {
    let module: any
    try {
      module = await importer(specifier)
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException
      // Only "this very module is absent" moves on; a broken plugin must surface.
      if (code === 'ERR_MODULE_NOT_FOUND' && message.includes(`'${specifier}'`)) continue
      throw error
    }
    const plugin = module.default ?? module
    if (typeof plugin !== 'function' && typeof plugin.apply !== 'function') throw new Error(`${specifier} does not export a plugin`)
    return plugin
  }
  throw new Error(`plugin "${name}" not found, tried: ${tried.join(', ')}`)
}

/**
 * Start a transmitter and a receiver with the configured plugins.
 * `importer` lets an application resolve plugins from its own node_modules.
 */
export async function createK2(config: K2Config, baseDir: string = process.cwd(), importer: Importer = (s) => import(s)): Promise<Context> {
  const plugins = await Promise.all(Object.entries(config.plugins)
    .filter(([name]) => !name.startsWith('~'))
    .map(async ([name, options]) => ({ plugin: await load(name, baseDir, importer), options: options ?? {} })))
  const root = new Context()
  try {
    await root.use(Transmitter)
    await root.use(Receiver, config.receiver ?? {})
    const fibers = plugins.map(({ plugin, options }) => root.use(plugin, options))
    // A plugin may need a service from a later one, so the first round only waits.
    // The second round then reports whatever failed or still misses a service.
    await Promise.allSettled(fibers)
    await Promise.all(fibers)
  } catch (error) {
    await root.fiber.dispose()
    throw error
  }
  return root
}
