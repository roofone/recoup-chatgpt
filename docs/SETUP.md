# Run Recoup for ChatGPT

Use Node.js 22.18 or newer.

```sh
npm ci
npm test
npm start
```

Open the [keyless result-card preview](http://127.0.0.1:8787/preview). To test the tools, connect an MCP client or MCP Inspector to `http://127.0.0.1:8787/mcp`. The loopback HTTP server only serves synthetic data.

- Call `list_recoup_reports` with `{"filter":"awaiting_reimbursement"}` to see sample reports marked Claimed or Approved in Recoup.
- Call `list_recoup_expenses` with `{"filter":"unreviewed"}` to see sample expenses that need review. Use `unfiled` for expenses with no report. Optional dates filter by service date.

The review is based on Recoup’s last recorded status. Confirm payment in the original workflow when it matters. Each tool returns up to 20 records and an overall match count. Original expense amounts keep their currency. The plugin reports the individual amounts and does not calculate reimbursement totals.

## Connect a private Recoup test instance later

1. Create a separate Recoup test instance and employee with synthetic or approved test records. Get the employee’s ID from that instance. Create a dedicated MCP key in the test employee’s Recoup settings.
2. Copy `.env.example` to `.env` and fill in the test instance’s HTTPS `/mcp` URL, the key, and that employee ID.
3. Configure a private MCP client to launch:

   ```sh
   node --env-file=/path/to/recoup-chatgpt/.env /path/to/recoup-chatgpt/server.mjs --stdio
   ```

If your ChatGPT workspace supports [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels), point it at the stdio command and restrict use to the employee or team authorized to see the records. Follow [Connect and test your plugin](https://developers.openai.com/plugins/deploy/connect-chatgpt) for the account-side setup. The HTTP demo does not accept a live Recoup configuration.

The companion only calls Recoup’s `list_reports` and `list_expenses` tools. The employee ID comes from local configuration, and the adapter rejects the response if a row belongs to another employee. It strips receipt details, descriptions, internal IDs and Concur report numbers before returning results. A Recoup MCP key can have broader permissions on the original server, so keep it restricted to a dedicated test account and out of chat or GitHub.

Live results are sent to the connected MCP client and may become part of a ChatGPT conversation. The companion keeps no ledger, receipts, or logs of returned records. Email access, receipt extraction and expense submission remain in the original Recoup workflow.

## Checks

`npm test` covers employee scoping, the upstream call allowlist, date and status filters, and the MCP transports. The upstream tests use mock replies. `npm audit --omit=dev` checks the locked dependencies for published advisories.
