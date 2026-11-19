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
