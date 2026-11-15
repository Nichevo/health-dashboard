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
   - Scopes: add `.../auth/spreadsheets` and `.../auth/drive.readonly`.
   - Audience: leave the app in **Testing** and add **only your own Google
     account** as a test user. Nobody else can sign in.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Authorised JavaScript origins:
     - `https://health.<your-domain>` (the dashboard's address)
     - `http://localhost:5173` (only if you develop locally)
   - No redirect URIs are needed.
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`). Do **not**
   create or download a client secret; the app doesn't use one.
6. Put the client ID in Cloudflare Pages as `VITE_GOOGLE_CLIENT_ID`
   (see [DEPLOY-CLOUDFLARE.md](DEPLOY-CLOUDFLARE.md)), and in `.env.local` for
   local development.

Notes

- Apps left in Testing mode ask you to sign in again about once a week. That
  is expected; the app keeps showing the cached copy until you do.
- To remove access at any time: <https://myaccount.google.com/permissions>.
