import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Scratchpad } from './scratchpad.ts';

test('warns after repeated identical tool calls', () => {
  const pad = new Scratchpad('revenue trend', {
    dir: mkdtempSync(join(tmpdir(), 'brief-pad-')),
    maxCallsPerTool: 4,
    now: () => new Date('2026-06-01T00:00:00Z'),
  });
  assert.equal(pad.formatUsageWarning(), null);
  pad.addToolResult('get_financials', { ticker: 'AAPL' }, '{"rows":1}');
  pad.addToolResult('get_financials', { ticker: 'AAPL' }, '{"rows":1}');
  const warning = pad.formatUsageWarning();
  assert.match(warning ?? '', /same arguments/);
  const lines = readFileSync(pad.filepath, 'utf8').trim().split('\n');
  assert.equal(JSON.parse(lines[0]!).type, 'init');
  assert.equal(JSON.parse(lines[1]!).result.rows, 1);
});
