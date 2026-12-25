// How likely each mod is, relative to the others.
//
// The game files only say whether a mod can appear. Measured weights exist, but they belong
// to the Prohibited Library community and need its permission, so this is a rough stand-in
// built from what is publicly known about them: most mods are equally likely at every tier,
// while damage, critical and speed mods get much rarer towards Tier 1.
// To use measured weights, replace weightOf and nothing else.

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
export function weightOf(mod, tier) {
  if (/to Chaos Resistance/.test(mod.text)) return 250;
  const rule = RULES.find(([pattern]) => pattern.test(mod.text));
  return rule?.[1][tier - 1] ?? FLAT;
}
