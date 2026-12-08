import type { Metadata } from "next";
import Link from "next/link";
import { Providers } from "@/components/providers";
import "@/styles/globals.css";

export const metadata: Metadata = {
  title: "SHIFT",
  description: "Work is changing. Be ready for the shift.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-SG">
      <body>
        <a className="skip-link" href="#main">Skip to content</a>
        <header className="shell site-header">
          <Link href="/" className="wordmark" aria-label="SHIFT home">shift<span>.</span></Link>
          <nav aria-label="Main navigation"><Link href="/#how">How it works</Link><Link href="/dashboard">My workspace</Link></nav>
        </header>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
