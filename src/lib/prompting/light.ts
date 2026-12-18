import type { Bible, Shot } from "@/lib/domain/types";

/**
 * The light of one shot. A film can change light once or twice (lanterns go
 * out, a door opens); writing every state into every prompt makes the model
 * blend them. The bible keeps the shared part in `light` and each state apart;
 * a shot names its state and gets only that one. References, plates and
 * sweeps get the first state: the master look of the place.
 */
export function lightFor(bible: Pick<Bible, "light" | "lightStates">, shot?: Pick<Shot, "lightState"> | null): string {
  const base = bible.light.trim();
  const states = (bible.lightStates ?? []).filter((s) => s.light.trim());
  if (!states.length) return base;
  const wanted = shot?.lightState?.trim().toLowerCase();
  const state = (wanted && states.find((s) => s.name.trim().toLowerCase() === wanted)) || states[0];
  return [base, state.light.trim()].filter(Boolean).join(base.endsWith(".") || !base ? " " : ". ");
}

/** False when the shot's light state is a transition: the light changes during the take. */
export function lightIsFixed(bible: Pick<Bible, "lightStates">, shot?: Pick<Shot, "lightState"> | null): boolean {
  const name = lightStateOf(bible, shot);
  return !(bible.lightStates ?? []).find((s) => s.name === name)?.transition;
}

/** The state a shot ends up with (for the interface and the linter). */
export function lightStateOf(bible: Pick<Bible, "lightStates">, shot?: Pick<Shot, "lightState"> | null): string | null {
  const states = bible.lightStates ?? [];
  if (!states.length) return null;
  const wanted = shot?.lightState?.trim().toLowerCase();
  return (wanted && states.find((s) => s.name.trim().toLowerCase() === wanted)?.name) || states[0].name;
}
