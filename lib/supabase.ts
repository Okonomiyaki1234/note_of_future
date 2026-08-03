import { createClient } from "@supabase/supabase-js";

export const supabaseEnvError =
  !process.env.NEXT_PUBLIC_SUPABASE_URL ||
  !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// Use || instead of ?? so empty strings also fall back to a valid placeholder URL.
// This prevents createClient from throwing during Next.js static prerendering
// when environment variables are not available in the build environment.
const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";

export const supabase = createClient(supabaseUrl, supabaseAnonKey);