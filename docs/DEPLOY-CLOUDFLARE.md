# Cloudflare Pages + Cloudflare Access

The dashboard is its **own** Cloudflare Pages project on its own subdomain. It
does not touch any other app or Worker on the same account or domain.

## 1. Create the Pages project

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Pick this repository. Production branch: `main`.
3. Build settings:
   - Framework preset: **None** (or Vite)
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variable: `NODE_VERSION` = `22`
4. **Settings → Environment variables** (Production and Preview):
   `VITE_GOOGLE_CLIENT_ID` = your OAuth client ID from Google Cloud.
5. Deploy.

## 2. Custom domain

**Custom domains → Set up a custom domain** → `health.<your-domain>`. Because the
domain is already on Cloudflare, the DNS record is added for you. Only this new
subdomain record is created; existing records are left alone.

## 3. Lock it down with Cloudflare Access

1. **Zero Trust → Access → Applications → Add an application → Self-hosted**.
2. Application domain: `health.<your-domain>`. Add a second entry for the Pages
   preview address, `*.<project>.pages.dev`, so preview builds are private too.
3. Session duration: e.g. 1 month (so the installed app doesn't ask often).
4. Policy: **Allow**, Include → **Emails** → your email address only.
5. Login method: One-time PIN to that email, or Google if you've added it as an
   identity provider.

Now nobody except you can even load the app's code. Your data is protected
separately by your Google sign-in.

## 4. GitHub repository settings

- **Settings → Secrets and variables → Actions → New repository secret**:
  `PRIVATE_TERMS`, one term per line (your name, email, domain, sheet IDs).
  CI fails if any of them appears in the code.
- **Settings → Code security**: turn on **Secret Protection / push protection**
  if your plan offers it for private repositories.
- Branch protection on `main`: require the CI checks to pass before merging.

## 5. AI label reading (optional)

The New bottle page can read a label photo or a product web page with the
Claude API. The work runs in a Pages Function (`functions/api/bottle-read.ts`),
so the API key stays on Cloudflare: never in the browser, the sheet or this repo.
Only the photo or the link is sent; nothing is stored.

1. In the Claude Console (console.anthropic.com), create an API key for the
   dashboard, and set a low monthly spend limit for the workspace.
2. In Cloudflare: Workers & Pages → the Pages project → Settings →
   Variables and Secrets → Add, environment **Production**, type **Secret**,
   name `ANTHROPIC_API_KEY`, paste the key, Save.
3. Optional but recommended, so the function checks the Access login itself
   (plain text variables, Production):
   - `ACCESS_TEAM_DOMAIN`: your team domain, e.g. `yourteam.cloudflareaccess.com`
     (Zero Trust → Settings → Custom Pages, or the login page address).
   - `ACCESS_AUD`: the Application Audience (AUD) tag of the dashboard's Access
     application (Zero Trust → Access → Applications → the app → Overview).
4. Redeploy (Deployments → latest production deployment → Retry deployment), or
   merge any change to the production branch.

Without the secret, the page hides the AI buttons and keeps typing or pasting.
Without Access in front, the function refuses every request.

## 6. Staying signed in (recommended)

Google's browser-only sign-in lasts an hour. With this set up you sign in
once and the app quietly renews it, through a Pages Function
(`functions/api/auth/[action].ts`).

How it stays private:
- Google's long-lived refresh token is kept only in a cookie on your device
  that the page's scripts can't read, encrypted with a key derived from the
  client secret and tied to your Cloudflare Access login. Nothing is stored on
  Cloudflare.
- The function only answers requests that passed Access, from the dashboard's
  own pages. Signing out in the app deletes the cookie on that
  device only; to end access everywhere, remove the app under your Google
  Account's third-party connections.

Steps:
1. Publish the Google OAuth app ("In production"), see
   [SETUP-GOOGLE.md](SETUP-GOOGLE.md). In Testing, Google ends it after 7 days.
2. Cloudflare: the Pages project → Settings → Variables and Secrets → Add,
   environment **Production**, type **Secret**, name `GOOGLE_CLIENT_SECRET`,
   paste the OAuth client's secret, Save.
3. Make sure `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set (section 5, step 3).
   They're required here, not optional.
4. Zero Trust → Access → Applications → the dashboard → **Session duration:
   1 month**, so the Access login doesn't expire every day. Also Zero Trust →
   Access controls → Access settings → **Global session duration: 1 month**
   (it is 24 hours unless changed), so renewing the dashboard's own login
   doesn't ask for anything.
5. Redeploy, open the app and tap **Sign in** once. Google shows its consent
   screen again; after that the app stays signed in.

Without the secret, the app keeps the hourly sign-in.

## 7. Your own database (being tested)

The dashboard can keep a copy of the sheet in a Cloudflare D1 database of your
own, and keep it up to date. The sheet stays the master until you hand over to the
database yourself (see below). Until then nothing here changes the sheet, and the
app only reads from the database to check that it would show the same.

How it stays private:
- Only two of the site's server functions can reach the database. The one for the
  app (`functions/api/data/[action].ts`) refuses every request without a verified
  Cloudflare Access login. The one for healthsync (`functions/api/feed/[action].ts`)
  only takes a key that you made for it, see below. `ACCESS_TEAM_DOMAIN` and
  `ACCESS_AUD` (section 5, step 3) are required for both.
- The data is encrypted in storage with keys that Cloudflare holds.

Steps:
1. Cloudflare dashboard → **D1 SQL database → Create Database**. Any name, and
   pick the location nearest you.
2. Workers & Pages → the Pages project → **Settings → Bindings → Add → D1
   database**, environment **Production** only. Variable name `HEALTH_DB`.
3. Redeploy (Deployments → latest production deployment → Retry deployment).
4. In the app: **Settings → Your own database → Copy and check**. It makes the
   tables itself, copies every tab (except ones named with a leading `_`), reads
   everything back and compares each cell. After that it keeps up by itself.

On the free plan an account can read 5,000,000 and write 100,000 database rows a
day, across all its databases. Copies and checks stop at half the reads and 80%
of the writes (`server/limits.ts`), so other apps keep working. A copy that
stopped carries on after midnight UTC, by itself or when you press the button
again. After the first copy only changed rows are sent, and a comparison reads
each row once, about 2% of the free reads. The page shows what was used today and
on the busiest day of the last 30, and the Status page warns when everyday use or
the database's size creeps up.

What a row held before a copy changed it isn't kept: the sheet has its own
version history. Once the database leads, each save notes what its cells held
before, for the last 5,000 saves. The whole database can be put back to any minute
of the last 7 days (D1 Time Travel). Without the binding the page shows these steps and the
rest of the app is unaffected.

### Keeping up with the sheet

- **After each refresh** the app looks for rows that differ from the copy this
  device had before, whoever changed them: the app, you typing in the sheet, or a
  device feed. It reads those rows in full and sends them
  (`src/data/databaseSync.ts`). What can't be sent waits on that device.
- **Once a day**, the first device that opens the dashboard compares both sides
  cell by cell and copies whatever is missing. That is mostly what changed while
  no device was looking, and tabs the app itself doesn't read. A comparison that
  is cut short carries on at the next opening, on that device or another. On
  mobile data it waits up to three days for Wi-Fi.
- **A miss** is a row that a device had seen and sent, and that the database has
  wrong all the same. It is put right, and the Status page and the database page
  say how many rows there were and show some of them. Two weeks without a miss is
  the test for relying on the database.

### healthsync's own key

healthsync is the program that fetches Oura and FatSecret, in a repository of its own.
Until it's connected, its rows only get here by way of the sheet. The database can't take
the lead before that.

It has no login, so it gets a key: a service token of Cloudflare Access. That key opens
a door of its own (`functions/api/feed/[action].ts`, `server/feed.ts`), with this behind it:
- the ten tabs that healthsync fills in, to read and to write
- a day's calories, carbs, fat and protein in Tracking, to write only
- the names of the other tabs, and which of the two leads

The app's own functions refuse the key, and your login doesn't open healthsync's door.

Steps:
1. **Zero Trust → Access controls → Service credentials → Service Tokens → Create
   Service Token.** Name it `healthsync`, choose how long it lasts, and select
   **Generate token**. Leave that page open: it shows the Client Secret only once.
2. In another tab, **Zero Trust → Access controls → Applications**, open the menu of the
   dashboard (the one with your own domain and nothing after it) and select **Edit**. Under
   **Access policies** create a new policy: name `healthsync`, action **Service Auth**,
   Include → **Service Token** → pick `healthsync` from the list. Save the policy. If it
   isn't among the application's policies after that, add it there as an existing one. Then
   save the application. The policy for you stays as it is.
3. On the computer with healthsync, double-click `update.bat` and then
   `connect_database.bat`. It asks for the address of the dashboard, the Client ID and
   the Client Secret, tries them, and fills the database for the first time.

From then on:
- **While the sheet leads**, healthsync writes there first and then the same in the
  database, in the same places. **Once the database leads**, it only writes there.
- **How each run went** shows on the Status page and on the database page. Before a run,
  healthsync looks whether the database still holds what it sent the last time. Cells
  that hold something else are counted, and a few of them are shown.
- **The key runs out** after the time you chose. **Refresh**, on the page of step 1, gives it
  the same time again, and the key itself stays the same. Delete it there to shut the door.

### Your phone's own key

The widgets, tiles and reminders of the Android app read and save in your sheet themselves.
The database can't take the lead before they can do the same there.

They have no login either, so your phone gets a key of its own, the same way. It opens a
door of its own (`functions/api/phone/[action].ts`, `server/phone.ts`), with this behind it:
- fasts, drinks, sleep times, check-ins and the supplement log, to read and to write
- your plan, your supplements and their bottles, and Settings, to read. In Settings it
  only changes the reminders and quiet hours, which you can set on the phone
- the days in Tracking, what's under your supplements there, and when a fast started and
  ended. The rest of Tracking stays closed
- how healthsync's last run went, and which of the two leads

Steps:
1. On your phone, install the newest version of the Android app over the one you have.
2. Make another service token as in step 1 above, and name it `phone`.
3. Add another policy to the dashboard's application as in step 2 above: name `phone`,
   action **Service Auth**, Include → **Service Token** → `phone`. Save the policy, and
   then the application with that policy in it.
4. In the dashboard, on any device: **Settings → Your own database → Your phone**. Put the
   Client ID and the Client Secret in the boxes there and save them. It tries the key.
5. On your phone, open the same page and tap **Connect Android app**. The dashboard keeps
   the secret until the phone has it, and forgets it after that. The phone keeps it locked
   away in its own key store.

From then on:
- **While the sheet leads**, the widgets go on showing what's in there. A tap goes there
  first and then in the same place in the database. If the database can't be reached, the
  tap is in your sheet all the same, and the dashboard brings it across later.
- **Once the database leads**, the app needs neither your sheet nor Google. It reads again
  when something changed, and only the days that it needs.
- **Once a day, after midday, it looks whether both would show the same.** If they don't
  after a few more tries, the page and Status say what differs.
- **When a morning run of healthsync goes wrong**, your phone tells you once, after your
  quiet hours. While it can do that, healthsync sends no email.
- **For a new phone** make another key the same way. The one before stops working in the
  dashboard at once. Delete its token in Cloudflare.

### When the database takes over

**Settings → Your own database → When the database can take over** lists what has
to be true first: two weeks without a miss, the app's own sums the same as the
sheet's, every device up to date and reading the same, a backup in Dropbox from the
last week, everything else that writes to the sheet able to write to the database,
and your own word that fixing a past day is as easy on the Data page. **Try it out**
does all that the switch needs without making it. The switch itself is a button
that only shows once every line says yes.

From then on (`server/leads.ts`, `src/data/source.ts`):
- **The app saves straight into the database** and opens without Google. A save
  goes in as a whole or not at all, and one that is sent twice is done once
  (`server/edit.ts`). Every device asks which of the two leads, so they all change
  over together, also one that was off at the time. An app that hasn't been updated
  can't put the sheet's values back over it.
- **What the sheet worked out** is worked out by the app (`src/calc/sheetSums.ts`).
  Cells you had changed by hand where a formula was stay as they are. The page lists
  the columns that only the sheet works out: those keep what's in them.
- **The sheet follows.** A few seconds after a save, the same device passes it on,
  or another one that is signed in to Google (`src/data/keepSheet.ts`). It never
  writes over a formula, or over something else that you put there yourself.
- **Once a day the two are compared** (`src/data/apart.ts`). What you typed in cells
  that are blank in the database is taken over. For any other difference the page
  asks which of the two is right.
- **Going back** is a button on the same page. The sheet leads again, with
  everything that was entered since. It is refused while the sheet hasn't got
  everything yet.

### Daily backup in Dropbox

Cloudflare sends the whole database to your Dropbox the first time the dashboard
is opened each day, on any device (`server/backup.ts`). No computer of your own
has to be on, and a backup that is cut short carries on at the next opening, on
that device or another.

To turn it on, connect Dropbox once: **Settings → Daily backup to Dropbox** lists
the steps. It uses a Dropbox app of your own that can only reach its own folder,
and has permission to write there but not to read. The sign-in is kept in the
database, because the server needs it. It never goes back to the app and isn't
part of the backup.

- Files: `Database daily - <weekday>.jsonl`, replaced every week, and
  `Database monthly - <yyyy-mm>.jsonl`, the first backup of each month.
- Format: plain text, one JSON value per line. First a heading, then
  `[tab, row number, day, [cells]]` for every row, then `{"rows": <count>}`, so a
  file that was cut off is noticed. Dates and times inside the cells are day
  numbers, as in Google Sheets and Excel.
- Test or restore one: **Settings → Your own database → Choose a backup**. It is
  compared with the database cell by cell, and only what differs is put back,
  after you say so. While the sheet is the master, the next daily comparison
  brings the sheet's values back. Once the database leads, the sheet keeps what it
  has until you choose which of the two is right.
- A backup reads each row once, about 2% of the free allowance. The Status page
  speaks up after a week without one, or when the last try failed.
