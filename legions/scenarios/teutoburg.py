"""THE TEUTOBURG FOREST — September AD 9.

The map shows the Kalkriese narrows (the *saltus Teutoburgiensis*): a strip of
sandy ground barely a kilometre wide between the wooded Kalkrieser Berg to the
south and the Great Bog to the north.  Excavation has shown that the Germans
cut the pass with a turf rampart some 400 metres long at the foot of the hill.

Varus's column — legions XVII, XVIII and XIX, six auxiliary cohorts and three
alae of cavalry (Velleius II.117) — enters from the east, already strung out
along the track and encumbered with its baggage.  One legionary block is about
1,500 men; one warband about 1,000.
"""
from __future__ import annotations

from . import U, trace

MAP = [
    "mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm",
    "mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm",
    "mmmmmmmmmmmmmmmmmmmmmm,mmmmmmmmm",
    "m,mmmmsmmmmmmmmmmmm,,.mmmmmm,,mm",
    ",..,mmsm,mmmmmmmm,,....mmsm..,mm",
    "....,,s..,,mmmm,,.f......s...,..",
    "..f...s......,....f......s......",
    "......s..................s...f..",
    ".f....s.........f.....f..s......",
    "ff.f..sfffffffffffff.fff.sfffff.",
    "fwwf.fswwwwwwwwwwwwfffwffswwwwff",
    "wwwwwwswWWWWwwwwwwwwwwwwwswwwwww",
    "wWWwwwswWWWWWwwwWWwwwwwwwswwWWww",
    "WWWWwwwwWWWWWWwWWWWwwwwwwwwwWWWw",
    "WWWWWwwWWWWWWWWWWWWWwwwwwwwWWWWW",
    "WWWWWWWWWWWWWWWWWWWWWWwwwwWWWWWW",
]

WEST = 3     # facing WSW: the column marches west, eyes on the road


def build() -> dict:
    R, G = "rome", "germans"
    units = []

    march = dict(state="disordered", ai={"stance": "breakout"})   # strung out in column

    def legion(num, cols_rows, key):
        names = ["%s · Aquila" % num, "%s · Cohortes IV–VI" % num, "%s · Cohortes VII–X" % num]
        for i, pos in enumerate(cols_rows):
            kw = dict(look="legion_imperial", remove_traits=["testudo"])
            if i == 0:
                kw.update(traits=["eagle"], key=key, morale=9, label="Heavy Infantry · First Cohort")
            units.append(U(R, "HI", names[i], pos, WEST, **dict(march, **kw)))

    aux = dict(look="auxilia", **march)
    units.append(U(R, "HC", "Ala I Gallorum", (12, 6), WEST, look="ala", key="vala", **march))
    units.append(U(R, "MI", "Cohors I Raetorum", (13, 6), WEST, **aux))
    legion("Legio XVII", [(14, 6), (15, 6), (16, 6)], "l17")
    units.append(U(R, "BG", "Impedimenta I", (16, 7), WEST, look="baggage", **march))
    legion("Legio XVIII", [(17, 7), (18, 7), (19, 7)], "l18")
    units.append(U(R, "BG", "Impedimenta II", (20, 7), WEST, look="baggage", **march))
    units.append(U(R, "AR", "Sagittarii", (21, 7), WEST, look="sagittarii", **march))
    legion("Legio XIX", [(22, 7), (23, 7), (24, 7)], "l19")
    units.append(U(R, "MI", "Cohors II Vindelicorum", (26, 7), WEST, **aux))
    units.append(U(R, "MI", "Cohors III Gallorum", (27, 7), WEST, **aux))
    units.append(U(R, "HC", "Ala II Thracum", (28, 7), WEST, look="ala", **march))

    def warband(name, pos, facing, **kw):
        kw.setdefault("look", "german")
        units.append(U(G, "WB", name, pos, facing, traits=["woodsman"], impact=2, **kw))

    wall = {"stance": "reserve", "range": 2, "turn": 3}
    warband("Cherusci I", (9, 8), 1, ai=wall)
    warband("Cherusci II", (10, 8), 1, ai=wall)
    warband("Cherusci · Arminius' Oathsworn", (12, 8), 1, key="arm", morale=8, ai=wall,
            label="Warband · Chosen Men")
    warband("Cherusci III", (13, 8), 1, ai=wall)
    warband("Cherusci IV", (17, 11), 1)
    warband("Cherusci V", (19, 11), 1)
    warband("Marsi I", (22, 11), 1, key="seg")
    warband("Marsi II", (23, 12), 1)
    warband("Bructeri I", (27, 11), 1)
    warband("Bructeri II", (29, 11), 1)
    warband("Marsi III", (22, 2), 4)
    warband("Bructeri III", (4, 6), 0, key="ing", ai={"stance": "reserve", "range": 4, "turn": 4})
    warband("Bructeri IV", (4, 7), 0, ai={"stance": "reserve", "range": 4, "turn": 4})
    units.append(U(G, "HC", "Cheruscan Nobles", (2, 6), 0, look="german_horse", steps=3,
                   traits=["woodsman"], ai={"stance": "reserve", "range": 5, "turn": 4}))
    for i, pos in enumerate(((18, 10), (26, 10), (5, 5))):
        units.append(U(G, "SK", "Framea Youths %s" % "I II III".split()[i], pos, 1,
                       look="german_light", traits=["woodsman"]))
    # late-comers: tribes that joined once the eagles were seen to be in trouble
    warband("Chatti I", (31, 8), 3, enter=3)
    warband("Chatti II", (31, 6), 3, enter=3)
    warband("Chatti III", (0, 5), 0, enter=5)
    warband("Chatti IV", (1, 9), 0, enter=5)

    leaders = [
        dict(name="Arminius", title="Arminius, prince of the Cherusci, late of Rome's auxilia",
             side=G, unit="arm", radius=5, inspiring=True, value=4),
        dict(name="Segimer", title="Segimer, father of Arminius", side=G, unit="seg", radius=3, value=2),
        dict(name="Inguiomer", title="Inguiomerus, uncle of Arminius", side=G, unit="ing", radius=3, value=2),
        dict(name="Varus", title="P. Quinctilius Varus, legate of Germania", side=R, unit="l18",
             radius=3, value=3),
        dict(name="Vala", title="Numonius Vala, legate of horse", side=R, unit="vala", radius=3, value=2),
        dict(name="Eggius", title="L. Eggius, prefect of the camp", side=R, unit="l19", radius=3, value=2),
    ]

    return {
        "id": "teutoburg", "name": "Teutoburg Forest", "subtitle": "Give Me Back My Legions",
        "date": "September AD 9", "place": "The Kalkriese narrows, Germania",
        "teaser": "Three legions in column of march, a bog on one hand and a wooded hill on the "
                  "other. The rain has not stopped for two days. Then the forest starts to scream.",
        "difficulty": {"rome": 3, "germans": 1},
        "intro": [
            "Publius Quinctilius Varus is marching three legions to winter quarters on the Rhine "
            "when word comes of a rising to the north. The warning — and the offer to guide him "
            "there — comes from Arminius, a Cheruscan prince, Roman citizen and trusted officer "
            "of auxiliaries.",
            "The detour leads off the military road into trackless forest. For two days the "
            "column has been harried through rain and mud. Now the track squeezes between the "
            "Kalkriese hill and the Great Bog, and along the foot of the hill, hidden in the "
            "trees, the tribes have built a wall.",
        ],
        "history": "Hemmed between rampart and bog, unable to deploy, the legions were cut to "
                   "pieces over the course of the day. Varus fell on his sword. Vala rode off with "
                   "the cavalry and was hunted down. Legions XVII, XVIII and XIX were never raised "
                   "again, and Rome's frontier settled on the Rhine for four hundred years. "
                   "“Quinctilius Varus,” Augustus is said to have cried, “give me back my legions!”",
        "special": [
            {"title": "Ambush", "text": "The Germans move first. The Roman column begins strung "
             "out and disordered, facing down the track with its flank to the hill; disordered "
             "units cannot turn to meet an attack."},
            {"title": "Furor Teutonicus", "text": "German warbands add two dice, not one, when "
             "they charge."},
            {"title": "Men of the forest", "text": "German units cross forest for 1 movement "
             "point, may charge through woods, and are not penalised attacking into them."},
            {"title": "The rampart", "text": "Attacks against the turf wall lose a die and gain "
             "no charge bonus; its defenders are steadier and covered from missiles."},
            {"title": "Rain", "text": "Sodden bowstrings and shields: Roman archers roll one die "
             "fewer, and the legions cannot form testudo."},
            {"title": "Eagles", "text": "Each legion's first cohort carries its eagle. Losing "
             "one costs Rome 2 extra morale."},
            {"title": "Plunder", "text": "A warband that destroys a baggage train stops to loot "
             "it and becomes disordered."},
            {"title": "Breakout", "text": "Roman units on the western track exit may leave the "
             "map. Late tribes arrive on turns 3 and 5."},
        ],
        "victory_text": {
            "rome": "Break out: march units worth 10 morale points off the western edge of the "
                    "track — or break the tribes outright.",
            "germans": "Destroy the column: break the Roman army, or prevent the breakout before "
                       "night falls.",
            "timeout": "If the breakout has not succeeded by nightfall, the Germans win.",
        },
        "sources": ["Cassius Dio, Roman History LVI.18–22", "Velleius Paterculus II.117–119",
                    "Tacitus, Annals I.60–62", "Florus II.30",
                    "Varusschlacht Museum und Park Kalkriese, excavation reports",
                    "Peter Wells, The Battle That Stopped Rome (2003)"],
        "turns": 14, "order": ["germans", "rome"],
        "turn_note": "Each turn is roughly half an hour; each hex about 120 metres.",
        "map": {
            "rows": MAP, "theme": "forest", "north": 90, "seed": 9, "scale": "120 m",
            "tracks": [trace((31, 7), (16, 7), (16, 6), (9, 6), (8, 7), (0, 7))],
            "ramparts": [(c, 8) for c in range(9, 15)],
            "exits": {"rome": [(0, 6), (0, 7), (0, 8)]},
            "labels": [
                {"text": "THE GREAT BOG", "c": 12.0, "r": 1.3, "kind": "region"},
                {"text": "KALKRIESE HILL", "c": 12.5, "r": 13.4, "kind": "region"},
                {"text": "to the Rhine", "c": 1.6, "r": 7.9, "kind": "small"},
                {"text": "the rampart", "c": 15.6, "r": 8.35, "kind": "small"},
            ],
        },
        "sides": {
            "rome": dict(name="Rome", adjective="Roman", commander="P. Quinctilius Varus",
                         home_edge="W", palette="rome", **{"break": 23},
                         blurb="Three veteran legions, strung out and soaked, with nowhere to deploy.",
                         win_text="The tribes have had enough. Arminius's coalition melts back "
                                  "into the forest, and the legions bury their dead on the field.",
                         ai={"stance": "breakout"}),
            "germans": dict(name="The Tribes", adjective="Germanic", commander="Arminius",
                            home_edge="S", palette="germans", **{"break": 17},
                            blurb="Cherusci, Bructeri, Marsi and Chatti, sworn to one prince for one day.",
                            win_text="The column dissolves in the mud between wall and marsh. "
                                     "Three eagles are carried off into the forest.",
                            ai={"stance": "attack"}),
        },
        "mods": {"rome": [{"missile_dice": -1}]},
        "mod_labels": {"missile_dice": "Rain-soaked"},
        "victory": {
            "exit": {"side": "rome", "points": 10,
                     "text": "The eagles cut their way through. Battered but unbroken, the column "
                             "reaches open country and the road to the Rhine."},
            "timeout": {"type": "side", "winner": "germans",
                        "text": "Night falls with the column still pinned in the narrows. "
                                "By morning there will be no column."},
        },
        "units": units, "leaders": leaders,
    }
