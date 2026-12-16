/**
 * The skill badges. Each is a thing a student did, not a thing they attended,
 * and each says what a coach needs to see before awarding it.
 *
 * Change the wording freely. The `key` is what the database stores, so leave
 * those alone once a badge has been awarded.
 */
export const BADGES = [
  { key: "interview", name: "Expert interview", proof: "Who you interviewed, and the one thing they said that changed your project." },
  { key: "pitch", name: "The pitch", proof: "Who you pitched to, what you asked for, and what they answered." },
  { key: "budget", name: "Ran a budget", proof: "What you had, what you spent, and where you were wrong." },
  { key: "partner", name: "Outside partner", proof: "Who you worked with outside school, and what each side did." },
  { key: "lead", name: "Led a team", proof: "Who was on it, and one decision you had to make for everyone." },
  { key: "teach", name: "Taught someone", proof: "Who you taught, and what they can do now that they could not before." },
  { key: "setback", name: "Came back from a setback", proof: "What went wrong, and what you changed because of it." },
] as const;

export type BadgeKey = (typeof BADGES)[number]["key"];

export const badgeOf = (key: string) => BADGES.find((b) => b.key === key) ?? null;
