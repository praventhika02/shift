import Link from "next/link";

export function PublicHeader({ signedIn = false }: { signedIn?: boolean }) {
  return <header className="shell site-header">
    <Link href="/" className="wordmark" aria-label="SHIFT home">shift<span>.</span></Link>
    <nav aria-label="Main navigation">
      <Link href="/#how">How it works</Link>
      <Link href={signedIn ? "/dashboard" : "/account"}>{signedIn ? "My workspace" : "Log in"}</Link>
    </nav>
  </header>;
}
