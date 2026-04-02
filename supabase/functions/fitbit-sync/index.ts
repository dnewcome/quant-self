import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const FITBIT_TOKEN_URL = 'https://api.fitbit.com/oauth2/token';
const FITBIT_API = 'https://api.fitbit.com';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const FITBIT_CLIENT_ID = Deno.env.get('FITBIT_CLIENT_ID')!;
const FITBIT_CLIENT_SECRET = Deno.env.get('FITBIT_CLIENT_SECRET')!;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function getUserIdFromJwt(jwt: string): string | null {
  try {
    const payload = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing Authorization header' }, 401);

    const userId = getUserIdFromJwt(authHeader.replace('Bearer ', ''));
    if (!userId) return json({ error: 'Unauthorized' }, 401);

    // Use anon key + user JWT so RLS enforces row-level access
    const adminSupabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });

    const body = await req.json();
    const action = body.action ?? 'sync';

    if (action === 'exchange') {
      return await handleExchange(adminSupabase, userId, body);
    } else {
      return await handleSync(adminSupabase, userId, body.days ?? 7);
    }
  } catch (err) {
    return json({ error: err.message }, 500);
  }
});

// ── Token exchange (called once from fitbit-callback.html) ──────────────────

async function handleExchange(supabase: ReturnType<typeof createClient>, userId: string, body: Record<string, string>) {
  const { code, code_verifier, redirect_uri } = body;
  if (!code || !code_verifier || !redirect_uri) {
    return json({ error: 'Missing code, code_verifier, or redirect_uri' }, 400);
  }

  const params = new URLSearchParams({
    client_id: FITBIT_CLIENT_ID,
    grant_type: 'authorization_code',
    redirect_uri,
    code,
    code_verifier,
  });

  const tokenRes = await fetch(FITBIT_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${btoa(`${FITBIT_CLIENT_ID}:${FITBIT_CLIENT_SECRET}`)}`,
    },
    body: params.toString(),
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.json();
    return json({ error: 'Token exchange failed', details: err }, 400);
  }

  const tokens = await tokenRes.json();
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();

  const { error: upsertErr } = await supabase
    .from('user_integrations')
    .upsert({
      user_id: userId,
      provider: 'fitbit',
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: expiresAt,
      provider_user_id: tokens.user_id,
      scope: tokens.scope,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,provider' });

  if (upsertErr) return json({ error: 'Failed to store tokens', details: upsertErr }, 500);

  return json({ success: true });
}

// ── Data sync ───────────────────────────────────────────────────────────────

async function getValidAccessToken(supabase: ReturnType<typeof createClient>, userId: string): Promise<string> {
  const { data: integration, error } = await supabase
    .from('user_integrations')
    .select('*')
    .eq('user_id', userId)
    .eq('provider', 'fitbit')
    .single();

  if (error || !integration) throw new Error('Fitbit not connected. Please connect Fitbit first.');

  // Refresh if token expires within 5 minutes
  if (new Date(integration.expires_at) < new Date(Date.now() + 5 * 60 * 1000)) {
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: integration.refresh_token,
    });

    const refreshRes = await fetch(FITBIT_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${btoa(`${FITBIT_CLIENT_ID}:${FITBIT_CLIENT_SECRET}`)}`,
      },
      body: params.toString(),
    });

    if (!refreshRes.ok) throw new Error('Fitbit token refresh failed. Please reconnect Fitbit.');

    const newTokens = await refreshRes.json();
    await supabase
      .from('user_integrations')
      .update({
        access_token: newTokens.access_token,
        refresh_token: newTokens.refresh_token,
        expires_at: new Date(Date.now() + newTokens.expires_in * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .eq('provider', 'fitbit');

    return newTokens.access_token;
  }

  return integration.access_token;
}

async function fitbitGet(url: string, accessToken: string) {
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${accessToken}` } });
  if (!res.ok) return null;
  return res.json();
}

async function handleSync(supabase: ReturnType<typeof createClient>, userId: string, days: number) {
  const accessToken = await getValidAccessToken(supabase, userId);
  const entries: Record<string, unknown>[] = [];

  for (let i = 1; i <= days; i++) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - i);
    const dateStr = d.toISOString().slice(0, 10); // YYYY-MM-DD
    // Noon UTC — stays the correct calendar date for UTC-11 through UTC+11
    const ts = `${dateStr}T12:00:00Z`;

    // Steps
    const stepsData = await fitbitGet(
      `${FITBIT_API}/1/user/-/activities/steps/date/${dateStr}/1d.json`,
      accessToken
    );
    const steps = parseInt(stepsData?.['activities-steps']?.[0]?.value ?? '0', 10);
    if (steps > 0) {
      entries.push({ user_id: userId, timestamp: ts, category: 'fitbit_steps', value: { steps }, is_public: true });
    }

    // Resting heart rate
    const hrData = await fitbitGet(
      `${FITBIT_API}/1/user/-/activities/heart/date/${dateStr}/1d.json`,
      accessToken
    );
    const restingHr = hrData?.['activities-heart']?.[0]?.value?.restingHeartRate;
    if (restingHr) {
      entries.push({ user_id: userId, timestamp: ts, category: 'fitbit_hr', value: { resting_hr: restingHr }, is_public: true });
    }

    // Sleep (main sleep only)
    const sleepData = await fitbitGet(
      `${FITBIT_API}/1.2/user/-/sleep/date/${dateStr}.json`,
      accessToken
    );
    const mainSleep = sleepData?.sleep?.find((s: Record<string, unknown>) => s.isMainSleep);
    if (mainSleep) {
      entries.push({
        user_id: userId,
        timestamp: ts,
        category: 'fitbit_sleep',
        value: {
          duration_minutes: Math.round(mainSleep.minutesAsleep as number),
          efficiency: mainSleep.efficiency,
          stages: (mainSleep.levels as Record<string, unknown>)?.summary,
        },
        is_public: true,
      });
    }

    // HRV (daily RMSSD)
    const hrvData = await fitbitGet(
      `${FITBIT_API}/1/user/-/hrv/date/${dateStr}.json`,
      accessToken
    );
    const dailyRmssd = (hrvData?.hrv as Array<Record<string, Record<string, number>>>)?.[0]?.value?.dailyRmssd;
    if (dailyRmssd) {
      entries.push({ user_id: userId, timestamp: ts, category: 'fitbit_hrv', value: { daily_rmssd: dailyRmssd }, is_public: true });
    }
  }

  if (entries.length > 0) {
    const { error: upsertErr } = await supabase
      .from('entries')
      .upsert(entries, { onConflict: 'user_id,category,timestamp' });

    if (upsertErr) return json({ error: 'Failed to save entries', details: upsertErr }, 500);
  }

  return json({ success: true, synced: entries.length });
}
