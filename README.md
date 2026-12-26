# Dougset PoE Crafter

A website that helps craft items in Path of Exile 2. Paste an item, list the mods you want, and it shows what you have, what's missing, what's in the way, and whether the goal is possible on that item. Then it works out the cheapest route with odds and cost, and lets you try it on a practice bench.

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

Weapons, armour, jewellery, quivers and jewels, from items copied in English with Ctrl+Alt+C. Desecrated mods can be set as goals, but the route can't reach them.

The route uses orbs, omens, essences and alloys. It leaves out fracturing, desecration, corruption and Forgemarks. The practice bench also has Fracturing Orbs and the Omen of Whittling.

## How good the numbers are

- **Most odds are measured, but not all.** The game files say which mods can appear, not how likely they are. `docs/weights.json` holds the Prohibited Library's community measurements, made before game version 1.0, so some may have changed. Jewels, Grasping Mail and a few other bases have none, and some weapon mods are missing. `docs/weights.js` fills those gaps with a rough guess, and the page says how many.
- **Costs follow from the odds.** The tests play the route on full items and check that the average cost is within 15% of what the site promised, using the same odds.
- **One rule is an assumption.** A Perfect Essence needs an open slot on its side, or the omen that removes a mod from that side.

## Credits

Mod and item data comes from the [RePoE export](https://repoe-fork.github.io/poe2/) of the game files, which belong to Grinding Gear Games. `docs/essences.json` is adapted from [poe2db](https://poe2db.tw) through [Craftbench](https://github.com/nullhex-io/craftbench) and is licensed [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/), so it can't be used commercially. The odds in `docs/weights.json` are the [Prohibited Library](https://discord.gg/3VxKY6gt7j)'s research, compiled by Krakenbul and read from Craftbench's copy. They aren't covered by any licence in this repository. Prices come from [poe.ninja](https://poe.ninja). The sample items in `tests/items.json` come from [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2) (MIT License, Copyright (c) 2020 Alexander Drozdov). This project isn't affiliated with or endorsed by Grinding Gear Games.
