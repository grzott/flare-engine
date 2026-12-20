// Hand-written types for `wait-for-registry.mjs`, which the root tsconfig does not compile.

export type RegistryPackage = { name: string; version: string };

export type RegistryFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export function missingReason(
  pkg: RegistryPackage,
  fetchFn: RegistryFetch,
): Promise<string | undefined>;

export function waitForRegistry(
  packages: readonly RegistryPackage[],
  options: {
    fetchFn: RegistryFetch;
    now: () => number;
    sleep: (ms: number) => Promise<void>;
    limitMs: number;
    everyMs: number;
    log?: (line: string) => void;
  },
): Promise<string[]>;
