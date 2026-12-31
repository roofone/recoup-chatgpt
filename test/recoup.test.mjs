import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { recoupRecords } from '../records.mjs';
import { createDemoHttpServer } from '../server.mjs';

const employeeId = 'test-employee';
const endpoint = 'https://recoup.example.test/mcp';

function fakeRecoup(records, calls) {
  return async (url, init) => {
    assert.equal(url.href, endpoint);
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer synthetic');
    const message = JSON.parse(init.body);
    if (message.method === 'initialize') {
      return Response.json({ jsonrpc: '2.0', id: message.id, result: {
        protocolVersion: message.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'recoup-test', version: '1.0.0' },
      } });
    }
    if (message.method === 'notifications/initialized') return new Response(null, { status: 202 });
    assert.equal(message.method, 'tools/call');
    calls.push(message.params);
    return Response.json({ jsonrpc: '2.0', id: message.id, result: {
      content: [{ type: 'text', text: JSON.stringify(records) }],
    } });
  };
}

test('pins the upstream endpoint, calls the approved tool for one employee and strips extra fields', async () => {
  const calls = [];
  const fetchRequest = fakeRecoup([{
    employee: { id: employeeId, name: 'Internal employee name' },
    name: 'Example report', draft: false, stage: 'Paid',
    firstExpenseDate: null, lastExpenseDate: null, expenseCount: 1, concurNumber: 'internal',
  }], calls);
  const source = recoupRecords({ url: endpoint, key: 'synthetic', employeeId, fetchRequest });
  const result = await source.reports(new AbortController().signal);
  assert.deepEqual(calls.map(({ name, arguments: args }) => [name, args]), [['list_reports', { employeeId }]]);
  assert.equal(result[0].concurNumber, undefined);
  assert.equal(result[0].employee.name, undefined);
  assert.throws(() => recoupRecords({ url: 'http://example.test/mcp', key: 'synthetic', employeeId }), /HTTPS/);
});

test('rejects an unexpected employee before returning any records', async () => {
  const fetchRequest = fakeRecoup([{
    employee: { id: 'a-different-employee' },
    merchant: 'Outside scope', serviceDate: '2026-12-02', originalAmountMinor: 1234,
    originalCurrency: 'USD', expenseType: 'Rail', reviewed: false, report: null,
  }], []);
  const source = recoupRecords({ url: endpoint, key: 'synthetic', employeeId, fetchRequest });
  await assert.rejects(source.expenses(new AbortController().signal), /Unexpected employee/);
});

test('stdio filters synthetic report stages and unreviewed expenses', async (t) => {
  const client = new Client({ name: 'recoup-check', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['server.mjs', '--stdio'] }));
  const reports = await client.callTool({ name: 'list_recoup_reports', arguments: { filter: 'awaiting_reimbursement', limit: 1 } });
  assert.equal(reports.structuredContent.demo, true);
  assert.equal(reports.structuredContent.totalMatches, 2);
  assert.deepEqual(reports.structuredContent.rows.map(({ stage }) => stage), ['Claimed']);
  const expenses = await client.callTool({
    name: 'list_recoup_expenses', arguments: { filter: 'unreviewed', from: '2026-12-02', to: '2026-12-02' },
  });
  assert.deepEqual(expenses.structuredContent.rows.map(({ amount }) => amount), ['GBP 19.00']);
  const badRange = await client.callTool({
    name: 'list_recoup_expenses', arguments: { from: '2026-12-02', to: '2026-12-01' },
  });
  assert.equal(badRange.isError, true);
});

test('HTTP exposes the keyless preview and MCP widget, with request and origin checks', async (t) => {
  const server = createDemoHttpServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = new URL('http://127.0.0.1:' + server.address().port);
  const mcp = new URL('/mcp', base);
  const client = new Client({ name: 'recoup-check', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(mcp));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name), ['list_recoup_reports', 'list_recoup_expenses']);
  assert.ok(tools.every(({ annotations }) => annotations.readOnlyHint));
  const widget = (await client.readResource({ uri: tools[0]._meta.ui.resourceUri })).contents[0];
  assert.equal(widget.mimeType, 'text/html;profile=mcp-app');
  assert.match(widget.text, /textContent/);
  const preview = await fetch(new URL('/preview', base));
  assert.match(preview.headers.get('content-security-policy'), /script-src 'sha256-/);
  assert.match(await preview.text(), /Sample training trip/);
  assert.equal((await fetch(mcp, { method: 'POST', headers: { Origin: 'https://example.test' }, body: '{}' })).status, 403);
  assert.equal((await fetch(mcp, { method: 'POST', body: ' '.repeat(16_385) })).status, 413);
});
