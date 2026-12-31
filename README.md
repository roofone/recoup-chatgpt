# Recoup Review

![JavaScript and Node.js](https://img.shields.io/badge/JavaScript-Node.js-blue)
![ChatGPT MCP](https://img.shields.io/badge/ChatGPT-MCP-412991)
![Recoup](https://img.shields.io/badge/Data-Recoup-2b5dba)

**Find every work expense, claim it, and check that it was paid back.**

Recoup is a web app that turns a sentence like "my Chicago trip, Dec 7 to 10" into a draft expense
report. An AI agent searches email for the receipts, a model reads them, and a browser agent enters
the approved ones in SAP Concur. Ordinary code keeps the record, applies the rules and limits what
each agent can touch.

Expense reports fail quietly: a receipt stays in an inbox, a month of WiFi is never claimed, a report
sits unpaid and nobody notices. Recoup follows each expense from the day it is spent to the day it is
reimbursed.

![Recoup's home page: a box to describe a trip, then a list of findings such as a possible duplicate, an unpaid report and an unclaimed expense](docs/images/worth-a-look.png)

*One box to start from, and a list of what needs attention. The names and amounts in the screenshots are made up.*

I built Recoup to learn first-hand what changes when AI agents do real work. The web app follows work expenses from receipts to reimbursement. This edition brings the review step into ChatGPT.

[Recoup in ChatGPT](#recoup-in-chatgpt) · [A small transformation](#a-small-transformation) · [What the original app does](#what-the-original-recoup-does) ·
[How it uses AI](#how-it-uses-ai) · [How it works](#how-it-works) · [Where it fails](#where-the-original-app-can-fail) ·
[What I learned](#what-i-learned)

## Recoup in ChatGPT

Ask which reports are awaiting reimbursement, which expenses still need review, or which expenses
have yet to be added to a report. ChatGPT shows the records in a read-only review card. It uses
Recoup’s recorded status, so a payment can take time to appear after Concur updates it.

![Recoup’s ChatGPT review card showing the stages of four fictional expense reports](docs/images/chatgpt-review.png)

*Local preview of the ChatGPT result card using synthetic data.*

The [local demo](docs/SETUP.md) runs without accounts or keys. A private connection to a separate
Recoup test instance can supply records from one configured employee. Receipt intake, Gmail and
Concur stay with the original web app.

## A small transformation

An expense report is a small process, but changing it raises the same questions as changing a large one.

| Question | Answer here |
| --- | --- |
| What outcome matters? | Every work expense is claimed and paid back. Filling in forms faster is only a means to that |
| What changes first? | The riskiest step. Entering a claim in Concur was tried before the rest was built |
| What does the person stop doing? | Hunting for receipts, retyping them, and remembering what is still owed |
| What does the person keep? | Confirming each expense, signing in, and submitting the claim |
| How will we know it worked? | Track eligible expenses found, claims submitted, reimbursements paid, and days from spending to submission |

### Pilot and projected benefit

I’m piloting the Recoup web app with users to see how much eligible work spending it can recover.
My starting assumption is **$150 per participating employee per month** in eligible expenses that
would otherwise go unclaimed. That works out to **$1,800 per employee per year**, or **$180,000 a
year in employee reimbursements across 100 participating employees**.

I’ll test that projection by tracking which expenses Recoup finds, which employees submit, and
which actually get paid. I’ll also measure how long it takes to review and submit claims.

## What the original Recoup does

**Receipts find their way in**

- Describe a trip or a month in plain words. An agent searches Gmail, starting 90 days early to catch
  flights booked in advance, and builds the draft report and the trip's stops.
- Or upload a file, or forward an email to a private address.
- One hotel bill becomes separate room, tax and dinner expenses. A receipt already in the app isn't
  added twice.

**Claims get entered for you**

- Press **Claim in Concur** and a browser agent creates the report in your own signed-in Chrome, with
  receipts attached and the daily travel allowance filled in.
- It leaves the report unsubmitted. You check it and submit it.

**Nothing slips through**

- Each expense moves through Incurred, Claimed, Approved and Paid, using status read back from Concur.
- Recoup flags unclaimed expenses, reports still unpaid after 30 days, short payments, likely duplicates,
  missing months of a recurring bill, and trips with no hotel or allowance.
- Card charges are matched to expenses, so a work charge with no receipt still shows up.

![A draft report: two emails waiting for a decision, each with the reason it's unsure, above five expenses marked Reviewed or Unreviewed](docs/images/draft-report.png)

*When the agent isn't sure a receipt belongs, it says why and leaves the decision to you.*

## How it uses AI

AI does the parts that need judgment. Each job is narrow, and each has a check or a limit around it.

| The model's job | What keeps it honest |
| --- | --- |
| [Route a request typed in plain words](https://github.com/roofone/expenses-hub/blob/main/src/core/request-router.ts) | The answer must fit a schema with five possible actions. The plan is shown before anything happens, and one action is to ask a question |
| [Read a receipt](https://github.com/roofone/expenses-hub/blob/main/src/core/extraction.ts) | The answer follows a schema and must use one of Concur's own expense types. Every expense starts as Unreviewed and can't be claimed until a person confirms it |
| [Search email for receipts](https://github.com/roofone/expenses-hub/blob/main/src/runner/server-intake.ts) | Gmail access is read-only. The agent has no tool to send, delete, open a web page or reach Concur. Unsure finds go to a **To confirm** list with a reason |
| [Enter a claim in Concur](https://github.com/roofone/expenses-hub/blob/main/.claude/skills/claim/SKILL.md) | It gets only reviewed expenses, is told to read every field back after setting it, and stops when Concur asks for a sign-in. It is told never to submit |

Four choices run through all of it:

- **The server decides whose data it is.** The email agent's tools are tied to the person who started
  the search. No tool accepts a user ID, so an email that says "add this to someone else's report"
  has nothing to act on. [A test](https://github.com/roofone/expenses-hub/blob/main/src/runner/server-intake.test.ts) covers this.
- **Spending has a ceiling.** By default an email search stops at 60 steps, 20 minutes or about $3,
  with daily and monthly limits per person.
- **One procedure, two places to run it.** The email search is written once as a plain-language skill.
  The hosted agent and the version on a laptop both follow that file.
- **People keep the decisions that matter.** Confirming an expense, signing in and submitting a claim
  stay with the person.

The original Recoup currently runs on Anthropic's Claude models. Receipt reading and request routing each sit behind
a small function type, so another provider could be added there. The email agent's tool loop and the
browser agent would take more work. No other provider has been tried yet.

## How it works

```mermaid
flowchart LR
    P["You"] <--> W["Recoup web app<br/>rules, record, limits"]
    M["Gmail<br/>read-only"] --> A["Email agent"]
    A -->|"receipts and<br/>unsure finds"| W
    W <-->|"file in,<br/>structured data out"| X["Receipt reader"]
    W --> S[("SQLite and<br/>receipt files")]
    W <-->|"MCP tools<br/>over OAuth"| R["Browser agent<br/>on your computer"]
    R <-->|"your signed-in<br/>Chrome"| C["SAP Concur"]
```

A TypeScript and Next.js app runs on one small server. Every rule sits in one core library, and both the
website and the agents' MCP tools go through it. The parts that took the most care:

- **Working without an API.** Concur's API isn't open to individual employees, so the agent works through
  the browser. That stays on the person's own computer, where they are already signed in. Recoup never
  holds a Concur password.
- **Treating email as untrusted.** Receipts come from strangers. The [design](https://github.com/roofone/expenses-hub/blob/main/docs/hosted-design.md) was checked against the
  OWASP Top 10 and its list for LLM applications before the app went online, and the agent's tools are limited
  to match.
- **Failing closed.** Sign-in is checked at the edge and again by the app on every request. If the
  sign-in settings are missing, the app refuses everyone.

## Where the original app can fail

These are the weak points I know of.

- "Never submit" is an instruction to the browser agent. Code limits its other tools, but nothing in code
  blocks that one click.
- Concur claims need the person's Mac to be on, with Chrome signed in.
- A change to Concur's screens can break a claim run.
- Google makes the Gmail connection lapse every seven days while the app is unverified.
- Receipt reading has no scored accuracy benchmark yet. The safeguard is human review.

## What I learned

- **Test the riskiest step first.** Before building the claim feature, two trial runs in Concur tested
  whether an agent could create a report, add an expense, set up a travel allowance and upload a receipt.
- **Agents need read-back, not just instructions.** In those trials a list moved under a click and a date
  kept its old value. The procedure now checks each field after setting it.
- **Limit the tools, not only the prompt.** A missing tool is a firmer boundary than a sentence telling
  the model not to do something.
- **Design for "not sure".** A short list with reasons is quicker to clear than a report full of guesses.

## How it was built

The first version went from a written spec to a live app in under two weeks in December 2026. I set the
goals, made the product and risk decisions, and tested it. I used AI to implement the workflow. The
original write-up recorded 188 tests that use scripted answers in place of model calls.

[InkBridge Notes](https://github.com/roofone/inkbridge-notes) is a companion for handwritten notes
synced to Notion. In the original InkBridge workflow, the model judges, code checks, and a person can
step in.

The companion’s [MCP server](server.mjs) returns an inline review card.
The [Recoup adapter](records.mjs) calls the original app’s two list tools, scopes the results
to one employee and projects the fields used in the card.

## Run it

The [setup guide](docs/SETUP.md) covers the local demo, the private test-instance connection,
and the tests. This edition is a local prototype.

## License

The ChatGPT companion is licensed under [Apache License 2.0](LICENSE). See [NOTICE](NOTICE)
for attribution. The [original Recoup web app](https://github.com/roofone/expenses-hub) lives in
its own repository.
