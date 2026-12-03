# Open-source games

`data/open-games.json` lists open-source browser games that DigitBox plays
from their authors' own websites. They're listed at the top of the games
list, right after Minecraft (`pinned` in `lib/catalog.js`), and open at
`/projects/<slug>` in the normal game player (`components/GameFrame.js`)
like the FNAF launcher. The player's **Saves** panel credits the author and
links the license and source code.

Admins can hide or edit them from `/admin` like any built-in game.

## Rules for adding a game

1. **An open-source license.** The game's code is under a license that lets
   anyone share it (MIT, BSD, Apache, ISC, MPL, GPL, AGPL, Unlicense...).
   No "non-commercial" (CC BY-NC) or custom licenses, since DigitBox shows ads.
2. **Its own art.** No clones that use another company's characters,
   sprites or game data (Pac-Man, Mario, Duck Hunt, Quake data...).
3. **Played from the author's site.** `url` is the author's official
   https page. It must allow being framed: no `X-Frame-Options` and no
   `frame-ancestors` that excludes DigitBox. `/api/browser/check?url=...`
   tells you.
4. **Works without an account or a server that's often down.**
5. **Fine for a young audience.**

Each entry: `slug` (also the address, must not clash with another game),
`title`, `url`, `author`, `license`, `source` (code repository), `genre`,
`icon`, `hue`, `excerpt`.

Most entries come from the [Open Source Games List's playable browser
games](https://trilarion.github.io/opensourcegames/games/web.html), which
records each game's code and asset licenses.

## The list (37 games, checked December 2026)

| Game | Author | License |
| --- | --- | --- |
| [Clumsy Bird](https://ellisonleao.github.io/clumsy-bird/) | Ellison Leão and contributors | [MIT](https://github.com/ellisonleao/clumsy-bird) |
| [Tower Building](https://iamkun.github.io/tower_game/) | iamkun | [MIT](https://github.com/iamkun/tower_game) |
| [T-Rex Runner](https://wayou.github.io/t-rex-runner/) | The Chromium Authors (packaged by wayou) | [BSD-3-Clause](https://github.com/wayou/t-rex-runner) |
| [Sandspiel](https://sandspiel.club/) | Max Bittker | [MIT](https://github.com/maxbittker/sandspiel) |
| [Candy Box 2](https://candybox2.github.io/) | aniwey | [GPL-3.0](https://github.com/candybox2/candybox2.github.io) |
| [A Dark Room](https://doublespeakgames.github.io/adarkroom/) | Doublespeak Games | [MPL-2.0](https://github.com/doublespeakgames/adarkroom) |
| [3D City](https://lo-th.github.io/3d.city/index.html) | lo-th | [GPL-3.0](https://github.com/lo-th/3d.city) |
| [shapez](https://shapez.io/) | tobspr Games | [GPL-3.0](https://github.com/tobspr-games/shapez-community-edition) |
| [Matchimals](https://matchimals.fun/) | Chris and Hannah Heninger | [MIT](https://github.com/chrisheninger/matchimals.fun) |
| [Catch the Cat](https://ganlvtech.github.io/phaser-catch-the-cat/) | Ganlv | [MIT](https://github.com/ganlvtech/phaser-catch-the-cat) |
| [Astray](https://wwwtyro.github.io/Astray/) | wwwtyro | [Unlicense](https://github.com/wwwtyro/Astray) |
| [Cube Composer](https://david-peter.de/cube-composer/) | David Peter | [MIT](https://github.com/sharkdp/cube-composer) |
| [PROXX](https://proxx.app/) | Google Chrome Labs | [Apache-2.0](https://github.com/GoogleChromeLabs/proxx) |
| [Gift Grabber](https://ceva24.github.io/gift-grabber/) | Chris Evans | [Apache-2.0](https://github.com/ceva24/gift-grabber) |
| [Sokoban](https://sokobang.obfusk.dev/) | Felix C. Stegerman | [AGPL-3.0](https://github.com/obfusk/sokobang) |
| [Chroma](https://www.level7.org.uk/chroma/chroma.html) | Amf | [GPL-2.0](https://codeberg.org/osgames/chroma) |
| [Banania](https://mental-reverb.com/creations/banania/banania.html) | Benjamin Richner | [MIT](https://github.com/BenjaminRi/Banania) |
| [Minilens](https://kobuge-games.github.io/minilens/ml/) | KOBUGE Games | [GPL-3.0](https://github.com/KOBUGE-Games/minilens) |
| [Elevator Saga](https://play.elevatorsaga.com/) | Magnus Wolffelt | [MIT](https://github.com/magwo/elevatorsaga) |
| [PrimeShooter](https://www.thinkinghard.com/math/integers/PrimeShooter) | Philip Dorrell | [GPL-2.0](https://codeberg.org/osgames/primeshooter) |
| [asdf](https://timpietrusky.github.io/asdf/) | Tim Pietrusky | [MIT](https://github.com/TimPietrusky/asdf) |
| [Consomaton](https://abagames.sakura.ne.jp/16/consomaton/) | Kenta Cho (ABA Games) | [MIT](https://github.com/abagames/consomaton) |
| [Cross the Road](https://andybalaam.gitlab.io/cross-the-road/) | Andy Balaam | [AGPL-3.0](https://gitlab.com/andybalaam/cross-the-road) |
| [Sootl](https://andybalaam.github.io/sootl/) | Andy Balaam | [GPL-2.0](https://github.com/andybalaam/sootl) |
| [Breakout 71](https://breakout.lecaro.me/) | Renan Le Caro | [AGPL-3.0](https://gitlab.com/lecarore/breakout71) |
| [Alien Invasion](https://cykod.github.io/AlienInvasion/) | Cykod | [GPL-2.0 / MIT](https://github.com/cykod/AlienInvasion) |
| [Space Shooter](https://tsherif.github.io/space-shooter.c/site/) | Tarek Sherif | [MIT](https://github.com/tsherif/space-shooter.c) |
| [Radius Raid](https://jackrugile.com/radius-raid/) | Jack Rugile | [MIT](https://github.com/jackrugile/radius-raid-js13k) |
| [Achtung, die Kurve!](https://kurve.se/) | Simon Alling and Simon Lydell | [AGPL-3.0](https://github.com/SimonAlling/kurve) |
| [Fluid Table Tennis](https://anirudhjoshi.github.io/fluid_table_tennis/) | Anirudh Joshi | [MIT](https://github.com/anirudhjoshi/fluid_table_tennis) |
| [Bash Fighter](https://bashfighter.com/) | Bash Entertainment | [AGPL-3.0](https://github.com/Bash-Entertainment/bash-fighter) |
| [Bemuse](https://bemuse.ninja/) | Bemuse contributors | [AGPL-3.0](https://github.com/bemusic/bemuse) |
| [n-gon](https://landgreen.github.io/n-gon/) | Ross Landgreen | [GPL-3.0](https://github.com/landgreen/n-gon) |
| [Heroine Dusk](https://heroinedusk.com/demo/) | Clint Bellanger | [GPL-3.0](https://github.com/clintbellanger/heroine-dusk) |
| [Harmonist](https://anaseto.codeberg.page/games/harmonist/play-wasm/) | anaseto | [ISC](https://codeberg.org/anaseto/harmonist) |
| [Rapid Dominance](https://wenta.github.io/rapid-dominance/) | wenta | [Apache-2.0](https://github.com/wenta/rapid-dominance) |
| [Particle Clicker](https://particle-clicker.web.cern.ch/) | The Particle Clicker team (CERN Webfest) | [MIT](https://github.com/particle-clicker/particle-clicker) |
