# Google Cloud setup (about 5 minutes)

The app signs in with Google and calls the Sheets API from your browser. It needs
its own Google Cloud project with an OAuth **client ID**. A client ID is not a
secret, but keep it out of the repo anyway: it goes in Cloudflare as an
environment variable.

1. Go to <https://console.cloud.google.com/> and create a **new project**
   (for example "health-dashboard"). Keep it separate from any other app.
2. **APIs & Services → Library**: enable **Google Sheets API** and
   **Google Drive API**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform):
   - User type: **External**.
   - App name and support email: anything you like.
   - Scopes: add `.../auth/spreadsheets`, `.../auth/drive.readonly` and `.../auth/drive.file` (drive.file lets the app keep bottle photos in a folder it creates; it can only see files it made).
   - Audience: add **only your own Google account** as a test user, then
     **Publish app** ("In production"). While an app is in Testing, Google
     ends its sign-ins after 7 days. Published personal apps (under 100 users)
     don't need Google's review; you'll see an "unverified app" screen when
     you sign in, which you can click through (Advanced → Go to …).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Authorised JavaScript origins:
     - `https://health.<your-domain>` (the dashboard's address)
     - `http://localhost:5173` (only if you develop locally)
   - No redirect URIs are needed.
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`).
   For staying signed in, also copy the client's **Client secret** (on the
   client's page, **Add secret** if none is shown; Google only shows it once).
   It goes into Cloudflare as a secret only, never into the repo or `.env`
   files (see "Staying signed in" in [DEPLOY-CLOUDFLARE.md](DEPLOY-CLOUDFLARE.md)).
6. Put the client ID in Cloudflare Pages as `VITE_GOOGLE_CLIENT_ID`
   (see [DEPLOY-CLOUDFLARE.md](DEPLOY-CLOUDFLARE.md)), and in `.env.local` for
   local development.

Notes

- Without the client secret on Cloudflare the app still works, but asks you to
  sign in again an hour after the last time (the cached copy shows meanwhile).
- Apps left in Testing mode ask you to sign in again about once a week.
- To remove access at any time: <https://myaccount.google.com/permissions>.
