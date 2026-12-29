import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function sanitizeEnvValue(raw: unknown, prefix: string): string {
  if (typeof raw !== "string") return "";
  let v = raw.trim();
  if (v.startsWith(`${prefix}=`)) {
    v = v.slice(prefix.length + 1).trim();
  }
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

const supabaseUrl = sanitizeEnvValue(import.meta.env.VITE_SUPABASE_URL, "VITE_SUPABASE_URL");
const supabaseAnonKey = sanitizeEnvValue(
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  "VITE_SUPABASE_ANON_KEY"
);

function buildSupabaseClient(): SupabaseClient | null {
  if (!supabaseUrl || !supabaseAnonKey) return null;
  if (!/^https?:\/\//i.test(supabaseUrl)) {
    console.error("[supabase] Invalid VITE_SUPABASE_URL (must start with http/https)");
    return null;
  }
  try {
    return createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        flowType: "pkce",
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: "newgameplus.social.auth",
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
  } catch (err) {
    console.error("[supabase] Failed to initialize client:", err);
    return null;
  }
}

export const supabase: SupabaseClient | null = buildSupabaseClient();
export const isSocialConfigured = supabase !== null;
