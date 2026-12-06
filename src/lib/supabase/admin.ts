import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Server-only privileged Supabase client using the service role key.
 * NEVER import this file into any Client Component or browser bundle.
 */
export function createAdminSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (!supabaseUrl || !serviceRoleKey || serviceRoleKey.startsWith("demo-")) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
