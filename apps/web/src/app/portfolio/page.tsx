import { PortfolioViewer } from "@/features/peer/portfolio";

export const metadata = { title: "Shared SHIFT portfolio", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function PortfolioPage() {
  return <PortfolioViewer/>;
}
