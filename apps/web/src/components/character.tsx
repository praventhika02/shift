"use client";

import { motion, useReducedMotion } from "motion/react";
import { useId } from "react";

const palettes = {
  mentor: { light: "#c0a8ff", dark: "#5934a4", skin: "#b96549", highlight: "#f7b08b", hair: "#261837", accent: "#bdf3da" },
  colleague: { light: "#b5a4ff", dark: "#5835a9", skin: "#4e367c", highlight: "#9d80ec", hair: "#261946", accent: "#c9ffd9" },
  supervisor: { light: "#8cdfc0", dark: "#1b695c", skin: "#7c463c", highlight: "#ce8b70", hair: "#33212d", accent: "#ffc098" },
};
type Role = keyof typeof palettes;
export type CharacterState = "idle" | "welcome" | "thinking" | "pointing" | "encouragement" | "working" | "presenting" | "processing" | "completed" | "waiting" | "reviewing";

export function Character({ role, state = "idle" }: { role: Role; state?: CharacterState }) {
  const uid = useId();
  const c = palettes[role];
  const reduced = useReducedMotion();
  const active = ["thinking", "working", "processing", "reviewing"].includes(state);
  const gesture = state === "pointing" || state === "presenting";
  const cheerful = ["welcome", "encouragement", "completed"].includes(state);
  const robot = role === "colleague";
  const fill = (name: string) => `url(#${uid}-${name})`;
  return (
    <motion.svg aria-hidden="true" className={`character character--${role}`} data-character={role} data-state={state}
      viewBox="0 0 400 410" initial={false}
      animate={reduced ? { y: 0, rotate: 0 } : active ? { y: [0, -6, 0], rotate: [0, -2, 0] } : { y: cheerful ? [0, state === "completed" ? -14 : -7, 0] : state === "waiting" ? 3 : 0, rotate: gesture ? -4 : cheerful ? [0, 2, 0] : 0 }}
      transition={{ duration: active ? 2 : .55, repeat: active && !reduced ? Infinity : 0 }}>
      <defs>
        <linearGradient id={`${uid}-coat`} x2=".8" y2="1" gradientUnits="objectBoundingBox"><stop stopColor={c.light}/><stop offset="1" stopColor={c.dark}/></linearGradient>
        <radialGradient id={`${uid}-face`} cx=".34" cy=".23" r=".84"><stop stopColor={c.highlight}/><stop offset="1" stopColor={c.skin}/></radialGradient>
        <linearGradient id={`${uid}-hair`} x2=".4" y2="1"><stop stopColor="#64466e"/><stop offset="1" stopColor={c.hair}/></linearGradient>
        <radialGradient id={`${uid}-shadow`}><stop stopColor="#0c0719" stopOpacity=".7"/><stop offset="1" stopColor="#0c0719" stopOpacity="0"/></radialGradient>
      </defs>
      <ellipse cx="201" cy="379" rx="166" ry="26" fill={fill("shadow")} />
      {robot ? <>
        <path d="M195 78V47" stroke="#b7a2ff" strokeWidth="10" strokeLinecap="round"/><circle cx="195" cy="37" r="13" fill={c.accent}/>
        <rect x="104" y="89" width="194" height="171" rx="69" fill={fill("coat")}/>
        <rect x="123" y="110" width="156" height="121" rx="47" fill={c.hair}/>
        <path d="M149 165q16-26 32 0m39 0q16-26 32 0" fill="none" stroke={c.accent} strokeWidth="9" strokeLinecap="round"/>
        <path d="M185 195q14 14 29 0" fill="none" stroke={c.accent} strokeWidth="5" strokeLinecap="round"/>
        <path d="M137 264Q201 238 266 264l20 55q-85 64-170 0Z" fill={fill("coat")}/>
        <circle cx="200" cy="291" r="18" fill={c.accent}/>
        <rect x="67" y="257" width="58" height="34" rx="17" fill={fill("coat")} transform="rotate(-35 95 270)"/>
        <rect x="274" y="254" width="58" height="34" rx="17" fill={fill("coat")} transform="rotate(35 300 267)"/>
      </> : <>
        <path d={role === "mentor" ? "M97 226Q68 175 96 105q24-70 108-68 86 4 101 80 17 71-27 109Z" : "M112 180Q85 116 121 70q36-45 100-31 74 7 76 76l-20 73Z"} fill={fill("hair")}/>
        <path d="M168 213h63l10 62-89 1Z" fill={fill("face")}/>
        <path d="M69 374l11-66q17-46 77-56l41 29 38-29q77 10 89 69l11 53Z" fill={fill("coat")}/>
        <path d="M155 254l43 28 38-27-17 119h-42Z" fill={role === "mentor" ? "#ffaf84" : "#fff0d6"}/>
        <path d="M151 255l-32 25 23 18-12 12 45 64m60-117 32 22-21 19 13 12-42 63" fill="none" stroke="#291b48" strokeOpacity=".34" strokeWidth="4"/>
        <ellipse cx="120" cy="167" rx="17" ry="20" fill={c.skin}/><ellipse cx="279" cy="167" rx="17" ry="20" fill={c.skin}/>
        <path d="M119 127q5-62 79-65 69 0 82 59l-4 54q-9 64-75 72-66-8-79-63Z" fill={fill("face")}/>
        <path d={role === "mentor" ? "M106 143q-8-85 63-99 99-16 121 94-48-10-84-59-19 43-100 64Z" : "M108 135q-9-67 55-88 50-17 101 13 33 20 28 67-30-6-51-41-45 41-133 49Z"} fill={fill("hair")}/>
        <path d="M145 142q12-9 24-4m56 0q12-5 23 4" stroke={c.hair} strokeWidth="5" fill="none" strokeLinecap="round"/>
        <ellipse cx="158" cy="164" rx="7" ry="10" fill={c.hair}/><ellipse cx="236" cy="164" rx="7" ry="10" fill={c.hair}/>
        <circle cx="160" cy="161" r="2.5" fill="white"/><circle cx="238" cy="161" r="2.5" fill="white"/>
        {role === "mentor" && <path d="M134 164a24 21 0 1 0 48 0 24 21 0 1 0-48 0m78 0a24 21 0 1 0 48 0 24 21 0 1 0-48 0m-29-3q14-8 28 0" stroke="#d7bfff" strokeWidth="4" fill="none"/>}
        <path d="M191 184q9 5 16 0" fill="none" stroke={c.skin} strokeWidth="4" strokeLinecap="round"/>
        <path d="M180 202q19 9 41-2-19 30-41 2Z" fill="#633247"/><path d="M184 204q15 5 32-2" stroke="#fff3ee" strokeWidth="3" strokeLinecap="round"/>
        <g transform="rotate(-13 265 324)"><rect x="218" y="276" width="99" height="91" rx="10" fill={c.accent}/><rect x="244" y="268" width="46" height="15" rx="6" fill={c.dark}/><path d="M239 302h59m-59 13h45m-45 13h38" stroke={c.dark} strokeOpacity=".55" strokeWidth="4" strokeLinecap="round"/></g>
        <path d="M314 338q5-19 21-16 15 9-5 30l-28 5q-13-10 12-19Z" fill={fill("face")}/>
      </>}
    </motion.svg>
  );
}
