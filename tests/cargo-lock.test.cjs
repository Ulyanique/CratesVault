const test = require('node:test');
const assert = require('node:assert/strict');

const helper = import('../src/cargoLock.js');

test('does not count the local workspace root, but counts referenced path packages', async () => {
  const { countUnsupportedCargoLockPackages } = await helper;
  const packages = [
    { name: 'workspace-root', version: '0.1.0', dependencies: ['local-util', 'serde 1.0.0 (registry+https://github.com/rust-lang/crates.io-index)'] },
    { name: 'local-util', version: '0.2.0' },
    { name: 'serde', version: '1.0.0' },
    { name: 'serde', version: '1.0.0', source: 'registry+https://github.com/rust-lang/crates.io-index', checksum: 'a'.repeat(64) }
  ];

  assert.equal(countUnsupportedCargoLockPackages(packages), 1);
});

test('counts Git and alternate-registry package sources as unsupported', async () => {
  const { countUnsupportedCargoLockPackages } = await helper;
  const packages = [
    { name: 'git-lib', version: '1.0.0', source: 'git+https://example.org/lib#abc123' },
    { name: 'other-registry-lib', version: '2.0.0', source: 'registry+https://example.org/index' },
    { name: 'crates-io-lookalike', version: '3.0.0', source: 'registry+https://github.com/rust-lang/crates.io-index-attacker' },
    { name: 'sparse-lookalike', version: '4.0.0', source: 'sparse+https://index.crates.io.attacker/' },
    { name: 'crates-io-lib', version: '5.0.0', source: 'sparse+https://index.crates.io/' }
  ];

  assert.equal(countUnsupportedCargoLockPackages(packages), 4);
});
