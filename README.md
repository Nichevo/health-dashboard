# Health Dashboard

A personal health dashboard that runs as an installable web app (PWA) on Android,
iPad, Windows and Mac. It reads and writes **your own Google Sheet** directly from
the browser with your Google sign-in. The host serves the app's code and a few small
server functions.

A database of your own (Cloudflare D1) is being tested as a replacement for the sheet.
It is optional and holds a copy that keeps up with the sheet by itself. The sheet stays
the master until you hand over to the database, and you can go back.

## Privacy rules for this repo

This repository holds **code only**. It must never contain:

- names, email addresses, domains or anything else that identifies a person
- health data of any kind (values, exports, screenshots of real data)
- spreadsheet IDs, sheet links, API keys, tokens or client secrets

Where those things live instead:

| What | Where |
| --- | --- |
| Sheet links | Entered on each device, stored in that browser only |
| Height, goal, key dates, targets | `Settings` tab in your sheet |
| Self-tests | `Tests` tab in your sheet |
| Copy of the sheet (optional) | Your own Cloudflare D1 database, behind your Cloudflare Access login |
| Daily backups (optional) | Your own Dropbox, in the folder of a Dropbox app only you use |
| Time spent by group (optional) | From LifeData's folder in your own Dropbox into the `Time spent` tab in your sheet |
| Swap with LifeHelper (optional) | Two small files in the `lifehelper` folder of that same Dropbox app; its moods go into the `LifeHelper mood` tab in your sheet |
| Google OAuth client ID | Cloudflare Pages environment variable `VITE_GOOGLE_CLIENT_ID` |
| Private terms for the leak check | Untracked `.private-terms` file locally, `PRIVATE_TERMS` secret in GitHub |

Guards that enforce this: `scripts/check-private.mjs` (pre-commit hook and CI) and
gitleaks (CI, full history). Run `npm run hooks` once after cloning to turn on the
pre-commit hook. Tests use made-up data only.

## How it works

- **Columns are found by header name**, not by letter, so inserting or moving a
  column in the sheet is safe. Rows are found by the date in column A, not by
  row number. Settings can point any field at another column (`column.<field>`).
- **Writes are careful**: only values you changed are written, and a cell that
  holds a formula is never overwritten.
- **Data page**: the numbers you type by hand, one day at a time or many days at once,
  and every other tab as a table to sort, filter, fix and add to.
  A change is kept on the device first and sent a moment later, and it can be undone.
  Before it is written, the sheet is asked where that day's row is now and what the cells
  hold: a day isn't moved, swapped, cleared or put back over numbers you haven't seen.
  A row without a day of its own is only changed while everything in it is as you saw it.
  Cells that a formula fills in, their own or one elsewhere, are never written in.
  A column of your own goes to the far right of its tab, so nothing else moves.
- **Offline**: the last copy of your data is cached on the device (IndexedDB) so
  the app opens instantly; log entries made offline are queued and synced later.
- **Two places (optional)**: with a database of your own connected, rows that change
  in the sheet are sent there after each refresh, and once a day the two are compared
  cell by cell. Once the database has proven itself it can take the lead: the app then
  saves there and works without Google, and keeps the sheet up to date from it
  ([how that goes](docs/DEPLOY-CLOUDFLARE.md#when-the-database-takes-over)). The program
  that fetches Oura and FatSecret writes in both as well, with
  [a key of its own](docs/DEPLOY-CLOUDFLARE.md#healthsyncs-own-key), and so do the
  widgets of the Android app, with [another one](docs/DEPLOY-CLOUDFLARE.md#your-phones-own-key).
- **Layouts**: phone (bottom tabs), Fold open / tablet portrait (side rail, Log
  beside Today), tablet landscape and desktop (topic list, full tables).

## Develop

```sh
npm install
npm run hooks           # enable the pre-commit privacy check
cp .env.example .env.local   # add your OAuth client ID for local sign-in
npm run dev             # http://localhost:5173
npm test                # unit tests on made-up data
npm run build
```

## Set up

1. [Google Cloud project and OAuth client](docs/SETUP-GOOGLE.md)
2. [Cloudflare Pages and Cloudflare Access](docs/DEPLOY-CLOUDFLARE.md)
3. Open the app, sign in, paste your sheet link. The app adds `Settings` and
   `Tests` tabs to the sheet if they are missing.

## Roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md).
