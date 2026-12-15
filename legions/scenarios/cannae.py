"""CANNAE — 2 August 216 BC.

The map is turned 45 degrees from true north so that the two battle lines run
across the screen: the Romans (who actually faced south-west) are at the top,
Hannibal at the bottom, and the Aufidus covers the left-hand flank.  The
compass rose on the map shows where true north lies.

Strengths follow Polybius III.113-114: some 70,000 Roman and allied foot on
the field (55,000 in the line, 15,000 light) with 6,000 horse, against
40,000 Carthaginian foot and 10,000 horse.  One infantry block is roughly
3,500 men; one cavalry block roughly 2,000.
"""
from __future__ import annotations

from . import U

MAP = [
    "c~~...........cc..........",
    "c~~,......................",
    ".~~.....................,.",
    "~~,.......................",
    "~~........................",
    "~~,.......................",
    ".~~....................,..",
    ".~~,...................,,.",
    ",~~.......................",
    "~~,.......................",
    "~~........................",
    "~~,.......................",
    ".~~.......................",
    ".~~,................hh....",
    ",~~................hhHh...",
    "~~,...............hhHTHh..",
    "~~...,............,hhHhh..",
    "~~,..,,............,hhh...",
]

S, N = 4, 1   # facings: Romans look south, Carthaginians north


def build() -> dict:
    units = []
    R, C = "rome", "carthage"

    # ---- Rome: the great infantry mass, deployed deep rather than wide ----
    front = ["Socii · Latini", "Socii · Etrusci", "Legio I", "Legio II",
             "Legio III", "Legio IV", "Socii · Campani", "Socii · Umbri"]
    rear = ["Socii · Samnites", "Socii · Marsi", "Legio V", "Legio VI",
            "Legio VII", "Legio VIII", "Socii · Apuli", "Socii · Lucani"]
    for i, n in enumerate(front):
        look = "legion" if n.startswith("Legio") else "socii"
        units.append(U(R, "HI", n, (7 + i, 3), S, look=look, key="rf%d" % i))
    for i, n in enumerate(rear):
        look = "legion" if n.startswith("Legio") else "socii"
        units.append(U(R, "HI", n, (7 + i, 2), S, look=look, morale=7,
                       label="Heavy Infantry (levies)"))
    for i, c in enumerate((7, 9, 12, 14)):
        units.append(U(R, "SK", "Velites %s" % "I II III IV".split()[i], (c, 4), S, look="velites"))
    units.append(U(R, "HC", "Equites Romani", (5, 3), S, look="equites", key="req"))
    units.append(U(R, "HC", "Equites Sociorum I", (16, 3), S, look="equites", key="soc"))
    units.append(U(R, "HC", "Equites Sociorum II", (17, 3), S, look="equites"))

    # ---- Carthage: a crescent of Celts and Iberians, Africans held back ----
    centre = [("Celts · Insubres I", "WB", "gaul", 7, 12), ("Iberians · Scutarii I", "MI", "iberian", 8, 12),
              ("Celts · Boii I", "WB", "gaul", 9, 11), ("Celts · Insubres II", "WB", "gaul", 10, 11),
              ("Iberians · Scutarii II", "MI", "iberian", 11, 11), ("Celts · Boii II", "WB", "gaul", 12, 11),
              ("Iberians · Scutarii III", "MI", "iberian", 13, 12), ("Celts · Insubres III", "WB", "gaul", 14, 12)]
    for i, (n, t, look, c, r) in enumerate(centre):
        units.append(U(C, t, n, (c, r), N, look=look, key="cc%d" % i, ai={"stance": "hold"}))
    for i, (c, r) in enumerate(((6, 13), (6, 14), (15, 13), (15, 14))):
        units.append(U(C, "HI", "Libyan Veterans %s" % "I II III IV".split()[i], (c, r), N,
                       look="african", melee=5, morale=9, value=3, label="Veteran Heavy Infantry",
                       ai={"stance": "reserve", "range": 3, "turn": 5}))
    units.append(U(C, "SL", "Balearic Slingers", (11, 9), N, look="balearic"))
    units.append(U(C, "SK", "Libyan Javelinmen I", (8, 9), N, look="libyan_light"))
    units.append(U(C, "SK", "Libyan Javelinmen II", (13, 9), N, look="libyan_light"))
    units.append(U(C, "HC", "Iberian Horse", (3, 12), N, look="iberian_horse", key="hc0"))
    units.append(U(C, "HC", "Gallic Horse I", (4, 12), N, look="gallic_horse"))
    units.append(U(C, "HC", "Gallic Horse II", (5, 12), N, look="gallic_horse"))
    units.append(U(C, "LC", "Numidians I", (17, 12), N, look="numidian"))
    units.append(U(C, "LC", "Numidians II", (18, 12), N, look="numidian", key="num"))
    units.append(U(C, "LC", "Numidians III", (19, 12), N, look="numidian"))

    leaders = [
        dict(name="Hannibal", title="Hannibal Barca, strategos of Carthage", side=C, unit="cc3",
             radius=5, inspiring=True, value=4),
        dict(name="Hasdrubal", title="Hasdrubal, commander of the heavy horse", side=C, unit="hc0",
             radius=3, value=2),
        dict(name="Maharbal", title="Maharbal, commander of the Numidians", side=C, unit="num",
             radius=3, value=2),
        dict(name="Paullus", title="L. Aemilius Paullus, consul", side=R, unit="req",
             radius=3, value=3),
        dict(name="Varro", title="C. Terentius Varro, consul commanding", side=R, unit="soc",
             radius=3, value=2),
        dict(name="Servilius", title="Cn. Servilius Geminus, proconsul", side=R, unit="rf3",
             radius=4, value=2),
    ]

    return {
        "id": "cannae", "name": "Cannae", "subtitle": "Hannibal's Masterpiece",
        "date": "2 August 216 BC", "place": "The plain of the Aufidus, Apulia",
        "teaser": "Eight legions march into a crescent of Celts and Iberians. On the wings, "
                  "Hasdrubal's horsemen are already moving.",
        "difficulty": {"rome": 3, "carthage": 2},
        "intro": [
            "Two summers into his invasion of Italy, Hannibal has destroyed Roman armies at the "
            "Trebia and Lake Trasimene. Rome answers with the largest army it has ever fielded: "
            "eight legions and as many allied alae, some eighty thousand men, under the consuls "
            "Varro and Paullus.",
            "On the level ground beside the Aufidus, Varro packs his infantry into an unusually "
            "deep, narrow mass, meaning to punch straight through the Carthaginian centre. "
            "Hannibal offers him exactly that centre: a thin, forward-bowed line of Celts and "
            "Iberians, with his African veterans held back on either end and his superior "
            "cavalry massed on the wings.",
        ],
        "history": "The Roman horse by the river was swept away in minutes. As the legions drove "
                   "the Celts and Iberians back, the crescent inverted into a pocket; the Africans "
                   "wheeled inward against both flanks, and Hasdrubal's returning cavalry closed "
                   "the rear. Polybius says seventy thousand Romans died; Livy, forty-eight "
                   "thousand. Paullus fell on the field. Hannibal lost fewer than six thousand.",
        "special": [
            {"title": "The Volturnus", "text": "A hot south-east wind drives dust into Roman "
             "faces: Roman missile troops roll one die fewer (never less than one)."},
            {"title": "The crescent", "text": "Units driven back in melee retreat instead of "
             "dying — give ground with the centre and you buy time for the wings."},
            {"title": "No way out", "text": "A unit that must retreat but is hemmed in by enemy "
             "units and zones of control loses an extra step instead. This is how armies die."},
        ],
        "victory_text": {
            "rome": "Break the Carthaginian army (drive its morale to zero) — the surest way is "
                    "to smash the centre before the trap closes.",
            "carthage": "Break the Roman army. Win the cavalry fight, hold the centre long "
                        "enough, and close the pocket.",
            "timeout": "If neither army has broken at dusk, the side that has lost the smaller "
                       "share of its morale holds the field.",
        },
        "sources": ["Polybius, Histories III.107–118", "Livy, Ab Urbe Condita XXII.44–50",
                    "Adrian Goldsworthy, Cannae (2001)", "Gregory Daly, Cannae: The Experience of Battle (2002)"],
        "turns": 14, "order": ["carthage", "rome"],
        "turn_note": "Each turn is roughly twenty minutes; each hex about 150 metres.",
        "map": {
            "rows": MAP, "theme": "mediterranean", "north": 135, "seed": 216,
            "scale": "150 m",
            "labels": [
                {"text": "AUFIDUS", "c": 1.0, "r": 8.5, "kind": "river", "rot": -86},
                {"text": "Cannae", "c": 21.2, "r": 16.3, "kind": "town"},
                {"text": "Roman camp", "c": 14.5, "r": 0.9, "kind": "small"},
                {"text": "Greater camp", "c": 0.2, "r": 2.0, "kind": "small"},
            ],
        },
        "sides": {
            "rome": dict(name="Rome", adjective="Roman", commander="Varro & Paullus",
                         home_edge="N", palette="rome", **{"break": 20},
                         blurb="Eight legions and their allies — the largest army Rome has ever raised.",
                         win_text="The Carthaginian line tears open. Hannibal's army streams south, "
                                  "and the road to ending the war lies open.",
                         ai={"stance": "attack"}),
            "carthage": dict(name="Carthage", adjective="Carthaginian", commander="Hannibal Barca",
                             home_edge="S", palette="carthage", **{"break": 19},
                             blurb="Fewer men, far better horse, and the finest general of the age.",
                             win_text="The pocket closes. The legions, packed too tight to lift "
                                      "their swords, are cut down where they stand.",
                             ai={"stance": "attack"}),
        },
        "mods": {"rome": [{"missile_dice": -1}]},
        "mod_labels": {"missile_dice": "Dust in their eyes"},
        "victory": {"timeout": {"type": "losses"}},
        "units": units, "leaders": leaders,
    }
