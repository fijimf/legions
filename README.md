# LEGIONS

A turn-based hex-and-counter wargame of ancient battles. Two players at one
screen, or one player against the computer.

Three battles ship with it:

| Battle | Date | The problem it poses |
| --- | --- | --- |
| **Cannae** | 216 BC | Hannibal's thin centre must bend without breaking while his cavalry wins the wings and closes the pocket. |
| **Teutoburg Forest** | AD 9 | Three legions strung out on a forest track, ambushed from a rampart between a wooded hill and a bog. |
| **Carrhae** | 53 BC | A Roman square with nothing to hit, horse archers who never run dry, and cataphracts waiting for it to crack. |

## Running it

Python 3.9+ and a modern browser. There is nothing to install.

```
python3 run.py            # serves http://127.0.0.1:8216 and opens the browser
python3 run.py --port 9000 --no-browser
```

On the menu, pick a side to play the computer, **Two players** for hot-seat,
or **Watch the battle** to see the computer fight itself.

## Playing

- **Click** one of your units. Gold hexes are where it can march; red rings are
  enemies it can strike or shoot.
- **Click a hex** to move, **click an enemy** to attack. The tooltip shows the
  dice and every modifier before you commit.
- **Q / E** (or the gold handles) turn the unit. **T** locks or opens a testudo.
- **Tab** next unit, **U** undo a move, **Space** end turn, **Esc** deselect.
- Drag to pan, wheel to zoom. **Briefing** and **Rules** are in the top bar.
- Every unit carries a class emblem: shield, crossed swords, horse head, bow and
  so on. Dark emblems are close-order troops, light ones open-order, gold the
  cataphracts. Zoom out and the emblems grow to cover the blocks; zoom in and
  you see the figures. The **Rules** sheet has the full key.
- **Weather** in the top bar turns the cloud shadows, dust and rain on or off.

## The rules in one page

The full text is in the game under **Rules**. The design is original; it borrows
the conventions of the classic ancients hex games (facing, zones of control,
troop classes, army break points) rather than any one rule set.

- **Turn.** Players alternate. Each unit may move and make one attack. Open-order
  missile troops may shoot first and then move.
- **Facing.** A formed unit faces a hex corner: two front hexes, two flank, two
  rear. It attacks only to its front.
- **Zones of control.** Front and flank hexes. Entering one ends movement, and a
  unit cannot slide from one controlled hex to another.
- **Reaction.** A steady unit with no enemy to its front turns to face anyone
  arriving on its flank or rear. To roll up a line you must pin it first.
- **Melee.** Attacker rolls melee dice, defender replies with half. 5+ hits
  (4+ on unarmoured troops, 6 on cataphracts). Flank +1 die, rear +2 and no
  reply. Charges add impact dice, but not uphill, into woods, bog or works.
- **Evade.** Light troops usually slip away from slower attackers; horse archers
  shoot as they go.
- **Missiles.** Javelins 2 hexes, slings and bows 3. Woods and walls block line
  of sight. Arrows disorder and drive back but never rout on their own.
- **Morale.** Losing steps forces a 2d6 check. Fail: driven back, disordered.
  Fail badly: rout. A unit with nowhere to retreat loses another step instead.
- **Command.** Leaders command a radius. Units outside it move at half speed and
  cannot rally from rout.
- **Victory.** Destroyed and routed units, fallen leaders and lost eagles drain
  army morale. At zero the army breaks. Each battle adds its own conditions.

Troop types: heavy and medium infantry, warbands, skirmishers, slingers, archers,
heavy and light cavalry, horse archers, cataphracts, camel trains and baggage.

## The battles

**Cannae.** The plain beside the Aufidus, the river on the Roman right and the
hill town of Cannae behind the Carthaginian left. Rome fields sixteen blocks of
legions and allies two lines deep, with citizen horse by the river and allied
horse on the open flank. Carthage has a forward-bowed centre of Gauls and
Iberians, Libyan veterans held back at either end, Hasdrubal's heavy horse by
the river and Maharbal's Numidians opposite. The Volturnus wind blows dust into
Roman faces. Fourteen turns; if nobody breaks, the smaller share of losses wins.

**Teutoburg Forest.** The Kalkriese narrows: the Great Bog to the north, the
wooded Kalkrieser Berg to the south, and a sandy track between them with a turf
rampart along the foot of the hill. The Roman column of Legions XVII, XVIII and
XIX starts disordered, with baggage and auxiliaries mixed in. Cherusci hold the
rampart, more warbands wait in the woods, Bructeri block the western exit, and
Chatti arrive on turns 3 and 5. Rome wins by marching ten morale points of units
off the western edge; otherwise the tribes do.

**Carrhae.** Open steppe east of the Balissus. Crassus's fourteen cohort blocks
form a hollow square around the light troops and Publius's Gallic horse. The
Surena has ten units of horse archers, two of cataphracts, and two camel trains
that refill quivers. From turn 8 thirst lowers Roman morale. Rome wins by
surviving unbroken to nightfall.

## How it is built

```
run.py                 launcher
legions/
  hexgrid.py           hex maths: offset and axial coordinates, facing, lines
  rules.py             unit types, terrain, to-hit tables
  game.py              the rules engine and game state
  ai.py                the computer opponent
  server.py            JSON API and static files (stdlib http.server)
  scenarios/           cannae.py, teutoburg.py, carrhae.py
static/
  index.html, css/     the table, panels and parchment sheets
  js/terrain.js        paints each map to an off-screen canvas
  js/units.js          draws the unit blocks, figures and class emblems
  js/ambient.js        cloud shadows, dust, rain and other decoration
  js/main.js           camera, input, animation, dice, chronicle
tests/                 unittest suite
tools/simulate.py      computer-versus-computer balance runs
```

The server owns the rules. The browser sends an action, gets back a list of
events (moves, dice, morale results) and the new state, and animates the events.
Games live in server memory; restarting the server ends them.

The computer is a one-ply heuristic player. Each unit has a stance set by the
scenario (attack, hold, reserve, guard, harass, break out) and scores its
options on expected damage, exposure to counter-attack, terrain and command.

A scenario is a Python dict: a map drawn in text, one character per hex, plus
sides, units, leaders, special rules and victory conditions. Adding a battle
means adding a file to `legions/scenarios/` and its id to `ORDER`.

## Tests and balance

```
python3 -m unittest discover -s tests
python3 tools/simulate.py cannae 50        # computer versus computer
```

Computer-versus-computer results at the time of writing: Cannae is close to
even, Carrhae leans slightly to Parthia, and Teutoburg goes to the tribes about
three times in four. Teutoburg is meant to be the hard one for Rome.

## Sources

Web pages consulted while designing the scenarios and rules:

- Cannae: [World History Encyclopedia](https://www.worldhistory.org/battle-of-cannae/),
  [Polybius's account](https://facultystaff.richmond.edu/~wstevens/romanhistory/history222texts/polybiuscannae.pdf),
  [Polybius and Livy compared](https://johndclare.net/AncientHistory/Hannibal_Sources6.html)
- Carrhae: [World History Encyclopedia](https://www.worldhistory.org/article/1406/battle-of-carrhae-53-bce/),
  [Warfare History Network](https://warfarehistorynetwork.com/article/battle-of-carrhae-roman-disaster/),
  [HistoryNet](https://historynet.com/what-we-learned-from-the-battle-of-carrhae/)
- Teutoburg: [Livius.org on Kalkriese](https://livius.org/articles/battle/teutoburg-forest-9-ce/kalkriese),
  [Kalkrieser Berg](https://en.wikipedia.org/wiki/Kalkrieser_Berg),
  [Smithsonian Magazine](https://www.smithsonianmag.com/history/the-ambush-that-changed-history-72636736/),
  [World History Encyclopedia](https://www.worldhistory.org/article/1010/battle-of-teutoburg-forest)
- Rules conventions: [SPQR living rules](https://gmtwebsiteassets.s3.us-west-2.amazonaws.com/gbsp/SPQR_4thEdition_Living_Rules_Draft_Oct2022.pdf),
  [Simple GBoH](https://rulespal.com/simple-gboh-battle-manual/rulebook),
  [Commands & Colors: Ancients](https://www.commandsandcolors.net/ancients/the-game/main.html)

Each briefing also lists the ancient accounts and standard modern books for the
battle as further reading. Orders of battle and maps are simplified to fit a
game: unit counts, positions and terrain are representative, not surveyed.

Fonts: Cinzel and EB Garamond, both under the SIL Open Font License
(`static/fonts/OFL-NOTICE.txt`).
