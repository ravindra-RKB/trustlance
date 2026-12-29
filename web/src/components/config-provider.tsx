"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { type Api, createApi } from "@/lib/api";
import type { AppConfig } from "@/lib/config";

const ConfigContext = createContext<{ config: AppConfig; api: Api } | null>(null);

export function ConfigProvider({ config, children }: { config: AppConfig; children: ReactNode }) {
  const value = useMemo(() => ({ config, api: createApi(config.indexerUrl) }), [config]);
  return <ConfigContext value={value}>{children}</ConfigContext>;
}

export function useConfigAndApi() {
  const value = useContext(ConfigContext);
  if (!value) throw new Error("ConfigProvider is missing");
  return value;
}

export const useAppConfig = () => useConfigAndApi().config;
export const useApi = () => useConfigAndApi().api;
