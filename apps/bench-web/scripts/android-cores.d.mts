/** Cores that share one clock. */
export type CoreCluster = { readonly cpus: readonly number[]; readonly maxKhz: number };

/** One look at one thread. `atMs` is the phone's own clock. */
export type CoreReading = {
  readonly atMs: number;
  /** The clock cap of each cluster, in the order of the clusters. */
  readonly capsKhz: readonly number[];
  readonly thread: string;
  /** `Cpus_allowed_list`, such as `0-5`. */
  readonly allowed: string;
  /** CPU time the thread has used, in clock ticks. */
  readonly ticks: number;
};

/** When the page measured a row, by the phone's own clock. */
export type RowSpan = { readonly startedAt: number; readonly endedAt: number };

export type RowCores = {
  /** Every list of cores the page's main thread was allowed during the row, in order. */
  readonly allowed: readonly string[];
  /** Whether every fastest core was allowed all through the row. */
  readonly keptFastest: boolean;
  /** The median clock cap of the fastest cores during the row. */
  readonly fastCapMhz: number;
  /** The top clock of those cores. */
  readonly fastMaxMhz: number;
};

export function parseClusters(output: string): CoreCluster[];
export function parseCoreReadings(output: string): CoreReading[];
export function busiestThread(readings: readonly CoreReading[]): string | null;
export function isReady(reading: CoreReading, clusters: readonly CoreCluster[]): boolean;
export function coresPerRow(input: {
  readonly readings: readonly CoreReading[];
  readonly clusters: readonly CoreCluster[];
  readonly spans: readonly RowSpan[];
}): RowCores[];
