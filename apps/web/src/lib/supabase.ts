import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "./env";

export async function supabaseServer() {
  const { supabaseUrl, supabaseKey } = env;
  if (!supabaseUrl || !supabaseKey) return null;
  const store = await cookies();
  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (values) => {
        try {
          values.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Server Components receive refreshed cookies from the proxy.
        }
      },
    },
  });
}
