"""Builds docs/essences.json: which modifier each essence and alloy adds to each kind of item.

The game export has no essence table, so this reads Craftbench's copy of poe2db's
(CC BY-NC-SA 3.0) and matches each row to a mod in docs/data.json.

    git clone --depth 1 https://github.com/nullhex-io/craftbench
    python3 scripts/import-essences.py craftbench/data/craftdata.json
"""
import collections
import json
import pathlib
import re
import sys

DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"
RANGE = re.compile(r"\(([+-]?[\d.]+)-([+-]?[\d.]+)\)|([+-]?\d[\d.]*)")
ATTRIBUTES = re.compile(r"_(str|dex|int|str_dex|str_int|dex_int)$")


def words(text):
    text = re.sub(r"\([+-]?[\d.]+-[+-]?[\d.]+\)|[+-]?\d[\d.,]*", "#", text)
    text = re.sub(r"\s+", " ", text.replace("+#", "#").replace("\n", ", ")).lower()
    # The two sources list the halves of a hybrid mod in different orders.
    return ", ".join(sorted(text.split(", ")))


def wordings(text):
    """"Strength, Dexterity or Intelligence" means a random one of three mods."""
    pick = "Strength, Dexterity or Intelligence"
    return [text.replace(pick, x) for x in ("Strength", "Dexterity", "Intelligence")] if pick in text else [text]


def numbers(text):
    return sorted(sorted(abs(float(x)) for x in (m[0] or m[2], m[1] or m[2])) for m in RANGE.findall(text))


def item_key(base):
    if base in ("Ruby", "Emerald", "Sapphire"):
        return f"Jewels|{base}"
    if base == "Grasping_Mail" or base == "Charms" or base.endswith("Tablet"):
        return None
    attributes = ATTRIBUTES.search(base)
    name = ATTRIBUTES.sub("", base).replace("_", " ")
    return f"{name}|{attributes[1] if attributes else ''}"


source = json.loads(pathlib.Path(sys.argv[1]).read_text())
mods = json.loads((DOCS / "data.json").read_text())["mods"]
index = collections.defaultdict(list)
for mod in mods:
    index[mod["side"], words(mod["text"]), mod["level"]].append(mod)

essences, skipped = {}, collections.Counter()
for essence in source["essences"]:
    result = collections.defaultdict(list)
    for base, (row, level) in essence["bases"].items():
        key = item_key(base)
        if not key:
            continue
        entry = source["mods"][row]
        side = "prefix" if entry["a"] == "p" else "suffix"
        rolls = [t[2] for t in source["tiers"].get(str(row), {}).get(base, []) if t[0] == level]
        options = wordings(entry["t"])
        found = []
        for text in options:
            hits = index[side, words(text), level]
            if len(options) == 1:
                hits = [m for m in hits if set(m["groups"]) & set(entry["g"])]
            if rolls:
                want = sorted(sorted(map(abs, r)) for r in rolls[0])
                hits = [m for m in hits if numbers(m["text"]) == want] or hits
            if entry["k"] == "e":
                hits = [m for m in hits if m["id"].startswith(("Essence", "Alloy"))] or hits
            found += hits[:1]
        if len(found) == len(options):
            for mod in found:
                result[mod["id"]].append(key)
        else:
            skipped[essence["name"]] += 1
    if result:
        essences[essence["name"]] = result

(DOCS / "essences.json").write_text(json.dumps({
    "source": "poe2db.tw via github.com/nullhex-io/craftbench",
    "license": "CC BY-NC-SA 3.0, https://creativecommons.org/licenses/by-nc-sa/3.0/",
    "changes": "Matched to the mod ids in the game files and regrouped by essence. Left out unsupported items.",
    "essences": essences,
}, separators=(",", ":")))
print(f"{len(essences)} essences; rows without a match: {dict(skipped)}")
