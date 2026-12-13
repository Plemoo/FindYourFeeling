// Exercise the actual consumers of the pinned glob/minimatch overrides.
// Resolve from each parent, not a hoisted dependency or a pnpm store path.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

function from(...parents) {
  return parents.reduce((load, name) => createRequire(load.resolve(name)), require);
}

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'fyf-matching-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  for (const file of ['src/main.js', 'src/nested/view.ts', 'src/.hidden.js',
    'src/docs.md', 'src/generated/omit.js', 'src/generated/keep.js',
    'src/node_modules/dependency/index.js', 'other/ignored.js']) {
    const target = path.join(cwd, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, '');
  }
  return cwd;
}

const sorted = files => files.map(file => file.replaceAll('\\', '/')).sort();
const expected = ['src/.hidden.js', 'src/main.js', 'src/nested/view.ts'];

for (const [label, parents] of [
  ['React Native', ['@react-native/jest-preset', 'babel-jest']],
  ['Jest', ['jest', '@jest/core', '@jest/transform']],
]) {
  test(`${label} coverage: sync and async discovery respect exclusions`, async t => {
    const TestExclude = from(...parents, 'babel-plugin-istanbul')('test-exclude');
    const cwd = fixture(t);
    for (const restore of [false, true]) {
      const exclude = ['src/generated/**'];
      if (restore) exclude.push('!src/generated/keep.js');
      const filter = new TestExclude({ cwd, include: ['src/**'], exclude, extension: ['.js', '.ts'] });
      const wanted = restore ? [...expected, 'src/generated/keep.js'].sort() : expected;
      assert.deepEqual(sorted(filter.globSync()), wanted);
      assert.deepEqual(sorted(await filter.glob()), wanted);
      assert.equal(filter.shouldInstrument(path.resolve(cwd, '../outside.js')), false);
    }
  });
}

test('Jest config, runtime and reporters can expand file patterns', t => {
  const cwd = fixture(t);
  for (const parent of ['jest-config', 'jest-runtime', '@jest/reporters']) {
    const { glob } = from('jest', '@jest/core', parent)('glob');
    const files = glob.sync('src/**/*.{js,ts}', {
      cwd, dot: true, nodir: true, ignore: ['**/node_modules/**', 'src/generated/**'],
    });
    assert.deepEqual(sorted(files), expected, parent);
  }
});

test('Expo Fingerprint applies ignore patterns and negations in order', () => {
  const { isIgnoredPath } = from('expo')('@expo/fingerprint/build/utils/Path');
  const patterns = ['**/generated/**', '!src/generated/keep.js'];
  assert.equal(isIgnoredPath('src/generated/omit.js', patterns), true);
  assert.equal(isIgnoredPath('src/generated/keep.js', patterns), false);
  assert.equal(isIgnoredPath('src/main.js', patterns), false);
});
