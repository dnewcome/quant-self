import { FITBIT_CLIENT_ID } from './config.js';

const FITBIT_AUTH_URL = 'https://www.fitbit.com/oauth2/authorize';
const FITBIT_SCOPES = 'activity heartrate sleep profile';
const REDIRECT_URI = () => `${window.location.origin}/fitbit-callback.html`;

function generateCodeVerifier() {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return btoa(String.fromCharCode(...array))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

// Redirect to Fitbit's authorization page (PKCE flow)
export async function connectFitbit() {
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await generateCodeChallenge(codeVerifier);
  sessionStorage.setItem('fitbit_code_verifier', codeVerifier);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: FITBIT_CLIENT_ID,
    redirect_uri: REDIRECT_URI(),
    scope: FITBIT_SCOPES,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  window.location.href = `${FITBIT_AUTH_URL}?${params}`;
}

// Trigger server-side sync of the last N days of Fitbit data
export async function syncFitbit(supabase, days = 7) {
  const { data, error } = await supabase.functions.invoke('fitbit-sync', {
    body: { action: 'sync', days },
  });
  if (error) throw new Error(error.message || 'Sync failed');
  return data;
}

// Check whether the current user has Fitbit connected
export async function hasFitbitConnected(supabase) {
  const { data } = await supabase
    .from('user_integrations')
    .select('id')
    .eq('provider', 'fitbit')
    .maybeSingle();
  return !!data;
}
