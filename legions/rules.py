"""Static rules tables for LEGIONS: troop types, terrain and modifiers.

Everything a scenario designer (or a curious player) might want to tweak
lives here; the engine in ``game.py`` only interprets these tables.
"""
from __future__ import annotations

# ---------------------------------------------------------------------------
# Troop types
# ---------------------------------------------------------------------------
# steps    strength steps (the figures you see on the map thin out as they go)
# melee    dice rolled in close combat
# missile  dice rolled when shooting; range in hexes
# move     movement allowance (movement points)
# morale   2d6 roll-under target for morale checks
# armor    0 none · 1 shields/partial · 2 heavy · 3 cataphract
# mclass   movement class (see TERRAIN costs)
# value    army-morale points lost when the unit is destroyed or routed
# traits   open       open order: no facing, no flanks, no zone of control
#          evade      may slip away from slower attackers before contact
#          charge     adds `impact` dice when it moves before a melee attack
#          pursuit    may make one bonus attack after advancing into a won hex
#          impetuous  must advance after combat
#          independent never out of command
#          parthian   shoots as it evades (the "Parthian shot")
#          supply     replenishes ammunition of adjacent friends
#          noncombat  cannot attack, does not strike back
UNIT_TYPES = {
    "HI": dict(
        label="Heavy Infantry", steps=8, melee=4, move=2, morale=8, armor=2,
        mclass="heavy", value=2, traits=[],
        blurb="Close-order line infantry: legionaries, hoplites, African veterans.",
    ),
    "MI": dict(
        label="Medium Infantry", steps=7, melee=3, move=3, morale=7, armor=1,
        mclass="foot", value=2, traits=[],
        blurb="Flexible shielded foot: Spanish scutarii, auxiliary cohorts.",
    ),
    "WB": dict(
        label="Warband", steps=7, melee=3, impact=1, move=3, morale=7, armor=1,
        mclass="foot", value=2, traits=["charge", "impetuous"],
        blurb="Tribal warriors whose first rush is their best weapon.",
    ),
    "SK": dict(
        label="Skirmishers", steps=3, melee=1, missile=2, range=2, move=3, morale=6,
        armor=0, mclass="light", value=1, traits=["open", "evade"],
        blurb="Javelin-armed light troops in open order: velites, caetrati.",
    ),
    "SL": dict(
        label="Slingers", steps=3, melee=1, missile=2, range=3, move=3, morale=7,
        armor=0, mclass="light", value=1, traits=["open", "evade"],
        blurb="Expert slingers who outrange the javelin.",
    ),
    "AR": dict(
        label="Archers", steps=3, melee=1, missile=2, range=3, move=3, morale=6,
        armor=0, mclass="light", value=1, traits=["open", "evade"],
        blurb="Foot archers shooting from behind the line.",
    ),
    "HC": dict(
        label="Heavy Cavalry", steps=5, melee=3, impact=2, move=4, morale=8, armor=1,
        mclass="mounted", value=2, traits=["charge", "pursuit"],
        blurb="Shock cavalry that wins the wings and falls on flank and rear.",
    ),
    "LC": dict(
        label="Light Cavalry", steps=3, melee=2, missile=2, range=2, move=5, morale=7,
        armor=0, mclass="mounted", value=1, traits=["open", "evade", "independent"],
        blurb="Javelin-armed horse that harasses, screens and pursues.",
    ),
    "HA": dict(
        label="Horse Archers", steps=3, melee=1, missile=2, range=3, move=5, morale=7,
        armor=0, mclass="mounted", value=2, ammo=4,
        traits=["open", "evade", "independent", "parthian"],
        blurb="Steppe bowmen: ride in, loose, wheel away, and shoot as they flee.",
    ),
    "CT": dict(
        label="Cataphracts", steps=5, melee=4, impact=2, move=3, morale=9, armor=3,
        mclass="mounted", value=3, traits=["charge", "pursuit"],
        blurb="Man and horse sheathed in armour; a battering ram with lances.",
    ),
    "CM": dict(
        label="Camel Train", steps=3, melee=0, move=3, morale=5, armor=0,
        mclass="mounted", value=2, traits=["open", "supply", "noncombat"],
        blurb="A thousand camels laden with arrows. Adjacent horse archers refill their quivers.",
    ),
    "BG": dict(
        label="Baggage Train", steps=3, melee=0, move=2, morale=5, armor=0,
        mclass="wheeled", value=1, traits=["open", "noncombat"],
        blurb="Wagons, mules and camp followers. Slow, helpless and tempting.",
    ),
}

FORMED_FOOT = ("HI", "MI", "WB")
MOUNTED = ("HC", "LC", "HA", "CT", "CM")

# ---------------------------------------------------------------------------
# Terrain
# ---------------------------------------------------------------------------
# cost per movement class (None = impassable).  +1 per level climbed.
# Moving along a track (both hexes on it) always costs 1.
TERRAIN = {
    "clear":  dict(label="Open ground", cost=dict(heavy=1, foot=1, light=1, mounted=1, wheeled=1)),
    "rough":  dict(label="Scrub", cost=dict(heavy=2, foot=1, light=1, mounted=2, wheeled=2)),
    "dunes":  dict(label="Dunes", cost=dict(heavy=2, foot=2, light=1, mounted=2, wheeled=3)),
    "forest": dict(label="Forest", cost=dict(heavy=2, foot=2, light=1, mounted=3, wheeled=None),
                   cover=True, blocks_los=True, no_charge=True),
    "marsh":  dict(label="Bog", cost=dict(heavy=2, foot=3, light=2, mounted=4, wheeled=None),
                   no_charge=True, mire=True),
    "stream": dict(label="Stream", cost=dict(heavy=2, foot=2, light=2, mounted=2, wheeled=3),
                   no_charge=True, mire=True),
    "river":  dict(label="River", cost=dict(heavy=None, foot=None, light=None, mounted=None, wheeled=None)),
    "town":   dict(label="Town", cost=dict(heavy=1, foot=1, light=1, mounted=2, wheeled=1),
                   cover=True, blocks_los=True, no_charge=True, fort=True),
    "camp":   dict(label="Camp", cost=dict(heavy=1, foot=1, light=1, mounted=2, wheeled=1),
                   cover=True, no_charge=True, fort=True),
}

# Map-file glyphs: char -> (terrain, elevation)
GLYPHS = {
    ".": ("clear", 0), ",": ("rough", 0), "d": ("dunes", 0),
    "f": ("forest", 0), "m": ("marsh", 0), "s": ("stream", 0), "~": ("river", 0),
    "t": ("town", 0), "c": ("camp", 0),
    "h": ("clear", 1), "H": ("clear", 2),
    "r": ("rough", 1), "R": ("rough", 2),
    "w": ("forest", 1), "W": ("forest", 2),
    "T": ("town", 1), "D": ("dunes", 1),
}

# ---------------------------------------------------------------------------
# Combat constants
# ---------------------------------------------------------------------------
MELEE_TO_HIT = {0: 4, 1: 5, 2: 5, 3: 6}      # by defender armour
MISSILE_TO_HIT = {0: 4, 1: 5, 2: 5, 3: 6}    # by target armour (formed troops)
MISSILE_TO_HIT_OPEN = 6                       # dispersed targets are hard to hit
LEADER_MOVE = 4                               # hexes a leader may ride to a new unit
EAGLE_VALUE = 2                               # extra morale loss when an eagle falls

# Chance (in sixths) that a unit with `evade` slips away, by matchup.
def evade_chance(attacker_mounted: bool, attacker_open: bool,
                 defender_mounted: bool) -> int:
    if defender_mounted and not attacker_mounted:
        return 5            # horse outpaces foot
    if defender_mounted and attacker_mounted:
        return 4 if not attacker_open else 2
    if not defender_mounted and attacker_mounted:
        return 2            # foot skirmishers ridden down
    return 0 if attacker_open else 4   # light foot vs formed foot


def unit_template(code: str) -> dict:
    t = dict(UNIT_TYPES[code])
    t.setdefault("missile", 0)
    t.setdefault("range", 0)
    t.setdefault("impact", 0)
    t.setdefault("ammo", None)
    return t
