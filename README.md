# Dougset PoE Crafter

A website that helps craft items in Path of Exile 2. Paste an item, list the mods you want, and it shows what you have, what's missing, what's in the way, and whether the goal is possible on that item. Then it works out the cheapest route with odds and cost, shows your chance of finishing within a budget and what bad luck could cost, compares that with buying the item finished, and lets you try it on a practice bench. You can save crafts to come back to, or send someone a link to one.

## How it's hosted

GitHub Actions publishes the `docs` folder to GitHub Pages on every push to `main`, and every three hours to pick up new prices and game data. The tests have to pass first. If new game data fails them, the saved copy in `docs/data.json` is published instead. The same goes for prices.

This needs one setting, once: in **Settings > Pages**, set **Source** to **GitHub Actions**. On a free GitHub plan the repository also has to be public.

## Work on it

Needs Node 22 or later, plus Python 3 for the local web server. There is nothing to install.

- `npm start` serves the site at http://localhost:8080
- `npm test` runs the tests
- `npm run data` downloads the latest mod and item data into `docs/data.json`. Run it after a game patch, then run the tests.
- `npm run prices` downloads current prices into `docs/prices.json`
- `scripts/import-essences.py` rebuilds the essence table. It isn't automatic, so run it after a patch that changes essences.
- `scripts/import-weights.py` rebuilds the measured odds from the same source. It isn't automatic either.

## What it covers

Weapons, armour, jewellery, quivers and jewels, from items copied in English with Ctrl+Alt+C. Desecrated mods, corrupted enchantments and mods that only come from an essence or alloy can be goals too.

The route uses orbs, omens, essences, alloys, Fracturing Orbs, bones and Vaal Orbs. It leaves out Forgemarks, Altered Collarbones, the Essence of the Abyss and corrupting an item twice. The practice bench also has the Omen of Whittling.

## Saved crafts and links

There is no server, so saved crafts stay in the browser they were saved in. A share link carries the whole craft after the `#` in the address, which browsers don't send to the web host. It leaves out the budget and the price of a finished item. Goals are stored as the game's mod ids rather than tier numbers, so a patch that adds a tier doesn't change them. `docs/crafts.js` has the details.

## How good the numbers are

- **Most odds are measured, but not all.** The game files say which mods can appear, not how likely they are. `docs/weights.json` holds the Prohibited Library's community measurements, made before game version 1.0, so some may have changed. Jewels, Grasping Mail and a few other bases have none, and some weapon mods are missing. `docs/weights.js` fills those gaps with a rough guess, and the page says how many.
- **Costs follow from the odds.** The tests play the route on full items and check that the average cost is within 15% of what the site promised, using the same odds. They check the budget odds the same way, to within 6 percentage points.
- **Budget odds follow the cheapest route on average.** The site plays that route up to 5,000 times and counts how often it finishes within the budget. A different route could suit a tight budget better, and the site doesn't look for one.
- **You enter the price of a finished item yourself.** Grinding Gear Games' [developer rules](https://www.pathofexile.com/developer/docs) (checked December 2026) list no trade search for Path of Exile 2, and forbid reverse-engineering anything they don't document. When crafting and buying are within 15% of each other, the site calls it too close, because that's how exact the average cost is.
- **Bones and Vaal Orbs use players' own counts.** The game doesn't publish these odds. How often a bone offers desecrated-only mods comes from one player's count of 563 reveals on rings, reported by [ExileDesk](https://exiledesk.com/en/blog/arcane-surge-desecrated-gloves/), and the site uses it for every item. Those mods are treated as equally likely, although they probably aren't. A Vaal Orb's four outcomes are treated as equally likely too, which matches players' tests.
- **Very hard goals can be simplified.** If checking fracturing and every use of desecration takes too long, the page shows the route without them and says so.
- **Some essence rules are assumptions.** A Perfect Essence needs an open slot on its side, or the omen that removes a mod from that side. The essences “of the Infinite” pick Strength, Dexterity or Intelligence with equal chances. The Essence of the Breach, which adds a fractured mod, can’t be used on an item that already has one.

## Credits

Mod and item data comes from the [RePoE export](https://repoe-fork.github.io/poe2/) of the game files, which belong to Grinding Gear Games. The odds and essence data have their own license, described in [DATA-LICENSE.md](DATA-LICENSE.md): it requires credit and doesn't allow commercial use. Prices come from [poe.ninja](https://poe.ninja). The sample items in `tests/items.json` come from [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2) (MIT License, Copyright (c) 2020 Alexander Drozdov). Items are drawn in CSS and SVG made for this site, with no art from the game. Their lettering is [Alegreya Sans SC](https://github.com/huertatipografica/Alegreya-Sans), under the [SIL Open Font License](docs/fonts/OFL.txt). This project isn't affiliated with or endorsed by Grinding Gear Games.
