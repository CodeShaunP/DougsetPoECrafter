"""Builds docs/weights.json: how likely each modifier is on each kind of item.

The weights are the Prohibited Library's, read from the copy that Craftbench ships.
The Library allows their use under CC BY-NC-SA 3.0, so keep the credit, license and changes in the output.

    git clone --depth 1 https://github.com/nullhex-io/craftbench
    python3 scripts/import-weights.py craftbench/data/craftdata.json
"""
import collections
import json
import pathlib
import re
import sys

DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"
RANGE = re.compile(r"\(([+-]?[\d.]+)-([+-]?[\d.]+)\)|([+-]?\d[\d.]*)")
ATTRIBUTES = re.compile(r"_(str|dex|int|str_dex|str_int|dex_int)$")
# Off-hands have one attribute type each, which the source leaves out of the name.
OFFHANDS = {"Tower_Shields": "str", "Targes": "str_dex", "Crest_Shields": "str_int", "Bucklers": "dex", "Foci": "int"}
NOT_COVERED = ("Grasping_Mail", "Charms", "Ruby", "Emerald", "Sapphire")


def words(text):
    text = re.sub(r"\([+-]?[\d.]+-[+-]?[\d.]+\)|[+-]?\d[\d.,]*", "#", text)
    lines = re.split(r"\n|, ", text.replace("+#", "#"))
    return ", ".join(sorted(re.sub(r"\s+", " ", line).strip().lower() for line in lines))


def numbers(text):
    return sorted(sorted(abs(float(x)) for x in (m[0] or m[2], m[1] or m[2])) for m in RANGE.findall(text))


def attributes_of(tags):
    hit = next((re.match(r"^((?:str|dex|int)(?:_(?:dex|int))*)_armour$", t) for t in tags if t.endswith("_armour") and re.match(r"^(str|dex|int)", t)), None)
    return hit[1] if hit else ""


def can_spawn(mod, tags):
    return next((weight for tag, weight in mod["spawn"] if tag in tags), 0) > 0


source = json.loads(pathlib.Path(sys.argv[1]).read_text())
data = json.loads((DOCS / "data.json").read_text())

tag_sets = collections.defaultdict(set)
for item_class, bases in data["bases"].items():
    for base in bases.values():
        if base["domain"] == "item":
            tag_sets[f"{item_class}|{attributes_of(base['tags'])}"].add(frozenset(base["tags"]))

index = collections.defaultdict(list)
for mod in data["mods"]:
    if mod["domain"] == "item":
        index[mod["side"], words(mod["text"]), mod["level"]].append(mod)

weights = collections.defaultdict(dict)
report = collections.Counter()
unmatched, unknown_items = collections.Counter(), set()
for row, bases in source["tiers"].items():
    entry = source["mods"][int(row)]
    if entry["k"] != "n":
        continue
    side = "prefix" if entry["a"] == "p" else "suffix"
    for base, tiers in bases.items():
        if base in NOT_COVERED or base.endswith("Tablet"):
            continue
        hit = ATTRIBUTES.search(base)
        attributes = OFFHANDS.get(base) or (hit[1] if hit else "")
        key = f"{ATTRIBUTES.sub('', base).replace('_', ' ')}|{attributes}"
        if key not in tag_sets:
            unknown_items.add(key)
            continue
        for level, weight, rolls in tiers:
            if weight < 0:
                report["not measured"] += 1
                continue
            hits = [m for m in index[side, words(entry["t"]), level] if any(can_spawn(m, tags) for tags in tag_sets[key])]
            want = sorted(sorted(map(abs, r)) for r in rolls)
            hits = [m for m in hits if numbers(m["text"]) == want] or hits
            if not hits:
                unmatched[entry["t"], base] += 1
            for mod in hits:
                if weights[key].setdefault(mod["id"], weight) != weight:
                    report["conflict"] += 1
            report["matched" if hits else "unmatched"] += 1

(DOCS / "weights.json").write_text(json.dumps({
    "source": "Prohibited Library (https://discord.gg/3VxKY6gt7j), via github.com/nullhex-io/craftbench",
    "author": "Prohibited Library, compiled by Krakenbul",
    "license": "CC BY-NC-SA 3.0, https://creativecommons.org/licenses/by-nc-sa/3.0/",
    "changes": "Matched to the mod ids in the game files and regrouped by item type. Left out unmeasured mods and unsupported items. The weights themselves are unchanged from Craftbench's copy, which fills some gaps on a few weapon types with weights from similar weapons.",
    "note": "Community measurements made before game version 1.0.",
    "weights": {key: weights[key] for key in sorted(weights)},
}, separators=(",", ":")))
print(dict(report), "unknown items:", unknown_items)
print("unmatched:", unmatched.most_common(15))
