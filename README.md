# Dougset PoE Crafter

A website that helps craft items in Path of Exile 2. Paste an item, list the mods you want, and it shows what you have, what's missing, what's in the way, and whether the goal is possible on that item.

## Host it on GitHub Pages

The site is the `docs` folder and has no build step. In the repository, open **Settings > Pages**, choose **Deploy from a branch**, then pick `main` and `/docs`. On a free GitHub plan the repository has to be public.

## Work on it

Needs Node 22 or later, plus Python 3 for the local web server. There is nothing to install.

- `npm start` serves the site at http://localhost:8080
- `npm test` runs the tests
- `npm run data` downloads the latest mod and item data into `docs/data.json`. Run it after a game patch, then run the tests.

## What it covers

Weapons, armour, jewellery, quivers and jewels, from items copied in English with Ctrl+Alt+C. Desecrated mods are included. Mods that only come from essences are recognised on an item but can't be picked as a goal yet.

The game data says which mods can appear, not how likely they are, so the site shows no odds.

## Credits

Mod and item data comes from the [RePoE export](https://repoe-fork.github.io/poe2/) of the game files, which belong to Grinding Gear Games. The sample items in `tests/items.json` come from [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2) (MIT License, Copyright (c) 2020 Alexander Drozdov). This project isn't affiliated with or endorsed by Grinding Gear Games.
