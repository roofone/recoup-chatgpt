import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { expenseView, recoupRecords, reportView, stages } from './records.mjs';
import { demoRecords } from './sample.mjs';

const widget = readFileSync(new URL('./widget.html', import.meta.url), 'utf8');
const uri = 'ui://recoup/review-v1.html';
const mimeType = 'text/html;profile=mcp-app';
const limit = z.number().int().min(1).max(20).default(10);
const toolMetadata = { ui: { resourceUri: uri } };
const annotations = { readOnlyHint: true, openWorldHint: false };
const demoReview = {
  kind: 'reports', demo: true,
  ...reportView(await demoRecords.reports(), 'all', 10),
};
const preview = widget.replace('</script>', () => '\nrender(' + JSON.stringify(demoReview).replace(/</g, '\\u003c') + ');\n</script>');
const previewScript = preview.match(/<script>([\s\S]*?)<\/script>/)[1];
const previewHash = createHash('sha256').update(previewScript).digest('base64');
const previewHeaders = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-" + previewHash + "'; frame-ancestors 'none'; base-uri 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const errorResult = (text) => ({ isError: true, content: [{ type: 'text', text }] });

function formatAmount(minor, currency) {
  const formatter = new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'code' });
  const digits = formatter.resolvedOptions().maximumFractionDigits;
  const magnitude = String(Math.abs(minor)).padStart(digits + 1, '0');
  const decimal = digits ? magnitude.slice(0, -digits) + '.' + magnitude.slice(-digits) : magnitude;
  return formatter.format((minor < 0 ? '-' : '') + decimal);
}

function result(kind, demo, { rows, totalMatches }, describe) {
  const head = (demo ? 'Synthetic demo. ' : '') + `Showing ${rows.length} of ${totalMatches} matching ${kind}.`;
  return {
    content: [{ type: 'text', text: [head, ...rows.map((row) => '- ' + describe(row))].join('\n') }],
    structuredContent: { kind, demo, totalMatches, rows },
  };
}

export function createRecoup({ records = demoRecords, demo = true } = {}) {
  const server = new McpServer({ name: 'recoup-chatgpt', version: '0.1.0' });
  server.registerResource('recoup-review', uri, { mimeType }, async () => ({
    contents: [{ uri, mimeType, text: widget }],
  }));
  server.registerTool('list_recoup_reports', {
    title: 'Review Recoup expense reports',
    description: 'Read the selected employee’s Recoup report stages. Use awaiting_reimbursement for claimed or approved reports that Recoup has not recorded as paid.',
    inputSchema: z.strictObject({
      filter: z.enum(['all', 'awaiting_reimbursement', ...stages]).default('all'),
      limit,
    }),
    annotations,
    _meta: toolMetadata,
  }, async (args, { signal }) => {
    try {
      const view = reportView(await records.reports(signal), args.filter, args.limit);
      return result('reports', demo, view, (row) =>
        [row.report, row.draft ? 'Draft' : row.stage, row.expenseCount + (row.expenseCount === 1 ? ' expense' : ' expenses'), row.lastExpenseDate].filter(Boolean).join(' · '));
    } catch {
      return errorResult('Recoup report status is unavailable.');
    }
  });
  server.registerTool('list_recoup_expenses', {
    title: 'Review Recoup expenses',
    description: 'Read the selected employee’s recorded expense dates, categories, amounts and review status. Use unfiled for expenses with no report, or unreviewed for expenses that still need review.',
    inputSchema: z.strictObject({
      filter: z.enum(['all', 'unfiled', 'unreviewed']).default('all'),
      from: z.iso.date().optional().describe('Inclusive first service date'),
      to: z.iso.date().optional().describe('Inclusive last service date'),
      limit,
    }),
    annotations,
    _meta: toolMetadata,
  }, async (args, { signal }) => {
    if (args.from && args.to && args.from > args.to) return errorResult('The first date must be on or before the last date.');
    try {
      const view = expenseView(await records.expenses(signal), args);
      const rows = view.rows.map(({ amountMinor, ...row }) => ({ ...row, amount: formatAmount(amountMinor, row.currency) }));
      return result('expenses', demo, { ...view, rows }, (row) =>
        [row.merchant, row.serviceDate, row.amount, row.reviewed ? 'Reviewed' : 'Needs review', row.onReport ? 'On a report' : 'No report'].join(' · '));
    } catch {
      return errorResult('Recoup expense details are unavailable.');
    }
  });
  return server;
}

export function createDemoHttpServer() {
  return createServer({ headersTimeout: 10_000, requestTimeout: 15_000, connectionsCheckingInterval: 1000 }, async (request, response) => {
    const port = request.socket.localPort;
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!hosts.includes(request.headers.host)
      || (request.headers.origin && !hosts.some((host) => request.headers.origin === 'http://' + host))) {
      response.writeHead(403).end();
      return;
    }
    if (request.url === '/preview' && (request.method === 'GET' || request.method === 'HEAD')) {
      response.writeHead(200, previewHeaders).end(request.method === 'HEAD' ? undefined : preview);
      return;
    }
    if (request.url !== '/mcp') {
      response.writeHead(404).end();
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405, { Allow: 'POST' }).end();
      return;
    }

    const chunks = [];
    let bytes = 0;
    let body;
    try {
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > 16_384) {
          response.writeHead(413, { Connection: 'close' }).end();
          return;
        }
        chunks.push(chunk);
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (Array.isArray(body)) {
      response.writeHead(400).end();
      return;
    }

    const app = createRecoup();
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    response.once('close', () => { void app.close(); });
    try {
      await app.connect(transport);
      await transport.handleRequest(request, response, body);
    } catch {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const url = process.env.RECOUP_MCP_URL?.trim();
  const key = process.env.RECOUP_MCP_KEY?.trim();
  const employeeId = process.env.RECOUP_EMPLOYEE_ID?.trim();
  if (process.argv[2] === '--stdio') {
    if ((url || key || employeeId) && !(url && key && employeeId)) {
      throw new Error('Set all three Recoup connection settings for live mode.');
    }
    const options = url ? { records: recoupRecords({ url, key, employeeId }), demo: false } : {};
    await createRecoup(options).connect(new StdioServerTransport());
  } else {
    if (url || key || employeeId) throw new Error('Recoup access requires --stdio. HTTP mode serves synthetic data only.');
    const port = Number(process.env.PORT || 8787);
    createDemoHttpServer().listen(port, '127.0.0.1', () => {
      console.log(`Recoup demo available at http://127.0.0.1:${port}/preview`);
    });
  }
}
