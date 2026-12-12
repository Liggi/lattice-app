/**
 * Plugins: packages named in `config.json`'s `plugins`, installed under
 * `<config dir>/plugins/node_modules`, each with a `lattice` field in its
 * package.json (`@liggi/lattice-plugin-kit` has the contract).
 *
 * A plugin's server entry is imported at startup and its default export is
 * called with a host: a router mounted at `/api/plugins/<id>`, a data folder,
 * agent commands, skills that tell agents about them, new sessions and
 * confirm cards. Its web entry is served to
 * the web app, which imports it at runtime (`web/chat/plugins`).
 *
 * A plugin runs with all of Lattice's access, so nothing is loaded that the
 * config does not name, and only from the config dir: never from a project
 * or working directory an agent writes to. One that fails to load is logged,
 * listed with its error, and skipped; Lattice runs on without it.
 */

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { Router } from 'express';
import type {
  LatticeConfirmContext,
  LatticeInboxProvider,
  LatticeJobProvider,
  LatticePluginCommandInput,
  LatticePluginHost,
  LatticePluginManifest,
} from '@liggi/lattice-plugin-kit';
import { CONFIG_DIR } from '@/utils/constants.js';
import { parseJson } from '@/utils/json.js';
import { createLogger } from '@/services/infrastructure/logger.js';
import { latticeCli } from '@/services/sessions/pickup-prompts.js';
import { SHIPPED_SKILL_NAMES, type PluginSkill } from '@/services/infrastructure/agent-skills.js';
import { askPluginConfirm } from './plugin-confirm.js';
import { createPluginSession } from './plugin-sessions.js';
import { savedKey } from './plugin-keys.js';

const logger = createLogger('Plugins');

export const PLUGIN_API_VERSION = 1;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

type CommandHandler = (input: LatticePluginCommandInput) => string | Promise<string>;
type ConfirmHandler = (payload: unknown, context: LatticeConfirmContext) => string | Promise<string>;

/** What Settings and the web app are told about a plugin. */
export interface PluginInfo {
  /** The name in config.json. */
  name: string;
  id: string | null;
  version: string | null;
  status: 'loaded' | 'failed';
  error?: string;
  web: boolean;
  css: boolean;
}

interface LoadedPlugin {
  info: PluginInfo;
  dir: string;
  manifest: LatticePluginManifest | null;
  router: Router;
  commands: Map<string, CommandHandler>;
  confirmHandlers: Map<string, ConfirmHandler>;
  jobProviders: LatticeJobProvider[];
  inboxProviders: LatticeInboxProvider[];
  ambientPrompts: Array<() => string | null>;
  skills: PluginSkill[];
  stoppers: Array<() => void | Promise<void>>;
}

const plugins = new Map<string, LoadedPlugin>();
let listed: PluginInfo[] = [];

export function pluginsDir(): string {
  return path.join(CONFIG_DIR, 'plugins');
}

function pluginDataDir(id: string): string {
  return path.join(CONFIG_DIR, 'plugin-data', id);
}

/** A package name, resolved inside `<config dir>/plugins/node_modules` and refused if it leads out of it. */
function packageDir(name: string): string {
  if (!/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name)) {
    throw new Error(`"${name}" is not a package name. Install the plugin into ${pluginsDir()} and name its package.`);
  }
  return path.join(pluginsDir(), 'node_modules', name);
}

function readManifest(dir: string): { manifest: LatticePluginManifest; version: string | null; description: string | null } {
  const file = path.join(dir, 'package.json');
  if (!fs.existsSync(file)) throw new Error(`${file} does not exist.`);
  const pkg = parseJson(fs.readFileSync(file, 'utf-8')) as { version?: string; description?: string; lattice?: Partial<LatticePluginManifest> };
  const manifest = pkg.lattice;
  if (!manifest || typeof manifest !== 'object') throw new Error('Its package.json has no "lattice" field, so it is not a Lattice plugin.');
  if (typeof manifest.id !== 'string' || !ID_PATTERN.test(manifest.id)) throw new Error(`Its id "${String(manifest.id)}" must be lowercase letters, digits and dashes.`);
  if (manifest.api !== PLUGIN_API_VERSION) throw new Error(`It was built for plugin API ${String(manifest.api)}; this Lattice has API ${PLUGIN_API_VERSION}.`);
  for (const key of ['server', 'web', 'css'] as const) {
    const entry = manifest[key];
    if (entry === undefined) continue;
    if (typeof entry !== 'string' || !isInside(dir, path.resolve(dir, entry))) throw new Error(`Its "${key}" entry must be a path inside the package.`);
  }
  return {
    manifest: manifest as LatticePluginManifest,
    version: typeof pkg.version === 'string' ? pkg.version : null,
    description: typeof pkg.description === 'string' && pkg.description.trim() ? pkg.description.trim() : null,
  };
}

function isInside(dir: string, file: string): boolean {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** A skill's name is the agents' to see, so it may not take one Lattice or another plugin already gave. */
function checkSkill(skill: PluginSkill, plugin: LoadedPlugin): PluginSkill {
  const { name, description, body } = skill;
  if (typeof name !== 'string' || !ID_PATTERN.test(name)) throw new Error(`Its skill name "${String(name)}" must be lowercase letters, digits and dashes.`);
  if (typeof description !== 'string' || !description.trim() || typeof body !== 'string' || !body.trim()) throw new Error(`Its skill "${name}" needs a description and a body.`);
  const taken = SHIPPED_SKILL_NAMES.has(name)
    || plugin.skills.some((s) => s.name === name)
    || [...plugins.values()].some((p) => p.skills.some((s) => s.name === name));
  if (taken) throw new Error(`A skill called "${name}" already exists.`);
  return { name, description, body };
}

function makeHost(plugin: LoadedPlugin, id: string): LatticePluginHost {
  const log = createLogger(`plugin:${id}`);
  return {
    id,
    dataDir: pluginDataDir(id),
    log: {
      debug: (message, meta) => log.debug(message, meta),
      info: (message, meta) => log.info(message, meta),
      warn: (message, meta) => log.warn(message, meta),
      error: (message, meta) => log.error(message, meta),
    },
    router: plugin.router,
    onStop: (fn) => { plugin.stoppers.push(fn); },
    command: (name, handler) => { plugin.commands.set(name, handler); },
    get cli() { return latticeCli(); },
    skill: (skill) => { plugin.skills.push(checkSkill(skill, plugin)); },
    sessions: { create: (opts) => createPluginSession(opts) },
    confirm: {
      ask: (conversationId, card, action) => askPluginConfirm(id, conversationId, card, action),
      handle: (name, fn) => { plugin.confirmHandlers.set(name, fn); },
    },
    keys: { get: (name) => savedKey(name) },
    jobs: {
      registerProvider: (provider) => {
        plugin.jobProviders.push(provider);
      },
    },
    inbox: {
      registerProvider: (provider) => {
        plugin.inboxProviders.push(provider);
      },
    },
    ambientPrompt: (fn) => {
      plugin.ambientPrompts.push(fn);
    },
  };
}

/**
 * A server entry that imports node:sqlite would run a second SQLite library inside
 * Lattice's process. POSIX locks belong to the process, so when that library releases
 * its locks on session-info.db, the server's better-sqlite3 locks on the WAL index go
 * too; the next reader truncates the -shm the server has mapped and the server dies
 * with SIGBUS (seen with a plugin in Dec 2026). Plugins read the store from a child
 * process instead.
 */
export function importsNodeSqlite(source: string): boolean {
  return /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["']node:sqlite["']/.test(source);
}

const NODE_SQLITE_REFUSAL = (entry: string) =>
  `Its server entry ${entry} imports node:sqlite. A second SQLite library in Lattice's process drops the server's locks on session-info.db and crashes it; read the database from a child process instead.`;

async function loadOne(name: string): Promise<LoadedPlugin> {
  const plugin: LoadedPlugin = {
    info: { name, id: null, version: null, status: 'failed', web: false, css: false },
    dir: '',
    manifest: null,
    router: Router(),
    commands: new Map(),
    confirmHandlers: new Map(),
    jobProviders: [],
    inboxProviders: [],
    ambientPrompts: [],
    skills: [],
    stoppers: [],
  };
  try {
    const installed = packageDir(name);
    if (!fs.existsSync(installed)) throw new Error(`Not installed: ${installed} does not exist.`);
    plugin.dir = fs.realpathSync(installed);
    const { manifest, version } = readManifest(plugin.dir);
    if (plugins.has(manifest.id)) throw new Error(`Another plugin already has the id "${manifest.id}".`);
    plugin.manifest = manifest;
    plugin.info = { ...plugin.info, id: manifest.id, version, web: Boolean(manifest.web), css: Boolean(manifest.css) };
    fs.mkdirSync(pluginDataDir(manifest.id), { recursive: true });
    if (manifest.server) {
      const serverEntry = path.resolve(plugin.dir, manifest.server);
      if (importsNodeSqlite(fs.readFileSync(serverEntry, 'utf-8'))) throw new Error(NODE_SQLITE_REFUSAL(manifest.server));
      const mod = await import(pathToFileURL(serverEntry).href) as { default?: unknown };
      if (typeof mod.default !== 'function') throw new Error(`Its server entry ${manifest.server} has no default export function.`);
      await (mod.default as (host: LatticePluginHost) => unknown)(makeHost(plugin, manifest.id));
    }
    plugin.info.status = 'loaded';
    logger.info('Plugin loaded', { name, id: manifest.id, version });
  } catch (error) {
    plugin.info.error = error instanceof Error ? error.message : String(error);
    logger.error('Plugin failed to load; Lattice carries on without it', { name, error: plugin.info.error });
  }
  return plugin;
}

/** Loads every plugin config.json names, in order. Called once, before routes are registered. */
export async function loadPlugins(names: readonly string[] | undefined): Promise<void> {
  listed = [];
  for (const name of names ?? []) {
    const plugin = await loadOne(name);
    listed.push(plugin.info);
    if (plugin.info.status === 'loaded' && plugin.manifest) plugins.set(plugin.manifest.id, plugin);
  }
}

export function listPlugins(): PluginInfo[] {
  return listed;
}

/** A plugin as Settings shows it: installed or not, named in config.json or not, running or not. */
export interface PluginCatalogEntry {
  /** The package name, as config.json names it. */
  name: string;
  id: string | null;
  version: string | null;
  description: string | null;
  /** In `<config dir>/plugins/node_modules` with a valid `lattice` field. */
  installed: boolean;
  /** Named in config.json's `plugins` now. */
  enabled: boolean;
  /** Running in this server process; config.json changes take effect on restart. */
  loaded: boolean;
  error?: string;
}

/** The packages `<config dir>/plugins/package.json` depends on; npm installs plugins there. */
function installedPackageNames(): string[] {
  const file = path.join(pluginsDir(), 'package.json');
  if (!fs.existsSync(file)) return [];
  try {
    const pkg = parseJson(fs.readFileSync(file, 'utf-8')) as { dependencies?: Record<string, unknown> };
    return Object.keys(pkg.dependencies ?? {});
  } catch (error) {
    logger.warn('Could not read the plugins package.json', { file, error: error instanceof Error ? error.message : String(error) });
    return [];
  }
}

/**
 * Every plugin Settings can turn on or off: each installed Lattice plugin and
 * each package config.json names, installed or not, so a broken entry shows
 * its error and can be turned off. Installed packages without a `lattice`
 * field are not plugins and are left out. Sorted by name, so turning one on
 * or off never moves the rows.
 */
export function pluginCatalog(enabledNames: readonly string[] | undefined): PluginCatalogEntry[] {
  const enabled = new Set(enabledNames ?? []);
  const atStartup = new Map(listed.map((info) => [info.name, info]));
  const names = new Set([...installedPackageNames(), ...enabled, ...atStartup.keys()]);
  const entries: PluginCatalogEntry[] = [];
  for (const name of names) {
    const started = atStartup.get(name);
    const entry: PluginCatalogEntry = {
      name,
      id: started?.id ?? null,
      version: started?.version ?? null,
      description: null,
      installed: false,
      enabled: enabled.has(name),
      loaded: started?.status === 'loaded',
    };
    try {
      const dir = packageDir(name);
      if (!fs.existsSync(dir)) throw new Error(`Not installed: ${dir} does not exist.`);
      const { manifest, version, description } = readManifest(fs.realpathSync(dir));
      Object.assign(entry, { id: manifest.id, version, description, installed: true });
    } catch (error) {
      // Only what config names, or what failed at startup, is shown broken; other packages are not plugins.
      if (!entry.enabled && !started) continue;
      entry.error = started?.error ?? (error instanceof Error ? error.message : String(error));
    }
    if (started?.error) entry.error = started.error;
    entries.push(entry);
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * config.json's `plugins` with one plugin turned on or off, in the saved
 * order. Only an installed Lattice plugin can be turned on; anything can be
 * turned off.
 */
export function withPluginEnabled(current: readonly string[] | undefined, name: string, on: boolean): string[] {
  const names = [...new Set(current ?? [])];
  if (!on) return names.filter((n) => n !== name);
  if (names.includes(name)) return names;
  const entry = pluginCatalog(names).find((e) => e.name === name);
  if (!entry?.installed) throw new Error(`${name} is not an installed Lattice plugin.`);
  return [...names, name];
}

export function getPlugin(id: string): LoadedPlugin | undefined {
  return plugins.get(id);
}

/** The file a plugin's web entry or stylesheet names, or null. */
export function pluginAsset(id: string, kind: 'web' | 'css'): string | null {
  const plugin = plugins.get(id);
  const entry = plugin?.manifest?.[kind];
  return plugin && entry ? path.resolve(plugin.dir, entry) : null;
}

/** The skills loaded plugins give sessions, in load order. */
export function pluginSkills(): PluginSkill[] {
  return [...plugins.values()].flatMap((plugin) => plugin.skills);
}

export function pluginConfirmHandler(id: string, name: string): ConfirmHandler | undefined {
  return plugins.get(id)?.confirmHandlers.get(name);
}

/** All job providers registered by loaded plugins, in load order. */
export function pluginJobProviders(): LatticeJobProvider[] {
  return [...plugins.values()].flatMap((plugin) => plugin.jobProviders);
}

/** All Inbox providers registered by loaded plugins, paired with their plugin id. */
export function pluginInboxProviders(): Array<{ pluginId: string; provider: LatticeInboxProvider }> {
  const out: Array<{ pluginId: string; provider: LatticeInboxProvider }> = [];
  for (const [pluginId, plugin] of plugins) {
    for (const provider of plugin.inboxProviders) out.push({ pluginId, provider });
  }
  return out;
}

/** First Inbox provider for a given plugin id, if loaded. */
export function findPluginInboxProvider(pluginId: string): LatticeInboxProvider | undefined {
  return plugins.get(pluginId)?.inboxProviders[0];
}

const MAX_AMBIENT_PROMPT_CHARS = 2400;

/** Ambient prompt blocks contributed by loaded plugins for new sessions. */
export function pluginAmbientPrompts(): string[] {
  const blocks: string[] = [];
  for (const [pluginId, plugin] of plugins) {
    for (const fn of plugin.ambientPrompts) {
      try {
        const raw = fn()?.trim();
        if (!raw) continue;
        blocks.push(raw.length > MAX_AMBIENT_PROMPT_CHARS ? `${raw.slice(0, MAX_AMBIENT_PROMPT_CHARS - 1)}…` : raw);
      } catch (error) {
        logger.warn('Plugin ambient prompt failed; skipping', { id: pluginId, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return blocks;
}

export async function stopPlugins(): Promise<void> {
  for (const plugin of plugins.values()) {
    for (const stop of plugin.stoppers) {
      try {
        await stop();
      } catch (error) {
        logger.warn('A plugin failed to stop cleanly', { id: plugin.manifest?.id, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  plugins.clear();
}
