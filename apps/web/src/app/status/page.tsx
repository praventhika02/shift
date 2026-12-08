import { HealthPanel } from "@/components/health-panel";

export default function Home() {
  return (
    <main id="main" className="shell home">
      <p className="eyebrow">Development status</p>
      <h1>Work is changing.<br />Be ready for the <em>shift.</em></h1>
      <HealthPanel />
    </main>
  );
}
