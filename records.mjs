import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';

export const stages = ['Incurred', 'Claimed', 'Approved', 'Paid'];
const employee = z.object({ id: z.string() });
const date = z.iso.date();
const field = z.string();
const report = z.object({
  employee,
  name: field,
  draft: z.boolean(),
  stage: z.enum(stages),
  firstExpenseDate: date.nullable(),
  lastExpenseDate: date.nullable(),
  expenseCount: z.number().int().nonnegative(),
});
const expense = z.object({
  employee,
  merchant: field,
  serviceDate: date,
  originalAmountMinor: z.number().int().safe(),
  originalCurrency: z.string().regex(/^[A-Z]{3}$/),
  expenseType: field,
  report: z.object({ id: field }).nullable(),
  reviewed: z.boolean(),
});

export function recoupRecords({ url, key, employeeId, fetchRequest = fetch }) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.pathname !== '/mcp' || endpoint.search
    || endpoint.hash || endpoint.username || endpoint.password) {
    throw new Error('RECOUP_MCP_URL must be an HTTPS /mcp endpoint without credentials or parameters.');
  }
  if (!employeeId || !key) throw new Error('A Recoup key and employee ID are required.');

  async function list(name, schema, signal) {
    const abort = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
    const client = new Client({ name: 'recoup-chatgpt', version: '0.1.0' });
    const transport = new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: 'Bearer ' + key }, redirect: 'error', signal: abort },
      fetch: (input, init) => {
        const requested = new URL(input instanceof Request ? input.url : input);
        if (requested.href !== endpoint.href) throw new Error('Unexpected Recoup endpoint');
        // Recoup uses stateless JSON POST. The SDK also checks for an optional SSE stream.
        if (init?.method !== 'POST') return Promise.resolve(new Response(null, { status: 405 }));
        return fetchRequest(requested, { ...init, redirect: 'error', signal: abort });
      },
    });
    try {
      await client.connect(transport);
      const result = await client.callTool({ name, arguments: { employeeId } }, undefined, { signal: abort });
      if (result.isError || result.content.length !== 1 || result.content[0].type !== 'text') {
        throw new Error('Recoup returned an unexpected result');
      }
      const rows = z.array(schema).max(15_000).parse(JSON.parse(result.content[0].text));
      if (rows.some((row) => row.employee.id !== employeeId)) throw new Error('Unexpected employee returned');
      return rows;
    } finally {
      await client.close();
    }
  }

  return {
    reports: (signal) => list('list_reports', report, signal),
    expenses: (signal) => list('list_expenses', expense, signal),
  };
}

export function reportView(records, filter, limit) {
  const filtered = records.filter(({ stage, draft }) => {
    if (filter === 'awaiting_reimbursement') return !draft && (stage === 'Claimed' || stage === 'Approved');
    return filter === 'all' || stage === filter;
  });
  filtered.sort((a, b) => (b.lastExpenseDate ?? '').localeCompare(a.lastExpenseDate ?? ''));
  return {
    totalMatches: filtered.length,
    rows: filtered.slice(0, limit).map((row) => ({
      report: row.name.slice(0, 120), stage: row.stage, draft: row.draft,
      firstExpenseDate: row.firstExpenseDate, lastExpenseDate: row.lastExpenseDate,
      expenseCount: row.expenseCount,
    })),
  };
}

export function expenseView(records, { filter, from, to, limit }) {
  const filtered = records.filter((item) => {
    if ((from && item.serviceDate < from) || (to && item.serviceDate > to)) return false;
    if (filter === 'unreviewed') return !item.reviewed;
    if (filter === 'unfiled') return item.report === null;
    return true;
  });
  filtered.sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));
  return {
    totalMatches: filtered.length,
    rows: filtered.slice(0, limit).map((item) => ({
      merchant: item.merchant.slice(0, 120), serviceDate: item.serviceDate,
      expenseType: item.expenseType.slice(0, 90), reviewed: item.reviewed,
      onReport: item.report !== null, amountMinor: item.originalAmountMinor, currency: item.originalCurrency,
    })),
  };
}
