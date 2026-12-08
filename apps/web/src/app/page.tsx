import { Landing } from "@/components/landing";
import { supabaseServer } from "@/lib/supabase";

export default async function Home() {
  const supabase = await supabaseServer();
  const { data } = await supabase?.auth.getUser() ?? {};
  return <Landing signedIn={Boolean(data?.user)} />;
}
