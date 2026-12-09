import type { Metadata } from "next";
import { Providers } from "@/components/providers";
import "@/styles/globals.css";

export const metadata: Metadata = { title: "SHIFT", description: "Work is changing. Be ready for the shift." };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-SG" data-scroll-behavior="smooth"><body>
    <a className="skip-link" href="#main">Skip to content</a>
    <Providers>{children}</Providers>
  </body></html>;
}
