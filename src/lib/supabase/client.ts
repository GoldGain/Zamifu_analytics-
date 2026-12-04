import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://naihzzlszvrkxrxogsuz.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5haWh6emxzenZya3hyeG9nc3V6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkzMTI1NDIsImV4cCI6MjA5NDg4ODU0Mn0.aMqkjlgMAWxXqAJ1hkCiE9NldaoqNO3oid8CV7xUgTM';

// One GoTrue client owns the session, token refresh and realtime authentication.
// Untyped relational queries share that instance, not a second auth client.
export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey);
export const supabaseUntyped = supabase as unknown as ReturnType<typeof createClient>;

export default supabase;
