# Marketing Mojito Assignment – AI Conversation Record

## 1. Purpose

This document records selected conversations between me and ChatGPT while working on the Software Developer Internship assignment for Marketing Mojito.

It covers the investigation of six reported issues, debugging discussions, code changes, regression testing, and final verification.

**Transparency note:** This document is an English-translated and organized record of selected conversations. It is not an unedited or verbatim transcript of the original chats. Some sections are summarized for readability.

## 2. My Contribution

During the assignment, I participated in the development and debugging process by:

- Setting up and running the project locally.
- Inspecting application code, database tables, and migration files.
- Sharing relevant code snippets and terminal outputs during debugging.
- Running tests and reporting failures for investigation.
- Applying suggested code changes and updating regression tests.
- Running the final test suite to verify the changes.

I used ChatGPT as an AI-assisted debugging and learning tool. It provided explanations, debugging suggestions, and code examples. I applied the suggested changes and verified the results in my local project.

## 3. Selected Conversation Record

### Part 1 – Database Structure and Notes Migration

**User contribution:**

Shared the SQL definitions for the `users`, `leads`, and `outbox` tables, followed by the `notes` table definition and the migration that introduced the new `content` column.

**ChatGPT assistance:**

Explained the purpose of the database tables and reviewed the notes migration.

The migration contained this statement:

```sql
UPDATE notes SET content = body WHERE content IS NOT NULL;
```

The condition was incorrect because existing rows receive NULL values in a newly added column.

The suggested correction was:

```sql
UPDATE notes
SET content = body
WHERE content IS NULL;
```

The next step was to inspect the migration files and verify how the migration was applied.

### Part 2 – Investigating the Daily Digest

**User contribution:**

Shared the existing `server/lib/digest.js` implementation and the mailer code.

**ChatGPT assistance:**

Explained how the digest calculates the date range and how the mailer stores outgoing messages in the `outbox` table.

Suggested testing the actual digest output instead of checking only the date boundaries.

The investigation focused on verifying whether morning and late-night leads appeared in the summary email.

### Part 3 – Reproducing and Fixing the Timezone Issue

**User contribution:**

Shared the laptop timezone information and ran the test suite under UTC using PowerShell:

```powershell
$env:TZ="UTC"
npm test
```

Shared the failing test output, including the difference between the actual and expected start timestamps.

**ChatGPT assistance:**

Identified that the start boundary was being created without an explicit timezone.

The original code was:

```js
const start = new Date(`${ymd}T00:00:00`);
```

The suggested correction was:

```js
const start = new Date(`${ymd}T00:00:00+05:30`);
```

This made the start boundary explicitly use Indian Standard Time.

**Verification:**

The user ran the tests again under UTC and shared the output showing 8 tests passed and 0 failures.

### Part 4 – Reviewing Application Code and Tests

**User contribution:**

Asked for a complete review of the digest implementation, shared existing test code, and reported a test startup failure.

**ChatGPT assistance:**

Provided a revised digest implementation using explicit IST boundaries and explained the purpose of the integration test.

The discussion also covered:
- Testing the daily digest through the API.
- Checking the generated email in the outbox.
- Keeping the relevant imports in the test file.
- Investigating a test failure using the detailed Node.js test reporter.

The user was asked to provide the exact error output rather than changing code based on assumptions.

### Part 5 – Updating the Application and Debugging the Leads API

**User contribution:**

Requested the complete updated `server/app.js` code, ran the tests, shared the results, and provided the failing leads-list test output.

**ChatGPT assistance:**

Provided code suggestions for:
- Calculating dashboard statistics from the database.
- Retrieving leads with owner names and note counts.
- Reviewing the leads-list regression test.

A SQL syntax error was reported:

```text
Error: near "FROM": syntax error
Error code: ERR_SQLITE_ERROR
```

The next step was to inspect the relevant section of `test/leads.test.js` before changing the test.

### Part 6 – Fixing the Leads List Regression Test

**User contribution:**

Shared the leads-list test code.

**Chat