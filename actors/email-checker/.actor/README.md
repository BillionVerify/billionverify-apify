# Email Checker by BillionVerify

Verify one email or millions. **Email Checker by BillionVerify** checks every address with live SMTP and mailbox-provider checks and tells you whether it is **valid, invalid, catch-all, disposable, role-based or risky**, with a quality score from 0 to 1. Feed it a pasted list, the output of any scraper on Apify, or a CSV, XLSX or Google Sheet, and get a clean list you can safely send to.

You don't need any other account or API key: everything runs and is billed on Apify. You pay only for emails that get a definitive result. **Unknown results are free.**

## What can this Email Verifier do?

- ✅ **Bulk email verification**: emails are verified in parallel batches of 50 and de-duplicated automatically.
- 🔗 **Chain it after any scraper**: pick the dataset of a Google Maps, LinkedIn, Apollo or leads scraper run and verify the emails in it. The original row is kept with each result, so you can join the verdict back to your leads.
- 📄 **Verify files**: CSV, TSV, TXT and XLSX files from any public link, and Google Sheets shared as "Anyone with the link can view". The email column is detected automatically.
- 🎯 **Detailed verdicts**: deliverability, catch-all domains, disposable (temporary) providers, role accounts (info@, sales@), free providers (Gmail, Outlook), MX records and domain typo suggestions ("gmial.com" → "gmail.com").
- 💸 **Fair pricing**: unknown results and addresses with invalid syntax are never charged, and the run never spends more than your maximum cost per run.
- 🤖 **Works with AI agents**: call it from Claude, ChatGPT, Cursor and other MCP clients through the Apify MCP server, or from n8n, Make and Zapier through Apify's integrations.

## How to verify emails

1. Click **Try for free** (or **Start**).
2. Add your emails in one or more ways:
   - paste them into **Emails**, one per line;
   - pick one or more **Datasets from other Actors**;
   - add **File URLs** that point to CSV, XLSX, TXT files or Google Sheets.
3. If the email is in a column or field with an unusual name, type it into **Email field or column**.
4. Click **Start** and download the results as CSV, Excel, JSON or HTML, or use them through the API.

## Pricing

This Actor uses **pay-per-event** pricing: **$1 per 1,000 emails** ($0.001 per email) with a definitive result (valid, invalid, catch-all, disposable, role or risky), the same on every Apify plan. Apify also charges its standard Actor start fee of $0.00005 per run. There is no monthly fee.

- **Unknown** results (the mail server could not be reached for a conclusion) are **free**.
- Strings that are not email addresses at all are reported as `invalid` / `invalid_syntax` for **free**, without being sent for verification.
- Duplicates are removed before verification, so you never pay twice for the same address in one run.
- Set **Maximum cost per run** in the run options to cap your spend. The Actor stops cleanly when the limit is reached.

## Input example

```json
{
    "emails": ["support@apify.com", "john.doe@example.com"],
    "datasetIds": ["aBcDeFgHiJkLmNoP"],
    "fileUrls": ["https://docs.google.com/spreadsheets/d/1AbC.../edit#gid=0"],
    "emailField": "email",
    "maxEmails": 10000
}
```

## Output example

Each unique email produces one row:

```json
{
    "email": "jane@acme.com",
    "status": "valid",
    "score": 0.95,
    "is_deliverable": true,
    "is_disposable": false,
    "is_catchall": false,
    "is_role": false,
    "is_free": false,
    "domain": "acme.com",
    "reason": "smtp_deliverable",
    "smtp_result": "deliverable",
    "mx_records": ["aspmx.l.google.com"],
    "verification_mode": "smtp",
    "retryable": false,
    "charged": true,
    "source": { "name": "Jane Doe", "company": "Acme", "email": "jane@acme.com" }
}
```

`source` appears only when the email came from a dataset or a file, and holds the original row.

### What the statuses mean

| Status | Meaning | Recommended action |
|---|---|---|
| `valid` | The mailbox exists and accepts mail. | Send. |
| `invalid` | The address or domain does not exist. | Remove. |
| `catchall` | The domain accepts every address, so the mailbox cannot be confirmed. | Send with care. |
| `disposable` | Temporary email provider. | Remove. |
| `role` | Shared address such as info@ or sales@. | Depends on your campaign. |
| `risky` | Likely deliverable, but the domain has a confirmed abuse history. | Remove. |
| `unknown` | No conclusion (greylisting, timeouts). Free of charge. | Retry later. |

## Use it with other Actors and tools

- **After a scraper**: in the scraper's run, open **Integrations** → **Connect Actor or task** → choose this Actor, and pass `{{resource.defaultDatasetId}}` as one of the **Datasets from other Actors**.
- **API**: start a run with `POST https://api.apify.com/v2/acts/billionverify~email-checker/run-sync-get-dataset-items` and read the results in the same call.
- **AI agents**: add this Actor to the Apify MCP server (`https://mcp.apify.com`) and ask your agent to "verify these emails".

## FAQ

**How accurate is the verification?**
Each address goes through syntax, DNS and MX checks, a live SMTP mailbox check or a mailbox-provider check, catch-all detection and disposable and role detection. When a server refuses to answer, the result is `unknown` and you are not charged.

**Does it send emails to the addresses?**
No. The check stops before any message is sent, so recipients never see anything.

**How fast is it?**
Emails are verified in parallel batches of 50, eight batches at a time. Most addresses take a few seconds; addresses on slow mail servers take longer.

**Can I verify a list with millions of emails?**
Yes. Use a file URL, or split very large lists (over 200 MB) into several files.

**Is my data safe?**
Emails are processed only to produce your results and are never used for anything else. Results stay in your Apify storage.

**I found a bug or need a feature.**
Open an issue in the **Issues** tab. We reply quickly.
