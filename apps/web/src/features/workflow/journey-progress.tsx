import { Check } from "lucide-react";

const stages = ["Discover", "Connect", "Choose", "Brief", "Experience", "Learn", "Apply", "Demonstrate"];

export function JourneyProgress({ active, allowed = -1, onVisit }: {
  active: number;
  allowed?: number;
  onVisit?: (stage: number) => void;
}) {
  return <nav className="journey-progress" aria-label="Workplace journey">
    {stages.map((stage, index) => {
      const state = index === active ? "step" : undefined;
      const badge = <span aria-hidden="true">{index < active ? <Check size={13} /> : index + 1}</span>;
      return onVisit && index <= allowed
        ? <button type="button" aria-current={state} key={stage} onClick={() => onVisit(index)}>{badge}{stage}</button>
        : <span key={stage} aria-current={state}>{badge}{stage}</span>;
    })}
  </nav>;
}
