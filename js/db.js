import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

function toLocalDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Fetch all public entries for a single local date (YYYY-MM-DD)
export async function fetchEntriesForDay(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const start = new Date(y, m - 1, d, 0, 0, 0).toISOString();
  const end   = new Date(y, m - 1, d + 1, 0, 0, 0).toISOString();

  const { data, error } = await supabase
    .from('entries')
    .select('category, value, timestamp')
    .eq('is_public', true)
    .gte('timestamp', start)
    .lt('timestamp', end);

  if (error) throw error;
  return data;
}

// Fetch all public entries within the past year, grouped by date
// Fetch sleep entries for the past N days, ordered oldest-first
export async function fetchSleepHistory(days = 30) {
  const since = new Date();
  since.setDate(since.getDate() - days);

  const { data, error } = await supabase
    .from('entries')
    .select('value, timestamp')
    .eq('category', 'fitbit_sleep')
    .eq('is_public', true)
    .gte('timestamp', since.toISOString())
    .order('timestamp', { ascending: true });

  if (error) throw error;
  return data;
}

// Fetch the most recent value for each Fitbit category (last 30 days)
export async function fetchLatestFitbitStats() {
  const since = new Date();
  since.setDate(since.getDate() - 30);

  const { data, error } = await supabase
    .from('entries')
    .select('category, value, timestamp')
    .in('category', ['fitbit_steps', 'fitbit_hr', 'fitbit_sleep', 'fitbit_hrv'])
    .gte('timestamp', since.toISOString())
    .eq('is_public', true)
    .order('timestamp', { ascending: false });

  if (error) throw error;

  const latest = {};
  for (const row of data) {
    if (!latest[row.category]) latest[row.category] = row.value;
  }
  return latest;
}

export async function fetchPublicEntriesByDay() {
  const since = new Date();
  since.setFullYear(since.getFullYear() - 1);

  const { data, error } = await supabase
    .from('entries')
    .select('timestamp, category')
    .eq('is_public', true)
    .gte('timestamp', since.toISOString())
    .order('timestamp', { ascending: true });

  if (error) throw error;

  // Group by YYYY-MM-DD in local time
  const counts = {};
  for (const row of data) {
    const day = toLocalDateStr(new Date(row.timestamp));
    counts[day] = (counts[day] || 0) + 1;
  }
  return counts;
}
