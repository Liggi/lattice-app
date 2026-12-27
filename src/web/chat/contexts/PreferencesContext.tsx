/* oxlint-disable react-doctor/no-cascading-set-state, react-doctor/no-giant-component, react-doctor/prefer-useReducer, react-doctor/no-render-in-render, react-doctor/no-effect-event-handler */
import React, { type JSX, createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../services/api';
import type { Preferences, Theme } from '../types';
import type { CoordinatorConfig, FeaturesConfig } from '@/types/config';
import { claudeEndpoints as endpointsIn, type ClaudeEndpoint } from '@/constants/claude-endpoint';

interface ServerConfig {
  host?: string;
  port?: number;
  defaultPermissionMode?: string;
  defaultModel?: string;
  defaultClaudeEffort?: string;
  defaultProvider?: 'claude' | 'codex' | 'antigravity' | 'inkling' | 'endpoint';
  defaultCodexModel?: string;
  defaultCodexEffort?: string;
  codexLevels?: import('@/constants/codex-models').CodexLevels;
  defaultAntigravityModel?: string;
  defaultEndpointModel?: string;
  defaultWorkingDirectory?: string;
  tailscaleIp?: string;
  /** The Tailscale CLI that answered: `tailscale`, or a full path when it is not on PATH. */
  tailscaleCli?: string;
  /** The `tailscale serve` command that leaves other served addresses alone, or the address when already served. */
  tailscaleServe?: { command: string | null; url: string | null };
  cwd?: string;
  /** An ambient watcher has written a scan on this machine. */
  ambientScan?: boolean;
}

export interface PreferencesContextType {
  preferences: Preferences | null;
  serverConfig: ServerConfig | null;
  /** The config's `coordinator` section, for the defaults a new coordinator starts on. */
  coordinatorConfig: CoordinatorConfig | null;
  /** Saved servers a Claude session can run on instead of Anthropic, picked by model. */
  claudeEndpoints: ClaudeEndpoint[];
  /** Takes a config the server returned, after Settings saves the endpoints. */
  setClaudeEndpointsFrom: (config: unknown) => void;
  theme: Theme;
  updatePreferences: (updates: Partial<Preferences>) => Promise<void>;
  setServerConfig: (config: ServerConfig | null) => void;
  isLoading: boolean;
  error: Error | null;
  /** Developer mode - shows prototypes, debug tools */
  devMode: boolean;
  /** The opt-in features (`features` in config.json); each is off until set. */
  features: FeaturesConfig;
  /** Takes a config the server returned, after Settings turns a feature on or off. */
  setFeaturesFrom: (config: { features?: FeaturesConfig }) => void;
}

const PreferencesContext = createContext<PreferencesContextType | undefined>(undefined);

// Dark mode only - no theme switching
const fixedTheme: Theme = {
  mode: 'dark',
  colorScheme: 'dark',
  toggle: () => {} // No-op
};

export function PreferencesProvider({ children }: { children: React.ReactNode }): JSX.Element {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [serverConfig, setServerConfig] = useState<ServerConfig | null>(null);
  const [coordinatorConfig, setCoordinatorConfig] = useState<CoordinatorConfig | null>(null);
  const [claudeEndpoints, setClaudeEndpoints] = useState<ClaudeEndpoint[]>([]);
  const [devMode, setDevMode] = useState(false);
  const [features, setFeatures] = useState<FeaturesConfig>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    const loadPreferences = async () => {
      try {
        setIsLoading(true);
        const config = await api.getConfig();
        setPreferences((config.interface as Preferences | undefined) ?? null);
        setServerConfig((config.server as ServerConfig | undefined) ?? null);
        setCoordinatorConfig(config.coordinator ?? null);
        setClaudeEndpoints(endpointsIn(config));
        setDevMode(config.interface?.devMode === true);
        setFeatures(config.features ?? {});
      } catch (err) {
        setError(err instanceof Error ? err : new Error('Failed to load preferences'));
      } finally {
        setIsLoading(false);
      }
    };

    void loadPreferences();
  }, []);

  const updatePreferences = useCallback(async (updates: Partial<Preferences>) => {
    try {
      const updatedConfig = await api.updateConfig({ interface: updates });
      setPreferences((updatedConfig.interface as Preferences | undefined) ?? null);
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to update preferences'));
      throw err;
    }
  }, []);

  const setClaudeEndpointsFrom = useCallback((config: unknown) => {
    setClaudeEndpoints(endpointsIn(config));
  }, []);

  const setFeaturesFrom = useCallback((config: { features?: FeaturesConfig }) => {
    setFeatures(config.features ?? {});
  }, []);

  const handleSetServerConfig = useCallback((config: ServerConfig | null) => {
    setServerConfig(config);
  }, []);

  const contextValue = useMemo<PreferencesContextType>(() => ({
    preferences,
    serverConfig,
    coordinatorConfig,
    claudeEndpoints,
    setClaudeEndpointsFrom,
    theme: fixedTheme,
    updatePreferences,
    setServerConfig: handleSetServerConfig,
    isLoading,
    error,
    devMode,
    features,
    setFeaturesFrom,
  }), [
    preferences,
    serverConfig,
    coordinatorConfig,
    claudeEndpoints,
    setClaudeEndpointsFrom,
    updatePreferences,
    handleSetServerConfig,
    isLoading,
    error,
    devMode,
    features,
    setFeaturesFrom,
  ]);

  return (
    <PreferencesContext.Provider value={contextValue}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferencesContext(): PreferencesContextType {
  const context = useContext(PreferencesContext);
  if (!context) {
    throw new Error('usePreferencesContext must be used within a PreferencesProvider');
  }
  return context;
}

/**
 * Whether an opt-in feature is on. False until the config has loaded, and
 * outside a PreferencesProvider (isolated component tests), so a feature never
 * shows before the config says it may.
 */
export function useFeatureOn(feature: keyof FeaturesConfig): boolean {
  return useContext(PreferencesContext)?.features[feature] === true;
}
