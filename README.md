# quant-self

A public accountability dashboard inspired by Tim Ferriss. Displays a GitHub-style activity heatmap, sleep stages chart, and daily stats pulled from Fitbit. Sign in with Google to connect your own Fitbit and sync data.

**Public view** — heatmap and aggregate stats visible to anyone.  
**Authenticated view** — connect Fitbit, sync data, click days for details.

## Stack

- Vanilla HTML/JS (no build step)
- [Supabase](https://supabase.com) — auth, Postgres database with RLS, Edge Functions
- Google Identity Services — sign in with Google
- Fitbit OAuth 2.0 — activity, sleep, heart rate, HRV
- Chart.js — sleep stages visualization

---

## Setup

### 1. Supabase project

1. Create a project at [supabase.com](https://supabase.com)
2. Go to **SQL Editor** and run the contents of `schema.sql` — this creates the `entries` and `user_integrations` tables with RLS policies
3. Copy your **Project URL** and **anon (publishable) key** from **Settings → API**

### 2. Google OAuth

1. Go to [Google Cloud Console](https://console.cloud.google.com) → **APIs & Services → Credentials**
2. Create an **OAuth 2.0 Client ID** (Web application type)
3. Under **Authorized JavaScript Origins** add:
   - `http://localhost:8080` (local dev)
   - `http://localhost` (local dev)
   - Your production domain if deploying
4. In Supabase dashboard → **Authentication → Providers → Google**, enable Google and paste the Client ID and Secret
5. Copy the Client ID

### 3. Fitbit developer app

1. Sign in at [dev.fitbit.com](https://dev.fitbit.com)
2. Go to **Manage → Register an App**
3. Fill in:
   - **Application Type**: Server
   - **Callback URL**: `http://localhost:8080/fitbit-callback.html` (add your production URL too if deploying)
   - **Default Access Type**: Read-Only
4. Copy the **OAuth 2.0 Client ID** and **Client Secret**

### 4. Configure `js/config.js`

```js
export const SUPABASE_URL = 'https://YOUR_PROJECT.supabase.co';
export const SUPABASE_ANON_KEY = 'your_anon_key';
export const SUPABASE_GOOGLE_CLIENT_ID = 'your_google_client_id.apps.googleusercontent.com';
export const FITBIT_CLIENT_ID = 'your_fitbit_client_id';
```

### 5. Deploy the Edge Function

Install the [Supabase CLI](https://supabase.com/docs/guides/cli) (or use `npx`):

```bash
npx supabase login
npx supabase functions deploy fitbit-sync --project-ref YOUR_PROJECT_REF --no-verify-jwt
npx supabase secrets set \
  FITBIT_CLIENT_ID=your_fitbit_client_id \
  FITBIT_CLIENT_SECRET=your_fitbit_client_secret \
  --project-ref YOUR_PROJECT_REF
```

`YOUR_PROJECT_REF` is the subdomain of your Supabase URL (e.g. `abcdefghijklmnop` from `https://abcdefghijklmnop.supabase.co`).

---

## Local development

```bash
python3 -m http.server 8080
```

Open [http://localhost:8080](http://localhost:8080).

---

## Usage

1. Open the dashboard — the heatmap loads publicly with no sign-in required
2. Click **Sign in with Google** to authenticate
3. Click **Connect Fitbit** → authorize access on Fitbit's site
4. Click **Sync Fitbit** to pull the last 7 days of steps, sleep, heart rate, and HRV
5. Click any cell in the heatmap to see that day's stats
6. The sleep chart below the heatmap shows 30 days of sleep stages

## Data model

All data lives in the `entries` table with a flexible `jsonb` value column:

| category | value shape |
|---|---|
| `fitbit_steps` | `{ steps: 8432 }` |
| `fitbit_sleep` | `{ duration_minutes, efficiency, stages: { deep, rem, light, wake } }` |
| `fitbit_hr` | `{ resting_hr: 62 }` |
| `fitbit_hrv` | `{ daily_rmssd: 42.5 }` |

Rows with `is_public = true` are visible without authentication. RLS ensures users can only read/write their own private rows.
