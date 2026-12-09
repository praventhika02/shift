"use client";

import Image from "next/image";
import { motion, useReducedMotion } from "motion/react";

const portraits = {
  mentor: { src: "/shift-mentor.webp", width: 760, height: 695 },
  colleague: { src: "/shift-colleague.webp", width: 600, height: 620 },
  supervisor: { src: "/shift-supervisor.webp", width: 600, height: 595 },
};
type Role = keyof typeof portraits;
export type CharacterState = "idle" | "welcome" | "thinking" | "pointing" | "encouragement" | "working" | "presenting" | "processing" | "completed" | "waiting" | "reviewing" | "listening";

export function Character({ role, state = "idle" }: { role: Role; state?: CharacterState }) {
  const reduced = useReducedMotion();
  const active = ["thinking", "working", "processing", "reviewing"].includes(state);
  const portrait = role === "colleague" && active
    ? { src: "/shift-colleague-working.webp", width: 500, height: 766 }
    : role === "mentor" && state === "thinking"
      ? { src: "/shift-mentor-thinking.webp", width: 530, height: 632 }
      : role === "supervisor" && ["presenting", "listening", "reviewing", "waiting"].includes(state)
        ? { src: "/shift-supervisor-listening.webp", width: 530, height: 579 }
        : portraits[role];
  const cheerful = ["welcome", "encouragement", "completed"].includes(state);
  return <motion.div aria-hidden="true" className={`character character--${role}`} data-character={role} data-state={state}
    initial={false}
    animate={reduced ? { y: 0, rotate: 0 } : active ? { y: [0, -4, 0], rotate: [0, -1.5, 0] } :
      { y: cheerful ? [0, state === "completed" ? -9 : -5, 0] : 0, rotate: state === "pointing" || state === "presenting" ? -2 : 0 }}
    transition={{ duration: active ? 3.1 : .6, repeat: role === "colleague" && active && !reduced ? Infinity : 0 }}>
    <Image {...portrait} alt="" unoptimized />
  </motion.div>;
}
