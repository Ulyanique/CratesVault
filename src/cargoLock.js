export const isCratesIoCargoSource = source =>
  source === 'registry+https://github.com/rust-lang/crates.io-index' ||
  source === 'sparse+https://index.crates.io/';

/**
 * Count lockfile packages that CrateVault cannot include in a crates.io vendor ZIP.
 * Local/workspace root packages are excluded from the count unless another
 * locked package references them; referenced source-less packages are path deps.
 * @param {Array<{name?: unknown, version?: unknown, source?: unknown, dependencies?: unknown}>} packages
 */
export function countUnsupportedCargoLockPackages(packages) {
  if (!Array.isArray(packages)) return 0;
  const references = [];
  for (const pkg of packages) {
    if (!Array.isArray(pkg.dependencies)) continue;
    for (const dependency of pkg.dependencies) {
      if (typeof dependency !== 'string') continue;
      const match = /^([^\s]+)(?:\s+(\d[^\s]*))?(?:\s+\((.+)\))?$/.exec(dependency);
      if (match) references.push({ name: match[1], version: match[2], source: match[3] });
    }
  }

  const unsupportedSources = packages.filter(pkg =>
    typeof pkg.source === 'string' && !isCratesIoCargoSource(pkg.source)
  ).length;
  const referencedPathPackages = packages.filter(pkg =>
    typeof pkg.source !== 'string' &&
    typeof pkg.name === 'string' &&
    typeof pkg.version === 'string' &&
    references.some(ref => ref.name === pkg.name && ref.source === undefined && (!ref.version || ref.version === pkg.version))
  ).length;

  return unsupportedSources + referencedPathPackages;
}
