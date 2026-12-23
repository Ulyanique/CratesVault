export function isCratesIoCargoSource(source: unknown): boolean;

export function countUnsupportedCargoLockPackages(
  packages: Array<{
    name?: unknown;
    version?: unknown;
    source?: unknown;
    dependencies?: unknown;
  }>
): number;
