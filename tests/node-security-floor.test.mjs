import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineRange, supported, validate } from '../scripts/check-node-security-floor.mjs';

const engines = {
  'package.json': engineRange,
  'package-lock.json': engineRange,
  'src/package.json': engineRange,
  'src/package-lock.json': engineRange,
};

test('fixed supported lines pass; vulnerable, unsupported and prerelease versions fail', () => {
  for (const version of ['22.24.0', '24.24.0', '26.15.0', '26.15.1']) assert.equal(supported(version), true);
  for (const version of ['22.23.5', '24.23.0', '26.14.0', '26.13.1', '20.20.2', '26.15.1-rc.1', '26.015.1']) {
    assert.equal(supported(version), false);
  }
});

test('selector, active runtime, and each manifest and lock must satisfy the policy', () => {
  assert.deepEqual(validate({ selected: '26.15.1', active: '22.24.0', engines }), []);
  assert.notDeepEqual(validate({ selected: '26.14.0', active: '26.15.1', engines }), []);
  assert.notDeepEqual(validate({ selected: '26.15.1', active: '26.14.0', engines }), []);
  for (const name of Object.keys(engines)) {
    assert.notDeepEqual(validate({ selected: '26.15.1', active: '26.15.1', engines: { ...engines, [name]: '>=22.24.0' } }), []);
  }
});
