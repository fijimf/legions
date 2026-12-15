"""CARRHAE — June 53 BC.

Open steppe south of Carrhae (Harran) in upper Mesopotamia.  Following
Plutarch (Crassus 23-27): Crassus forms his seven legions into a hollow
square; Surena has about 9,000 horse archers, 1,000 cataphracts and a train of
1,000 camels loaded with arrows — so the Roman hope that the enemy would
shoot themselves dry never comes true.

One legionary block is half a legion (about 2,500 men); one horse-archer
block about 900 riders.
"""
from __future__ import annotations

from . import U, trace

MAP = [
    ".s,...............,,......",
    ".s,................,d.....",
    ".ss,..............ddd.....",
    "..s,...........,...dd..hh.",
    "..s...................hhh.",
    ".,s,...................h..",
    ".ms..............,........",
    ".ms,......................",
    "..s,................,,....",
    "..ss...,..................",
    "..,s..,,............hh....",
    "...s.........d.....hHh....",
    "..,s,.......ddd.....hh....",
    "..ss........,d............",
    ".,s,..d...............,d..",
    "..s..ddd..........,..ddd..",
    "..s,..d....hh.....,,..d...",
    ".,s.......hhhh............",
]

N, S, WNW, WSW, ENE, ESE = 1, 4, 2, 3, 0, 5


def build() -> dict:
    R, P = "rome", "parthia"
    units = []
    hold = {"stance": "hold"}

    # the hollow square: north face, south face, and the two short sides
    names = iter(["Legio %s · %s" % (n, h) for n in ("I", "II", "III", "IV", "V", "VI", "VII")
                  for h in ("Cohortes I–V", "Cohortes VI–X")])

    def cohorts(pos, facing, **kw):
        units.append(U(R, "HI", next(names), pos, facing, look="legion_late",
                       traits=["testudo"], ai=hold, **kw))

    for c in range(8, 13):
        cohorts((c, 6), N, **({"key": "crassus"} if c == 10 else {}))
    cohorts((12, 7), ENE)
    cohorts((12, 8), ESE)
    for c in range(12, 7, -1):
        cohorts((c, 9), S)
    cohorts((8, 8), WSW)
    cohorts((8, 7), WNW, key="cassius")

    units.append(U(R, "SK", "Levis Armatura I", (9, 7), N, look="velites_late", ai=hold))
    units.append(U(R, "SK", "Levis Armatura II", (11, 8), S, look="velites_late", ai=hold))
    units.append(U(R, "AR", "Sagittarii", (10, 7), N, look="sagittarii", ai=hold))
    units.append(U(R, "HC", "Gallic Horse of Publius", (11, 7), ENE, look="gallic_horse_rome",
                   key="publius", morale=9, label="Heavy Cavalry · Picked Gauls",
                   ai={"stance": "guard", "leash": 5}))
    units.append(U(R, "HC", "Equites I", (7, 7), WNW, look="equites_late", steps=3, value=1,
                   ai={"stance": "guard", "leash": 3}))
    units.append(U(R, "HC", "Equites II", (10, 8), S, look="equites_late", steps=3, value=1,
                   ai={"stance": "guard", "leash": 3}))

    ha_pos = [(17, 2), (18, 4), (18, 6), (18, 9), (18, 11), (17, 13),
              (20, 3), (20, 5), (20, 10), (20, 12)]
    for i, pos in enumerate(ha_pos):
        kw = {"key": "silaces"} if i == 3 else {}
        name = "Horse Archers %s" % "I II III IV V VI VII VIII IX X".split()[i]
        if i == 7:
            kw = {"key": "surena", "morale": 8}
            name = "Household Horse Archers"
        units.append(U(P, "HA", name, pos, WSW, look="horse_archer", **kw))
    units.append(U(P, "CT", "Cataphracts of the Suren", (21, 7), WSW, look="cataphract",
                   ai={"stance": "opportunist"}))
    units.append(U(P, "CT", "Cataphracts of Sakastan", (21, 8), WSW, look="cataphract",
                   ai={"stance": "opportunist"}))
    units.append(U(P, "CM", "Camel Train I", (23, 5), WSW, look="camels", ai={"stance": "train"}))
    units.append(U(P, "CM", "Camel Train II", (23, 10), WSW, look="camels", ai={"stance": "train"}))

    leaders = [
        dict(name="Surena", title="Rustaham Suren-Pahlav, the Surena", side=P, unit="surena",
             radius=6, inspiring=True, value=4),
        dict(name="Silaces", title="Silaces, satrap of Mesopotamia", side=P, unit="silaces",
             radius=3, value=2),
        dict(name="Crassus", title="M. Licinius Crassus, proconsul of Syria", side=R, unit="crassus",
             radius=4, value=3),
        dict(name="Publius", title="P. Licinius Crassus, the proconsul's son", side=R, unit="publius",
             radius=3, value=2),
        dict(name="Cassius", title="C. Cassius Longinus, quaestor", side=R, unit="cassius",
             radius=3, value=2),
    ]

    return {
        "id": "carrhae", "name": "Carrhae", "subtitle": "The Arrow Storm",
        "date": "June 53 BC", "place": "The steppe south of Carrhae, Mesopotamia",
        "teaser": "Seven legions stand in a hollow square on an empty plain. Around them ride "
                  "ten thousand horsemen who have no intention of coming within reach.",
        "difficulty": {"rome": 3, "parthia": 2},
        "intro": [
            "Marcus Licinius Crassus, the richest man in Rome, wants a conquest to set beside "
            "Caesar's and Pompey's. Ignoring advice to march through the Armenian hills, he "
            "leads seven legions straight across the Mesopotamian steppe after a Parthian army "
            "he believes is running away.",
            "It is not. At the Balissus stream the Surena lets fall the hides that cover his "
            "cataphracts' armour, and the plain flashes with steel. His horse archers flow "
            "around the Roman square. Behind them wait a thousand camels laden with arrows.",
        ],
        "history": "The legions locked shields and waited for the arrows to run out. They never "
                   "did. Publius Crassus charged out with the Gallic horse, was drawn off, "
                   "surrounded on a sandy hillock and killed; his head came back on a lance. "
                   "The army held until dusk, then fell apart in the night retreat. Some twenty "
                   "thousand died, ten thousand were taken, and Crassus was cut down at a parley.",
        "special": [
            {"title": "Quivers", "text": "Horse archers carry 4 volleys. A unit that begins its "
             "turn adjacent to a camel train is fully resupplied — protect the camels."},
            {"title": "Parthian shot", "text": "Horse archers usually evade a charge, shooting "
             "one die at their pursuers as they go."},
            {"title": "Testudo", "text": "A legion that has not yet moved may lock shields: "
             "arrows then hit only on a 6 with half the dice, but it moves 1 hex, fights with "
             "one die fewer and gives melee attackers +1 die. Cataphracts are waiting for it."},
            {"title": "Cataphracts", "text": "Armour 3: hit only on a 6. Their charge adds two "
             "dice and is only blunted, not stopped, by steady infantry."},
            {"title": "Thirst", "text": "From turn 8 the long march and the heat tell: all "
             "Roman morale checks are at −1."},
        ],
        "victory_text": {
            "rome": "Hold until nightfall without breaking — or break the Parthians by catching "
                    "their camels and cataphracts.",
            "parthia": "Break the Roman army before the sun goes down.",
            "timeout": "If the Roman army is still unbroken at nightfall, Rome wins.",
        },
        "sources": ["Plutarch, Life of Crassus 23–31", "Cassius Dio, Roman History XL.21–27",
                    "Gareth Sampson, The Defeat of Rome (2008)",
                    "Kaveh Farrokh, Shadows in the Desert (2007)"],
        "turns": 14, "order": ["parthia", "rome"],
        "turn_note": "Each turn is roughly half an hour; each hex about 200 metres.",
        "map": {
            "rows": MAP, "theme": "desert", "north": 90, "seed": 53, "scale": "200 m",
            "tracks": [trace((0, 8), (4, 8), (9, 8)), trace((10, 5), (11, 3), (12, 0))],
            "labels": [
                {"text": "BALISSUS", "c": 2.3, "r": 12.6, "kind": "river", "rot": -84},
                {"text": "to Carrhae", "c": 13.2, "r": 0.8, "kind": "small"},
                {"text": "to Zeugma", "c": 0.9, "r": 8.9, "kind": "small"},
            ],
        },
        "sides": {
            "rome": dict(name="Rome", adjective="Roman", commander="M. Licinius Crassus",
                         home_edge="N", palette="rome", **{"break": 14},
                         blurb="Thirty-five thousand legionaries with nothing to hit.",
                         win_text="The square holds. The camels are taken, the quivers run dry, "
                                  "and the Surena's riders drift away into the dusk.",
                         ai={"stance": "hold"}),
            "parthia": dict(name="Parthia", adjective="Parthian", commander="The Surena",
                            home_edge="E", palette="parthia", **{"break": 12},
                            blurb="Ten thousand riders, a thousand camels, and all the arrows in Asia.",
                            win_text="The square buckles and breaks. Across the plain the "
                                     "horsemen ride down what is left of seven legions.",
                            ai={"stance": "harass"}),
        },
        "mods": {"rome": [{"morale": -1, "from_turn": 8}]},
        "mod_labels": {"morale": "Thirst"},
        "victory": {
            "timeout": {"type": "side", "winner": "rome",
                        "text": "Night falls on an unbroken square. The Parthians do not fight "
                                "in the dark; the legions will march for the hills before dawn."},
        },
        "units": units, "leaders": leaders,
    }
