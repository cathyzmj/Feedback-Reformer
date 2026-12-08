import type { ModuleId } from "./types";

// Open-text answers sampled by the simulator. Hand-written so the simulator is
// instant, free and reproducible. Extend freely.

export const CAREFUL_TEXT: Record<ModuleId, string[]> = {
  onboarding: [
    "The crafting step appeared before I had any materials, so I skipped it and was lost later.",
    "Lantern controls weren't explained, I only found out you can hold the button to widen the light by accident.",
    "Too many text pop-ups in the first 3 minutes, I wanted to just walk around.",
    "Fast travel was introduced but I couldn't find the map key on controller.",
    "I'd cut the second jumping lesson, it repeats the first one.",
    "Show the lantern recharge rule earlier, I ran out in the dark cave and didn't know why.",
    "The tutorial was fine but the camera kept snapping back which made jumping hard.",
    "Let me skip the cutscene at the start, I replayed it twice after dying.",
  ],
  levels: [
    "The jump timing on the collapsing bridges in Level 2 is too strict, I died 5 times on the third bridge.",
    "Ember Caverns checkpoint is too far back, I had to redo the whole lava section after every fall.",
    "In Level 2 the bridge starts collapsing before the animation shows it, so it feels unfair.",
    "Moth Library puzzle was great but I didn't understand that shadows could be moved.",
    "I got stuck on the last bridge in Ember Caverns for about 15 minutes, almost quit.",
    "Level 2 difficulty spikes way more than Level 3, the order feels wrong.",
    "Couldn't tell which platforms were safe in the caverns, the colours are too similar.",
    "The double jump window in Level 2 feels shorter than in Level 1.",
  ],
  story: [
    "I don't know why Wren is looking for the lantern keeper, the motivation is never said.",
    "Mire is the most interesting character but only appears once.",
    "Hesk's dialogue is lovely but too long, I skipped most of it.",
    "Missing a clear villain, I'm not sure what we're fighting against.",
    "I wanted more about Tallis's workshop, there's a locked door that never pays off.",
    "The ending of the beta is too abrupt, a cliffhanger would make me come back.",
    "Story is easy to follow but nothing surprised me yet.",
  ],
  shop: [
    "Lantern skins at 1200 Glimmer feel expensive when the event only gives about 300.",
    "I'd pay for a character token bundle if it included Mire.",
    "A small starter pack under £2 would get me to spend.",
    "Event crafting materials aren't worth the grind, I'd rather get Glimmer.",
    "Prices are okay but the shop doesn't show what I already own, that's confusing.",
    "Would spend on cosmetic lantern colours, not on power items.",
    "The Festival of Sparks rewards are good, but the timer is too short to finish them.",
  ],
};

export const LAZY_TEXT = ["ok", "fine", "good", "idk", "nice", "k", "no", "gg", ""];

// Long enough to pass the rule-based length check; AI should mark these off-topic.
export const GENERIC_TEXT = [
  "it was fine i guess",
  "good game overall",
  "nothing really to say",
  "everything is ok",
  "fine",
  "no",
  "ok",
  "pretty good",
];
