# Gmail → Acquisitions CRM scan (Google Apps Script)

Logs email with brokers, investors, equity partners and lenders to the CRM
without anyone logging touchpoints by hand. It runs **inside the Gmail
account it reads**, every 15 minutes, and POSTs message headers and a short
snippet to `POST /api/acquisitions/ingest` (`type: 'scan'`).

- **Read only.** The script asks Google for `gmail.readonly` and nothing
  else in Gmail: it cannot send, draft, label, move or delete mail.
- **CRM contacts only.** The app logs a message only when the other side is
  already a CRM contact: the sender for mail in, each CRM recipient for
  mail out. Everyone else is skipped and nothing new is added, so
  newsletters, vendors and personal mail stay out.
- **What is stored:** subject, direction, date and Gmail's short
  preview snippet (a line or two; the full body is not sent), on the contact's activity timeline. When
  the subject names one of that contact's live deals, it is linked to the
  deal too.
- **Counts as a touch.** Each logged email moves the contact's last contact
  date, so the reach-out cadence (Calls due) resets on its own.
- Re-runs are harmless: the app dedupes on the Gmail message id.

## Setup (one time, about 5 minutes)

1. Go to [script.google.com](https://script.google.com) signed in to the
   Gmail account to scan → **New project**. Name it `C2Admin CRM scan`.
2. **Services (+) → Gmail API → Add.** (This is the read-only Gmail service.)
3. **Project Settings → Show "appsscript.json" manifest file in editor**,
   then replace `appsscript.json` with:

   ```json
   {
     "timeZone": "America/Denver",
     "dependencies": { "enabledAdvancedServices": [{ "userSymbol": "Gmail", "serviceId": "gmail", "version": "v1" }] },
     "oauthScopes": [
       "https://www.googleapis.com/auth/gmail.readonly",
       "https://www.googleapis.com/auth/script.external_request",
       "https://www.googleapis.com/auth/userinfo.email"
     ],
     "exceptionLogging": "STACKDRIVER",
     "runtimeVersion": "V8"
   }
   ```

4. Replace `Code.gs` with the script below.
5. **Project Settings → Script Properties**, add:
   - `ENDPOINT_URL` = `https://fictional-palm-tree-ebon.vercel.app/api/acquisitions/ingest`
   - `TOKEN` = the app's `CRON_SECRET` (Vercel → project → Settings →
     Environment Variables). It is a shared secret; keep it there only.
6. Run `main` once from the editor and accept the permission prompt. It
   should list "Gmail: read" and "connect to an external service" only.
7. **Triggers (clock icon) → Add Trigger**: function `main`, time-driven,
   minutes timer, every 15 minutes.

The first run looks back 3 days (`LOOKBACK_DAYS`); later runs pick up from
the last run. To backfill further, set `LOOKBACK_DAYS` higher for one run.

## Code.gs

```javascript
const LOOKBACK_DAYS = 3;
const QUERY = '-category:promotions -category:social -category:forums -in:chats';
const BATCH = 40;

function main() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty('ENDPOINT_URL');
  const token = props.getProperty('TOKEN');
  if (!url || !token) throw new Error('Set ENDPOINT_URL and TOKEN in Script Properties');

  const me = Session.getEffectiveUser().getEmail().toLowerCase();
  const lastRun = Number(props.getProperty('LAST_RUN_SEC') || 0);
  const since = lastRun ? lastRun - 15 * 60 : Math.floor(Date.now() / 1000) - LOOKBACK_DAYS * 86400;
  const startedSec = Math.floor(Date.now() / 1000);

  let pageToken;
  let items = [];
  do {
    const page = Gmail.Users.Messages.list('me', { q: `after:${since} ${QUERY}`, maxResults: 100, pageToken });
    for (const m of page.messages || []) {
      const msg = Gmail.Users.Messages.get('me', m.id, { format: 'metadata', metadataHeaders: ['From', 'To', 'Cc', 'Subject', 'Date'] });
      const h = {};
      for (const x of msg.payload.headers || []) h[x.name.toLowerCase()] = x.value;
      const from = addresses(h.from)[0] || '';
      const out = from === me;
      items.push({
        external_id: msg.id,
        direction: out ? 'out' : 'in',
        from_email: from,
        to_emails: out ? addresses(h.to).concat(addresses(h.cc)).filter(a => a !== me) : [],
        subject: h.subject || '',
        snippet: msg.snippet || '',
        occurred_at: new Date(Number(msg.internalDate)).toISOString(),
      });
      if (items.length >= BATCH) { post(url, token, items); items = []; }
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  if (items.length) post(url, token, items);
  props.setProperty('LAST_RUN_SEC', String(startedSec));
}

function addresses(header) {
  if (!header) return [];
  const found = header.match(/[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  return found.map(a => a.toLowerCase());
}

function post(url, token, items) {
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ type: 'scan', token, items }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error(`Ingest ${res.getResponseCode()}: ${res.getContentText().slice(0, 300)}`);
}
```

## Turning it off

Delete the trigger, or the project. Nothing in Gmail changes either way.
