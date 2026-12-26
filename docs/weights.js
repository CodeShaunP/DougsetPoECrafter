// A rough guess at how likely a mod is, for the ones weights.json has no measurement for.
//
// The game files only say whether a mod can appear. This follows the general pattern: most
// mods are equally likely at every tier, while damage, critical and speed mods get much
// rarer towards Tier 1. It uses the same scale as the measured weights.

const FLAT = 1000;
// From Tier 1 downwards; every later tier is FLAT.
const STEEP = [25, 50, 100, 200, 400];
const MEDIUM = [125, 250, 500, 750];

const RULES = [
  [/^\(?[\d.]+(-[\d.]+\))?% increased Physical Damage/, STEEP],
  [/^Adds .* Damage$/, STEEP],
  [/to Level of /, MEDIUM],
  [/Critical/, MEDIUM],
  [/(Attack|Cast) Speed/, MEDIUM],
  [/(increased|more) .*Damage|Damage as Extra/, MEDIUM],
];

/** tier is 1 for the best tier of the mod on this base. */
export function guessWeight(mod, tier) {
  if (/to Chaos Resistance/.test(mod.text)) return 250;
  const rule = RULES.find(([pattern]) => pattern.test(mod.text));
  return rule?.[1][tier - 1] ?? FLAT;
}
