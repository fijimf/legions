"""The LEGIONS rules engine.

A ``Game`` holds the complete state of one battle and is the single authority
on what is legal.  Front-ends and the AI talk to it through ``act()`` with
small action dicts; every action returns a list of *events* (moves, dice,
morale results, eliminations ...) that a client can animate and narrate.

Sequence of a player turn
    1. Rally phase   (automatic) reinforcements, command, resupply, rally/flee
    2. Action phase  each unit may move, then shoot or fight (open-order
                     missile troops may shoot first and move after)
    3. End turn
"""
from __future__ import annotations

import copy
import heapq
import random
import uuid
from typing import Dict, List, Optional, Tuple

from . import hexgrid as hx
from .rules import (EAGLE_VALUE, FORMED_FOOT, GLYPHS, LEADER_MOVE, MELEE_TO_HIT,
                    MISSILE_TO_HIT, MISSILE_TO_HIT_OPEN, MOUNTED, TERRAIN,
                    evade_chance, unit_template)

Pos = Tuple[int, int]


class RuleError(Exception):
    """Raised when an action is illegal."""


# ---------------------------------------------------------------------------
# Pieces
# ---------------------------------------------------------------------------
class Hex:
    __slots__ = ("t", "e", "road", "feat")

    def __init__(self, t: str, e: int = 0):
        self.t = t
        self.e = e
        self.road = False
        self.feat: Optional[str] = None      # 'rampart', 'exit:<side>', 'ford'


class Unit:
    FIELDS = ("id", "side", "type", "name", "look", "pos", "facing", "steps", "max_steps",
              "state", "moved", "moved_hexes", "attacked", "fired", "bonus_used", "ammo",
              "max_ammo", "in_command", "formation", "melee", "missile", "range", "move",
              "morale", "armor", "mclass", "value", "impact", "traits", "label", "ai",
              "post", "ai_done", "eagle", "enter")

    def __init__(self, **kw):
        for f in self.FIELDS:
            setattr(self, f, kw.get(f))

    # -- convenience ------------------------------------------------------
    def has(self, trait: str) -> bool:
        return trait in self.traits

    @property
    def open(self) -> bool:
        return "open" in self.traits

    @property
    def mounted(self) -> bool:
        return self.type in MOUNTED

    @property
    def routed(self) -> bool:
        return self.state == "routed"

    @property
    def weakened(self) -> bool:
        return self.steps * 2 <= self.max_steps

    @property
    def combat(self) -> bool:
        return "noncombat" not in self.traits

    def public(self) -> dict:
        return {
            "id": self.id, "side": self.side, "type": self.type, "name": self.name,
            "look": self.look, "label": self.label, "c": self.pos[0], "r": self.pos[1],
            "facing": self.facing, "steps": self.steps, "max": self.max_steps,
            "state": self.state, "moved": self.moved, "attacked": self.attacked,
            "fired": self.fired, "ammo": self.ammo, "maxAmmo": self.max_ammo,
            "inCommand": self.in_command, "formation": self.formation,
            "melee": self.melee, "missile": self.missile, "range": self.range,
            "move": self.move, "morale": self.morale, "armor": self.armor,
            "value": self.value, "impact": self.impact, "traits": list(self.traits),
            "eagle": bool(self.eagle),
        }


class Leader:
    FIELDS = ("id", "name", "title", "side", "unit", "radius", "inspiring", "value",
              "alive", "moved", "fate")

    def __init__(self, **kw):
        for f in self.FIELDS:
            setattr(self, f, kw.get(f))

    def public(self) -> dict:
        return {f: getattr(self, f) for f in self.FIELDS}


# ---------------------------------------------------------------------------
# The game
# ---------------------------------------------------------------------------
class Game:
    def __init__(self, scenario: dict, controllers: Optional[Dict[str, str]] = None,
                 seed: Optional[int] = None, difficulty: str = "normal"):
        self.sc = scenario
        self.id = uuid.uuid4().hex[:12]
        self.rng = random.Random(seed)
        self.difficulty = difficulty
        self.order: List[str] = list(scenario["order"])
        self.controllers = {s: "human" for s in self.order}
        if controllers:
            self.controllers.update(controllers)
        self.max_turns: int = scenario["turns"]
        self.turn = 1
        self.active = self.order[0]
        self.winner: Optional[str] = None
        self.victory: Optional[dict] = None
        self.pending: Optional[dict] = None
        self.exited = {s: 0 for s in self.order}
        self.lost_extra = {s: 0 for s in self.order}
        self.graveyard: List[dict] = []
        self.log: List[dict] = []
        self._undo: List[dict] = []
        self._uid = 0

        self._build_map(scenario["map"])
        self.units: Dict[str, Unit] = {}
        self.leaders: Dict[str, Leader] = {}
        self.reserve: List[Unit] = []
        self.occ: Dict[Pos, str] = {}
        self._build_forces(scenario)
        self.break_level = {s: scenario["sides"][s]["break"] for s in self.order}
        if difficulty == "hard":
            for s in self.order:
                if self.controllers.get(s) == "ai":
                    self.break_level[s] = int(round(self.break_level[s] * 1.15))
        self._record(self._begin_turn(first=True))

    # ------------------------------------------------------------------ setup
    def _build_map(self, m: dict) -> None:
        rows = [r.replace(" ", "") for r in m["rows"]]
        self.rows = len(rows)
        self.cols = len(rows[0])
        self.hexes: Dict[Pos, Hex] = {}
        for r, line in enumerate(rows):
            if len(line) != self.cols:
                raise ValueError("map row %d has %d hexes, expected %d" % (r, len(line), self.cols))
            for c, ch in enumerate(line):
                t, e = GLYPHS[ch]
                self.hexes[(c, r)] = Hex(t, e)
        for path in m.get("tracks", []):
            for p in path:
                self.hexes[tuple(p)].road = True
        for p in m.get("ramparts", []):
            self.hexes[tuple(p)].feat = "rampart"
        for side, hexes in m.get("exits", {}).items():
            for p in hexes:
                self.hexes[tuple(p)].feat = "exit:" + side
        self.nbrs: Dict[Pos, List[Optional[Pos]]] = {}
        for p in self.hexes:
            self.nbrs[p] = [n if n in self.hexes else None for n in hx.neighbors(p)]

    def _build_forces(self, sc: dict) -> None:
        keymap = {}
        for spec in sc["units"]:
            t = unit_template(spec["type"])
            self._uid += 1
            uid = "u%d" % self._uid
            traits = list(t["traits"]) + list(spec.get("traits", []))
            for tr in spec.get("remove_traits", []):
                if tr in traits:
                    traits.remove(tr)
            steps = spec.get("steps", t["steps"])
            u = Unit(
                id=uid, side=spec["side"], type=spec["type"], name=spec["name"],
                look=spec.get("look", spec["type"]), pos=tuple(spec["pos"]),
                facing=spec.get("facing", 1), steps=steps, max_steps=steps,
                state="good", moved=False, moved_hexes=0, attacked=False, fired=False,
                bonus_used=False, ammo=spec.get("ammo", t["ammo"]),
                max_ammo=spec.get("ammo", t["ammo"]), in_command=True, formation=None,
                melee=spec.get("melee", t["melee"]), missile=spec.get("missile", t["missile"]),
                range=spec.get("range", t["range"]), move=spec.get("move", t["move"]),
                morale=spec.get("morale", t["morale"]), armor=spec.get("armor", t["armor"]),
                mclass=spec.get("mclass", t["mclass"]), value=spec.get("value", t["value"]),
                impact=spec.get("impact", t["impact"]), traits=traits,
                label=spec.get("label", t["label"]), ai=spec.get("ai"),
                post=tuple(spec["pos"]), ai_done=False,
                eagle="eagle" in traits, enter=spec.get("enter"),
            )
            if spec.get("state"):
                u.state = spec["state"]
            if "key" in spec:
                keymap[spec["key"]] = uid
            if u.enter and u.enter > 1:
                self.reserve.append(u)
            else:
                if u.pos not in self.hexes:
                    raise ValueError("unit %s placed off map at %s" % (u.name, u.pos))
                if u.pos in self.occ:
                    raise ValueError("two units at %s (%s)" % (u.pos, u.name))
                self.units[uid] = u
                self.occ[u.pos] = uid
        for i, spec in enumerate(sc.get("leaders", [])):
            lid = "L%d" % (i + 1)
            self.leaders[lid] = Leader(
                id=lid, name=spec["name"], title=spec.get("title", ""), side=spec["side"],
                unit=keymap[spec["unit"]], radius=spec.get("radius", 3),
                inspiring=bool(spec.get("inspiring")), value=spec.get("value", 2),
                alive=True, moved=False, fate=None)

    # --------------------------------------------------------------- queries
    def other(self, side: str) -> str:
        return self.order[1] if side == self.order[0] else self.order[0]

    def unit_at(self, pos: Pos) -> Optional[Unit]:
        uid = self.occ.get(pos)
        return self.units.get(uid) if uid else None

    def side_units(self, side: str) -> List[Unit]:
        return [u for u in self.units.values() if u.side == side]

    def enemies_of(self, side: str) -> List[Unit]:
        return [u for u in self.units.values() if u.side != side]

    def leader_of(self, u: Unit) -> Optional[Leader]:
        for l in self.leaders.values():
            if l.alive and l.unit == u.id:
                return l
        return None

    def side_mod(self, side: str, key: str) -> int:
        total = 0
        for m in self.sc.get("mods", {}).get(side, []):
            if key in m and self.turn >= m.get("from_turn", 1):
                total += m[key]
        return total

    def exerts_zoc(self, u: Unit) -> bool:
        return (not u.routed) and (not u.open) and u.combat

    def front_hexes(self, u: Unit, pos: Optional[Pos] = None,
                    facing: Optional[int] = None) -> List[Pos]:
        pos = pos or u.pos
        if u.open:
            return [n for n in self.nbrs[pos] if n]
        f = u.facing if facing is None else facing
        return [n for n in (self.nbrs[pos][d] for d in hx.front_dirs(f)) if n]

    def zoc_hexes(self, u: Unit) -> List[Pos]:
        """A formed unit controls its two front and two flank hexes, not its rear."""
        nb = self.nbrs[u.pos]
        return [n for n in (nb[(u.facing + k) % 6] for k in (-1, 0, 1, 2)) if n]

    def enemy_zoc(self, side: str) -> set:
        z = set()
        for e in self.units.values():
            if e.side != side and self.exerts_zoc(e):
                z.update(self.zoc_hexes(e))
        return z

    def pinned(self, u: Unit) -> bool:
        """True if an enemy fighting unit stands in one of u's front hexes."""
        for p in self.front_hexes(u):
            o = self.unit_at(p)
            if o and o.side != u.side and o.combat and not o.routed:
                return True
        return False

    def would_react(self, e: Unit, mover: Unit, pos: Optional[Pos] = None) -> bool:
        """Would formed unit ``e`` turn to face ``mover`` arriving at ``pos``?"""
        if e.open or e.state != "good" or not e.combat or not mover.combat or mover.melee <= 0:
            return False
        d = hx.direction_to(e.pos, pos or mover.pos)
        if d is None or hx.aspect(e.facing, d) == "front":
            return False
        return not self.pinned(e)

    def _reactions(self, mover: Unit) -> List[dict]:
        """Unengaged enemy units wheel to face a unit that arrives on flank or rear."""
        ev = []
        for p in self.nbrs[mover.pos]:
            e = self.unit_at(p) if p else None
            if e is None or e.side == mover.side or not self.would_react(e, mover):
                continue
            d = hx.direction_to(e.pos, mover.pos)
            cands = [d % 6, (d - 1) % 6]

            def score(f, e=e):
                s = 0.0
                for q in self.front_hexes(e, facing=f):
                    o = self.unit_at(q)
                    if o and o.side != e.side and o.combat:
                        s += 1
                return s - 0.1 * min((f - e.facing) % 6, (e.facing - f) % 6)
            e.facing = max(cands, key=score)
            ev.append({"type": "face", "unit": e.id, "facing": e.facing, "reaction": True})
        return ev

    def losses(self, side: str) -> int:
        lost = self.lost_extra[side]
        for g in self.graveyard:
            if g["side"] == side and g["cause"] != "exited":
                lost += g["value"]
        for u in self.units.values():
            if u.side == side and u.routed:
                lost += u.value
        return lost

    def commanded(self, u: Unit) -> bool:
        if u.has("independent"):
            return True
        for l in self.leaders.values():
            if not l.alive or l.side != u.side:
                continue
            host = self.units.get(l.unit)
            if host is None or host.routed:
                continue
            if hx.distance(host.pos, u.pos) <= l.radius:
                return True
        return False

    def inspired(self, u: Unit) -> bool:
        for l in self.leaders.values():
            if l.alive and l.side == u.side and l.inspiring:
                host = self.units.get(l.unit)
                if host and not host.routed and hx.distance(host.pos, u.pos) <= l.radius:
                    return True
        return False

    def support(self, u: Unit, pos: Optional[Pos] = None) -> int:
        n = 0
        for p in self.nbrs[pos or u.pos]:
            if p:
                o = self.unit_at(p)
                if o and o is not u and o.side == u.side and not o.routed and o.combat:
                    n += 1
        return n

    def adjacent_enemies(self, u: Unit, pos: Optional[Pos] = None) -> List[Unit]:
        out = []
        for p in self.nbrs[pos or u.pos]:
            if p:
                o = self.unit_at(p)
                if o and o.side != u.side:
                    out.append(o)
        return out

    # -------------------------------------------------------------- movement
    def move_allowance(self, u: Unit) -> int:
        if u.routed:
            return 0
        if u.formation == "testudo":
            return 1
        ma = u.move
        if not u.in_command:
            ma = (ma + 1) // 2
        return ma

    def move_cost(self, u: Unit, a: Pos, b: Pos) -> Optional[int]:
        ha, hb = self.hexes[a], self.hexes[b]
        cost = TERRAIN[hb.t]["cost"][u.mclass]
        if ha.road and hb.road and hb.t != "river":
            return 1
        if cost is None:
            return None
        if u.has("woodsman") and hb.t in ("forest", "marsh"):
            cost = 1 if hb.t == "forest" else 2
        if hb.e > ha.e:
            cost += hb.e - ha.e
        if hb.feat == "rampart" and ha.feat != "rampart":
            cost += 1
        return cost

    def can_pass(self, mover: Unit, other: Unit) -> bool:
        return mover.side == other.side and (mover.open or other.open)

    def reachable(self, u: Unit) -> Dict[Pos, Tuple[int, Optional[Pos], bool]]:
        """pos -> (cost, previous hex, may_stop).  Includes the start hex."""
        out: Dict[Pos, Tuple[int, Optional[Pos], bool]] = {u.pos: (0, None, True)}
        if u.moved or u.routed or u.attacked:
            return out
        ma = self.move_allowance(u)
        if ma <= 0:
            return out
        zoc = self.enemy_zoc(u.side)
        heap = [(0, u.pos)]
        while heap:
            c, cur = heapq.heappop(heap)
            if c > out[cur][0]:
                continue
            if cur != u.pos and cur in zoc:
                continue                         # entering a ZOC ends movement
            for n in self.nbrs[cur]:
                if n is None:
                    continue
                occ = self.unit_at(n)
                if occ and (occ.side != u.side or not self.can_pass(u, occ)):
                    continue
                if cur in zoc and n in zoc:
                    continue                     # no sliding along the enemy front
                step = self.move_cost(u, cur, n)
                if step is None:
                    continue
                nc = c + step
                if nc > ma:
                    if cur == u.pos and c == 0:
                        nc = ma                  # a unit may always move one hex
                    else:
                        continue
                if n not in out or nc < out[n][0]:
                    out[n] = (nc, cur, occ is None)
                    heapq.heappush(heap, (nc, n))
        return out

    def path_to(self, reach: dict, dest: Pos) -> List[Pos]:
        path = [dest]
        while reach[path[-1]][1] is not None:
            path.append(reach[path[-1]][1])
        path.reverse()
        return path

    def auto_facing(self, u: Unit, travel_dir: Optional[int]) -> int:
        foes = [e for e in self.enemies_of(u.side) if not e.routed]
        near = min(foes, key=lambda e: hx.distance(u.pos, e.pos)) if foes else None

        def score(f):
            s = 0.0
            for p in self.front_hexes(u, facing=f):
                o = self.unit_at(p)
                if o and o.side != u.side:
                    s += 10
            if near is not None and hx.distance(u.pos, near.pos) <= 8:
                s -= hx.angle_diff(hx.facing_angle(f), hx.bearing(u.pos, near.pos)) / 40.0
            if travel_dir is not None and f in (travel_dir, (travel_dir - 1) % 6):
                s += 1.2
            if f == u.facing:
                s += 0.3
            return s
        return max(range(6), key=score)

    # ----------------------------------------------------------------- combat
    def attack_aspect(self, att_pos: Pos, dfn: Unit) -> str:
        if dfn.routed:
            return "rear"
        if dfn.open:
            return "front"
        d = hx.direction_to(dfn.pos, att_pos)
        return hx.aspect(dfn.facing, d)

    def melee_targets(self, u: Unit) -> List[Unit]:
        if u.attacked or u.fired or u.routed or not u.combat or u.melee <= 0:
            return []
        out = []
        for p in self.front_hexes(u):
            o = self.unit_at(p)
            if o and o.side != u.side:
                out.append(o)
        return out

    def melee_profile(self, att: Unit, dfn: Unit, moved: Optional[bool] = None,
                      aspect: Optional[str] = None) -> dict:
        """Dice and modifiers for ``att`` attacking ``dfn`` from its current hex."""
        ah, dh = self.hexes[att.pos], self.hexes[dfn.pos]
        at, dt = TERRAIN[ah.t], TERRAIN[dh.t]
        asp = aspect or self.attack_aspect(att.pos, dfn)
        moved = (att.moved_hexes > 0) if moved is None else moved
        mods = []
        dice = att.melee

        # charge / impact
        if att.has("charge") and moved and att.state == "good" and att.impact:
            impact = att.impact
            blocked = None
            if dh.feat == "rampart" or dt.get("fort"):
                blocked = "fortified"
            elif (dt.get("no_charge") or at.get("no_charge")) and not (
                    att.has("woodsman") and "marsh" not in (ah.t, dh.t)
                    and "stream" not in (ah.t, dh.t)):
                blocked = "broken ground"
            elif dh.e > ah.e:
                blocked = "uphill"
            if blocked is None and att.mounted and dfn.type in FORMED_FOOT \
                    and dfn.state == "good" and asp == "front" and dfn.formation != "testudo":
                impact -= 1
                if impact <= 0:
                    blocked = "steady foot"
            if blocked is None and impact > 0:
                mods.append(("Charge", impact))
        if asp == "flank":
            mods.append(("Flank attack", 1))
        elif asp == "rear":
            mods.append(("Routed foe" if dfn.routed else "Rear attack", 2))
        if self.leader_of(att):
            mods.append(("Leader", 1))
        if dfn.formation == "testudo":
            mods.append(("Foe in testudo", 1))
        if att.formation == "testudo":
            mods.append(("In testudo", -1))
        if att.state == "disordered":
            mods.append(("Disordered", -1))
        if att.weakened:
            mods.append(("Depleted", -1))
        if dh.e > ah.e:
            mods.append(("Uphill", -1))
        if dh.feat == "rampart" and ah.feat != "rampart":
            mods.append(("Rampart", -1))
        elif dt.get("fort"):
            mods.append(("Fortified", -1))
        elif dt.get("cover") and not (att.has("woodsman") or att.open):
            mods.append(("Into woods", -1))
        if at.get("mire") and not att.has("woodsman"):
            mods.append(("Mired", -1))
        dice = max(1, dice + sum(m[1] for m in mods))
        need = 4 if (dfn.routed or not dfn.combat) else MELEE_TO_HIT[dfn.armor]

        # the defender strikes back
        dmods = []
        if dfn.routed or not dfn.combat or dfn.melee <= 0 or asp == "rear":
            ddice = 0
        else:
            ddice = (dfn.melee + 1) // 2          # return blows are at half strength
            if asp == "flank":
                dmods.append(("Taken in flank", -1))
            if self.leader_of(dfn):
                dmods.append(("Leader", 1))
            if dfn.formation == "testudo":
                dmods.append(("In testudo", -1))
            if dfn.state == "disordered":
                dmods.append(("Disordered", -1))
            if dfn.weakened:
                dmods.append(("Depleted", -1))
            ddice = max(1, ddice + sum(m[1] for m in dmods))
        dneed = MELEE_TO_HIT[att.armor]

        ev = 0
        if dfn.has("evade") and dfn.state == "good":
            ev = evade_chance(att.mounted, att.open, dfn.mounted)
        return dict(dice=dice, need=need, mods=mods, ddice=ddice, dneed=dneed,
                    dmods=dmods, aspect=asp, evade=ev)

    def has_los(self, a: Pos, b: Pos) -> bool:
        if hx.distance(a, b) <= 1:
            return True
        top = max(self.hexes[a].e, self.hexes[b].e)
        for p in hx.line(a, b)[1:-1]:
            h = self.hexes.get(p)
            if h is None:
                return False
            if TERRAIN[h.t].get("blocks_los") or h.e > top:
                return False
        return True

    def can_fire(self, u: Unit) -> bool:
        return (u.missile > 0 and not u.fired and not u.attacked and not u.routed
                and (u.ammo is None or u.ammo > 0))

    def fire_targets(self, u: Unit, pos: Optional[Pos] = None) -> List[Unit]:
        if not self.can_fire(u):
            return []
        pos = pos or u.pos
        out = []
        for e in self.units.values():
            if e.side == u.side:
                continue
            if hx.distance(pos, e.pos) <= u.range and self.has_los(pos, e.pos):
                out.append(e)
        return out

    def fire_profile(self, att: Unit, dfn: Unit) -> dict:
        mods = []
        dice = att.missile
        sm = self.side_mod(att.side, "missile_dice")
        if sm:
            mods.append((self.sc.get("mod_labels", {}).get("missile_dice", "Conditions"), sm))
        if att.state == "disordered":
            mods.append(("Disordered", -1))
        if att.weakened:
            mods.append(("Depleted", -1))
        dh = self.hexes[dfn.pos]
        if TERRAIN[dh.t].get("cover") or dh.feat == "rampart":
            mods.append(("Target in cover", -1))
        dice = max(1, dice + sum(m[1] for m in mods))
        if dfn.formation == "testudo":
            mods.append(("Testudo (dice halved)", -(dice - (dice + 1) // 2)))
            dice = (dice + 1) // 2
            need = 6
        elif dfn.open:
            need = MISSILE_TO_HIT_OPEN if dfn.combat else 4
        else:
            need = MISSILE_TO_HIT[dfn.armor]
        return dict(dice=dice, need=need, mods=mods)

    def morale_target(self, u: Unit, hits: int = 0, aspect: str = "front",
                      missile: bool = False) -> Tuple[int, list]:
        mods = []
        if self.leader_of(u):
            mods.append(("Leader present", 1))
        elif self.inspired(u):
            mods.append(("Inspired", 1))
        if u.state == "disordered":
            mods.append(("Disordered", -1))
        if u.weakened:
            mods.append(("Depleted", -1))
        if hits > 1:
            mods.append(("Heavy losses", -(hits // 2)))
        if aspect == "flank":
            mods.append(("Flanked", -1))
        elif aspect == "rear":
            mods.append(("Struck in rear", -2))
        sup = self.support(u)
        if sup >= 2:
            mods.append(("Supported", 1))
        elif sup == 0:
            mods.append(("Isolated", -1))
        if missile:
            mods.append(("Missiles only", 1))
        h = self.hexes[u.pos]
        if h.feat == "rampart" or TERRAIN[h.t].get("fort"):
            mods.append(("Fortified", 1))
        sm = self.side_mod(u.side, "morale")
        if sm:
            mods.append((self.sc.get("mod_labels", {}).get("morale", "Conditions"), sm))
        return u.morale + sum(m[1] for m in mods), mods

    # ---------------------------------------------------------------- actions
    def act(self, action: dict) -> List[dict]:
        if self.winner:
            raise RuleError("The battle is over.")
        kind = action.get("type")
        if kind == "undo":
            return self._record(self._do_undo())
        if self.pending and kind != "advance":
            self.pending = None
        if kind == "end_turn":
            ev = self._end_turn()
        elif kind == "advance":
            ev = self._do_advance(bool(action.get("accept", True)))
        elif kind == "transfer":
            ev = self._do_transfer(action["leader"], action["to"])
        else:
            u = self.units.get(action.get("unit"))
            if u is None:
                raise RuleError("No such unit.")
            if u.side != self.active:
                raise RuleError("It is not that unit's turn.")
            if kind == "move":
                ev = self._do_move(u, tuple(action["to"]), action.get("facing"))
            elif kind == "face":
                ev = self._do_face(u, int(action["facing"]))
            elif kind == "melee":
                ev = self._do_melee(u, self._target(action))
            elif kind == "fire":
                ev = self._do_fire(u, self._target(action))
            elif kind == "formation":
                ev = self._do_formation(u, bool(action.get("on")))
            elif kind == "exit":
                ev = self._do_exit(u)
            else:
                raise RuleError("Unknown action %r" % kind)
        if not self.winner:
            ev += self._check_victory()
        return self._record(ev)

    def _target(self, action: dict) -> Unit:
        t = self.units.get(action.get("target"))
        if t is None:
            raise RuleError("No such target.")
        return t

    def _record(self, events: List[dict]) -> List[dict]:
        for e in events:
            if e.get("text"):
                self.log.append({"turn": self.turn, "side": e.get("side", self.active),
                                 "text": e["text"], "kind": e["type"]})
        if len(self.log) > 400:
            self.log = self.log[-400:]
        return events

    # -- undo --------------------------------------------------------------
    def _snapshot(self) -> dict:
        return dict(units=copy.deepcopy(self.units), leaders=copy.deepcopy(self.leaders),
                    occ=dict(self.occ), log_len=len(self.log))

    def _push_undo(self) -> None:
        self._undo.append(self._snapshot())
        if len(self._undo) > 12:
            self._undo.pop(0)

    def _do_undo(self) -> List[dict]:
        if not self._undo:
            raise RuleError("Nothing to undo.")
        s = self._undo.pop()
        self.units, self.leaders, self.occ = s["units"], s["leaders"], s["occ"]
        del self.log[s["log_len"]:]
        self.pending = None
        return [{"type": "undo"}]

    # -- move / face ---------------------------------------------------------
    def _place(self, u: Unit, pos: Pos) -> None:
        if self.occ.get(u.pos) == u.id:
            del self.occ[u.pos]
        u.pos = pos
        self.occ[pos] = u.id

    def _do_move(self, u: Unit, dest: Pos, facing: Optional[int] = None) -> List[dict]:
        reach = self.reachable(u)
        if dest not in reach or dest == u.pos or not reach[dest][2]:
            raise RuleError("%s cannot move there." % u.name)
        self._push_undo()
        path = self.path_to(reach, dest)
        travel = hx.direction_to(path[-2], path[-1])
        self._place(u, dest)
        u.moved = True
        u.moved_hexes = len(path) - 1
        u.facing = self.auto_facing(u, travel) if facing is None else int(facing) % 6
        return [{"type": "move", "unit": u.id, "path": [list(p) for p in path],
                 "facing": u.facing}] + self._reactions(u)

    def _do_face(self, u: Unit, facing: int) -> List[dict]:
        if u.routed or u.attacked:
            raise RuleError("%s cannot change facing now." % u.name)
        self._push_undo()
        u.facing = facing % 6
        return [{"type": "face", "unit": u.id, "facing": u.facing}]

    def can_testudo(self, u: Unit) -> bool:
        return (u.has("testudo") and u.state == "good" and not u.moved and not u.attacked
                and self.hexes[u.pos].t not in ("forest", "marsh", "stream"))

    def _do_formation(self, u: Unit, on: bool) -> List[dict]:
        if not self.can_testudo(u):
            raise RuleError("%s cannot change formation now." % u.name)
        self._push_undo()
        u.formation = "testudo" if on else None
        txt = "%s locks shields in testudo." if on else "%s opens ranks from the testudo."
        return [{"type": "formation", "unit": u.id, "formation": u.formation,
                 "text": txt % u.name, "side": u.side}]

    def transfer_targets(self, l: Leader) -> List[Unit]:
        host = self.units.get(l.unit)
        if not l.alive or l.moved or host is None:
            return []
        taken = {x.unit for x in self.leaders.values() if x.alive}
        return [u for u in self.side_units(l.side)
                if u.id not in taken and u.combat and not u.routed
                and hx.distance(u.pos, host.pos) <= LEADER_MOVE]

    def _do_transfer(self, lid: str, uid: str) -> List[dict]:
        l = self.leaders.get(lid)
        if l is None or l.side != self.active:
            raise RuleError("No such leader.")
        dest = self.units.get(uid)
        if dest is None or dest not in self.transfer_targets(l):
            raise RuleError("%s cannot ride there." % l.name)
        self._push_undo()
        frm = self.units[l.unit]
        l.unit = dest.id
        l.moved = True
        return [{"type": "transfer", "leader": l.id, "from": frm.id, "to": dest.id,
                 "side": l.side, "text": "%s rides to join %s." % (l.name, dest.name)}]

    def can_exit(self, u: Unit) -> bool:
        return self.hexes[u.pos].feat == "exit:" + u.side and not u.routed and not u.attacked

    def _do_exit(self, u: Unit) -> List[dict]:
        if not self.can_exit(u):
            raise RuleError("%s cannot leave the field here." % u.name)
        self._undo = []
        self.exited[u.side] += u.value
        l = self.leader_of(u)
        ev = [{"type": "exit", "unit": u.id, "side": u.side,
               "text": "%s breaks out of the trap and marches clear." % u.name}]
        if l:
            l.alive = False
            l.fate = "escaped"
            ev.append({"type": "leader", "leader": l.id, "fate": "escaped", "side": l.side,
                       "text": "%s escapes the field." % l.name})
        self._remove(u, "exited")
        return ev

    # -- dice ------------------------------------------------------------------
    def _roll(self, n: int) -> List[int]:
        return [self.rng.randint(1, 6) for _ in range(n)]

    def _remove(self, u: Unit, cause: str) -> None:
        if self.occ.get(u.pos) == u.id:
            del self.occ[u.pos]
        self.units.pop(u.id, None)
        self.graveyard.append({"id": u.id, "side": u.side, "name": u.name, "type": u.type,
                               "value": u.value, "cause": cause, "turn": self.turn})

    def _eliminate(self, u: Unit, cause: str, events: List[dict], by: Optional[Unit] = None) -> None:
        texts = {
            "destroyed": "%s is destroyed.",
            "cut down": "%s, hemmed in with nowhere to run, is cut down.",
            "fled": "%s flees the field.",
            "shot down": "%s collapses under the missile storm.",
        }
        events.append({"type": "elim", "unit": u.id, "cause": cause, "side": u.side,
                       "text": texts.get(cause, "%s is destroyed.") % u.name})
        if u.eagle and cause != "fled":
            self.lost_extra[u.side] += EAGLE_VALUE
            events.append({"type": "eagle", "unit": u.id, "side": u.side,
                           "text": "The eagle of %s is lost!" % u.name.split(" ·")[0]})
        l = self.leader_of(u)
        self._remove(u, cause)
        if l:
            self._leader_displaced(l, u, events, fled=(cause == "fled"))
        if by is not None and u.type == "BG" and by.has("impetuous") and by.state == "good":
            by.state = "disordered"
            events.append({"type": "state", "unit": by.id, "state": "disordered", "side": by.side,
                           "text": "%s falls to plundering the wagons." % by.name})

    def _leader_displaced(self, l: Leader, old: Unit, events: List[dict], fled: bool = False) -> None:
        roll = self.rng.randint(1, 6)
        refuge = None
        if roll > 2 or fled:
            taken = {x.unit for x in self.leaders.values() if x.alive and x is not l}
            cands = [u for u in self.side_units(l.side)
                     if u.combat and not u.routed and u.id not in taken
                     and hx.distance(u.pos, old.pos) <= LEADER_MOVE]
            if cands:
                refuge = min(cands, key=lambda u: hx.distance(u.pos, old.pos))
        if refuge is None:
            self._kill_leader(l, events, "falls with his men" if not fled else "is swept away in the rout")
        else:
            l.unit = refuge.id
            events.append({"type": "transfer", "leader": l.id, "from": old.id, "to": refuge.id,
                           "side": l.side,
                           "text": "%s escapes to %s." % (l.name, refuge.name)})

    def _kill_leader(self, l: Leader, events: List[dict], how: str = "is struck down") -> None:
        l.alive = False
        l.fate = "killed"
        self.lost_extra[l.side] += l.value
        events.append({"type": "leader", "leader": l.id, "fate": "killed", "side": l.side,
                       "unit": l.unit, "text": "%s %s!" % (l.name, how)})

    def _leader_risk(self, u: Unit, events: List[dict], missile: bool = False) -> None:
        l = self.leader_of(u)
        if not l:
            return
        if missile:
            return
        if sum(self._roll(2)) >= 12:
            self._kill_leader(l, events)

    def _apply_hits(self, u: Unit, hits: int, events: List[dict], cause: str = "destroyed",
                    by: Optional[Unit] = None) -> bool:
        """Apply step losses. Returns True if the unit survives."""
        if hits <= 0:
            return True
        u.steps -= hits
        events.append({"type": "hit", "unit": u.id, "hits": hits, "steps": max(0, u.steps)})
        if u.steps <= 0:
            self._eliminate(u, cause, events, by)
            return False
        return True

    # -- retreat & rout --------------------------------------------------------
    def _home_progress(self, side: str, pos: Pos) -> int:
        edge = self.sc["sides"][side]["home_edge"]
        c, r = pos
        return {"N": -r, "S": r, "W": -c, "E": c}[edge]

    def _at_home_edge(self, side: str, pos: Pos) -> bool:
        edge = self.sc["sides"][side]["home_edge"]
        c, r = pos
        return {"N": r == 0, "S": r == self.rows - 1, "W": c == 0, "E": c == self.cols - 1}[edge]

    def _retreat_path(self, u: Unit, threat: Pos) -> Optional[List[Pos]]:
        d0 = hx.distance(u.pos, threat)
        zoc = self.enemy_zoc(u.side)
        best, best_score = None, None
        for d in range(6):
            n = self.nbrs[u.pos][d]
            if n is None or hx.distance(n, threat) <= d0:
                continue
            if self.move_cost(u, u.pos, n) is None:
                continue
            o = self.unit_at(n)
            path = None
            if o is None:
                if n not in zoc:
                    path = [n]
            elif o.side == u.side:
                n2 = self.nbrs[n][d]
                if (n2 and self.unit_at(n2) is None and n2 not in zoc
                        and self.move_cost(u, n, n2) is not None):
                    path = [n, n2]
            if path is None:
                continue
            end = path[-1]
            foes = 0
            for p in self.nbrs[end]:
                if p:
                    q = self.unit_at(p)
                    if q and q.side != u.side and not q.routed:
                        foes += 1
            score = (-len(path) * 3 - foes * 2 + self._home_progress(u.side, end) * 0.5
                     + hx.distance(end, threat) + self.rng.random() * 0.1)
            if best_score is None or score > best_score:
                best, best_score = path, score
        return best

    def _flee_path(self, u: Unit, threat: Optional[Pos], steps: int) -> List[Pos]:
        zoc = self.enemy_zoc(u.side)
        foes = [e for e in self.enemies_of(u.side) if not e.routed]
        path: List[Pos] = []
        cur = u.pos
        seen = {cur}
        for i in range(steps):
            best, best_score = None, None
            for n in self.nbrs[cur]:
                if n is None or n in seen or n in zoc or self.unit_at(n) is not None:
                    continue
                if self.move_cost(u, cur, n) is None:
                    continue
                if i == 0 and threat is not None and hx.distance(n, threat) <= hx.distance(cur, threat):
                    continue
                near = min((hx.distance(n, e.pos) for e in foes), default=9)
                score = min(near, 5) * 2 + self._home_progress(u.side, n) * 1.5 + self.rng.random() * 0.1
                if best_score is None or score > best_score:
                    best, best_score = n, score
            if best is None:
                break
            path.append(best)
            seen.add(best)
            cur = best
        return path

    def _rout(self, u: Unit, threat: Optional[Pos], events: List[dict]) -> None:
        u.state = "routed"
        u.formation = None
        path = self._flee_path(u, threat, 4 if u.mounted else 3)
        if not path:
            self._eliminate(u, "cut down", events)
            return
        start = u.pos
        self._place(u, path[-1])
        events.append({"type": "rout", "unit": u.id, "path": [list(start)] + [list(p) for p in path],
                       "side": u.side, "text": "%s breaks and runs!" % u.name})

    def _fall_back(self, u: Unit, threat: Pos, events: List[dict], why: str = "falls back") -> bool:
        """Retreat one hex in disorder.  Returns False if the unit was destroyed."""
        path = self._retreat_path(u, threat)
        u.formation = None
        if path is None:
            u.state = "disordered"
            events.append({"type": "blocked", "unit": u.id, "side": u.side,
                           "text": "%s cannot give ground and is crushed in the press." % u.name})
            return self._apply_hits(u, 1, events, "cut down")
        start = u.pos
        self._place(u, path[-1])
        u.state = "disordered"
        u.post = u.pos                    # the line re-forms where it was driven to
        events.append({"type": "retreat", "unit": u.id, "path": [list(start)] + [list(p) for p in path],
                       "state": "disordered", "side": u.side,
                       "text": "%s %s in disorder." % (u.name, why)})
        return True

    def _morale_check(self, u: Unit, hits: int, aspect: str, threat: Pos,
                      events: List[dict], missile: bool = False) -> str:
        target, mods = self.morale_target(u, hits, aspect, missile)
        roll = self._roll(2)
        margin = sum(roll) - target
        shaken = u.state == "disordered"
        if margin <= 0:
            result = "pass"
        elif missile:
            # arrows alone unsettle and drive back, but do not rout
            result = "retreat" if (shaken or margin >= 4) else "disorder"
        elif margin >= 4 or (shaken and margin >= 2):
            result = "rout"
        else:
            result = "retreat"
        events.append({"type": "morale", "unit": u.id, "roll": roll, "target": target,
                       "result": result, "mods": mods})
        if result == "disorder":
            u.state = "disordered"
            u.formation = None
            events.append({"type": "state", "unit": u.id, "state": "disordered", "side": u.side,
                           "text": "%s is thrown into disorder." % u.name})
        elif result == "retreat":
            self._fall_back(u, threat, events, "recoils" if missile else "is driven back")
        elif result == "rout":
            self._rout(u, threat, events)
        return result

    # -- melee -------------------------------------------------------------------
    def _do_melee(self, att: Unit, dfn: Unit) -> List[dict]:
        if dfn not in self.melee_targets(att):
            raise RuleError("%s cannot attack that unit." % att.name)
        self._undo = []
        ev: List[dict] = []
        prof = self.melee_profile(att, dfn)
        att.attacked = True
        att.moved = True
        if att.open:
            att.facing = hx.facing_toward(att.pos, dfn.pos)
        origin = dfn.pos
        caught = False

        if prof["evade"]:
            roll = self.rng.randint(1, 6)
            path = None
            if roll <= prof["evade"]:
                first = self._retreat_path(dfn, att.pos)
                if first:
                    start = dfn.pos
                    self._place(dfn, first[-1])
                    second = self._retreat_path(dfn, att.pos)
                    if second:
                        self._place(dfn, second[-1])
                    path = [start] + first + (second or [])
            if path:
                dfn.facing = hx.facing_toward(dfn.pos, att.pos)
                ev.append({"type": "evade", "unit": dfn.id, "attacker": att.id, "roll": roll,
                           "need": prof["evade"], "path": [list(p) for p in path], "side": dfn.side,
                           "text": "%s charges, but %s melts away before contact." % (att.name, dfn.name)})
                if dfn.has("parthian") and dfn.missile > 0:
                    dice = self._roll(1)
                    need = self.fire_profile(dfn, att)["need"]
                    hits = sum(1 for d in dice if d >= need)
                    ev.append({"type": "fire", "attacker": dfn.id, "defender": att.id, "dice": dice,
                               "need": need, "hits": hits, "mods": [], "parthian": True,
                               "side": dfn.side,
                               "text": "%s turn in the saddle and loose a Parthian shot%s." % (
                                   dfn.name, " — it strikes home" if hits else "")})
                    if hits and self._apply_hits(att, hits, ev, "shot down"):
                        self._leader_risk(att, ev, missile=True)
                if att.id in self.units:
                    self._offer_advance(att, origin, ev)
                return ev
            caught = True

        dice_n = prof["dice"] + (1 if caught else 0)
        a_roll = self._roll(dice_n)
        d_roll = self._roll(prof["ddice"])
        a_hits = sum(1 for d in a_roll if d >= prof["need"])
        d_hits = sum(1 for d in d_roll if d >= prof["dneed"])
        mods = list(prof["mods"]) + ([("Caught evading", 1)] if caught else [])
        verb = {"front": "attacks", "flank": "crashes into the flank of",
                "rear": "falls on the rear of"}[prof["aspect"]]
        if dfn.routed:
            verb = "rides down" if att.mounted else "cuts into the fleeing"
        ev.append({"type": "melee", "attacker": att.id, "defender": dfn.id, "aspect": prof["aspect"],
                   "dice": a_roll, "need": prof["need"], "hits": a_hits, "mods": mods,
                   "ddice": d_roll, "dneed": prof["dneed"], "dhits": d_hits, "dmods": prof["dmods"],
                   "side": att.side,
                   "text": "%s %s %s: %d hit%s inflicted, %d taken." % (
                       att.name, verb, dfn.name, a_hits, "" if a_hits == 1 else "s", d_hits)})
        d_alive = self._apply_hits(dfn, a_hits, ev, "destroyed", by=att)
        a_alive = self._apply_hits(att, d_hits, ev, "destroyed", by=dfn)
        if d_alive and a_hits:
            self._leader_risk(dfn, ev)
        if a_alive and d_hits:
            self._leader_risk(att, ev)

        d_result = "gone"
        if d_alive:
            d_result = "pass"
            if a_hits > 0:
                d_result = self._morale_check(dfn, a_hits, prof["aspect"], att.pos, ev)
        held = d_alive and dfn.id in self.units and dfn.pos == origin
        if a_alive and held and d_hits > a_hits:
            self._morale_check(att, d_hits, "front", dfn.pos, ev)
        if (att.id in self.units and not att.routed and self.unit_at(origin) is None
                and att.attacked and hx.distance(att.pos, origin) == 1):
            self._offer_advance(att, origin, ev)
        return ev

    def _offer_advance(self, att: Unit, hexpos: Pos, ev: List[dict]) -> None:
        if att.routed or self.unit_at(hexpos) is not None:
            return
        if hx.distance(att.pos, hexpos) != 1 or self.move_cost(att, att.pos, hexpos) is None:
            return
        self.pending = {"type": "advance", "unit": att.id, "hex": list(hexpos)}
        if att.has("impetuous") and att.state == "good":
            ev.extend(self._do_advance(True))

    def _do_advance(self, accept: bool) -> List[dict]:
        p = self.pending
        self.pending = None
        if not p:
            raise RuleError("There is no advance to make.")
        u = self.units.get(p["unit"])
        if not accept or u is None:
            return []
        dest = tuple(p["hex"])
        if self.unit_at(dest) is not None:
            return []
        start = u.pos
        travel = hx.direction_to(start, dest)
        self._place(u, dest)
        u.moved = True
        if u.open:
            u.facing = self.auto_facing(u, travel)
        ev = [{"type": "advance", "unit": u.id, "path": [list(start), list(dest)],
               "facing": u.facing, "side": u.side}]
        if u.has("pursuit") and not u.bonus_used and u.state == "good":
            u.bonus_used = True
            u.attacked = False
            ev[0]["pursuit"] = True
        return ev + self._reactions(u)

    # -- missile fire --------------------------------------------------------------
    def _do_fire(self, att: Unit, dfn: Unit) -> List[dict]:
        if dfn not in self.fire_targets(att):
            raise RuleError("%s cannot shoot at that unit." % att.name)
        self._undo = []
        ev: List[dict] = []
        prof = self.fire_profile(att, dfn)
        att.fired = True
        att.facing = hx.facing_toward(att.pos, dfn.pos)
        if att.ammo is not None:
            att.ammo -= 1
        roll = self._roll(prof["dice"])
        hits = sum(1 for d in roll if d >= prof["need"])
        weapon = {"HA": "arrows", "AR": "arrows", "SL": "sling-stones"}.get(att.type, "javelins")
        ev.append({"type": "fire", "attacker": att.id, "defender": dfn.id, "dice": roll,
                   "need": prof["need"], "hits": hits, "mods": prof["mods"], "side": att.side,
                   "weapon": weapon,
                   "text": "%s loose %s at %s: %s." % (
                       att.name, weapon, dfn.name,
                       "no effect" if hits == 0 else "%d hit%s" % (hits, "" if hits == 1 else "s"))})
        if hits and self._apply_hits(dfn, hits, ev, "shot down", by=att):
            self._leader_risk(dfn, ev, missile=True)
            self._morale_check(dfn, hits, "front", att.pos, ev, missile=True)
        return ev

    # ------------------------------------------------------------------ turns
    def _end_turn(self) -> List[dict]:
        self._undo = []
        self.pending = None
        ev: List[dict] = []
        if self.active == self.order[-1]:
            self.turn += 1
            if self.turn > self.max_turns:
                self.turn = self.max_turns
                return self._adjudicate()
        self.active = self.other(self.active)
        ev += self._begin_turn()
        return ev

    def _begin_turn(self, first: bool = False) -> List[dict]:
        side = self.active
        ev: List[dict] = [{"type": "turn", "turn": self.turn, "side": side,
                           "text": "— Turn %d · %s —" % (self.turn, self.sc["sides"][side]["name"])}]
        for l in self.leaders.values():
            l.moved = False
        # reinforcements
        for u in [x for x in self.reserve if x.side == side and x.enter <= self.turn]:
            pos = self._free_near(u.pos, u)
            if pos is None:
                continue
            self.reserve.remove(u)
            u.pos = pos
            self.units[u.id] = u
            self.occ[pos] = u.id
            ev.append({"type": "arrive", "unit": u.id, "side": side,
                       "text": "%s arrives on the field." % u.name})
        mine = self.side_units(side)
        for u in mine:
            u.moved = u.attacked = u.fired = u.bonus_used = u.ai_done = False
            u.moved_hexes = 0
            u.in_command = self.commanded(u)
        if first:
            for u in self.enemies_of(side):
                u.in_command = self.commanded(u)
            return ev
        # resupply
        depots = [d for d in mine if d.has("supply") and not d.routed]
        for u in mine:
            if u.max_ammo and u.ammo < u.max_ammo and not u.routed:
                if any(hx.distance(u.pos, d.pos) <= 1 for d in depots):
                    u.ammo = u.max_ammo
                    ev.append({"type": "resupply", "unit": u.id, "side": side,
                               "text": "%s refill their quivers from the camel train." % u.name})
        # rally
        for u in list(mine):
            if u.id not in self.units:
                continue
            adj = [e for e in self.adjacent_enemies(u) if not e.routed and e.combat]
            if u.state == "disordered":
                if not adj and u.in_command:
                    u.state = "good"
                    ev.append({"type": "rally", "unit": u.id, "state": "good", "side": side})
                elif (not adj) or u.in_command:
                    target, _ = self.morale_target(u)
                    roll = self._roll(2)
                    if sum(roll) <= target:
                        u.state = "good"
                        ev.append({"type": "rally", "unit": u.id, "state": "good", "roll": roll,
                                   "target": target, "side": side,
                                   "text": "%s re-forms its ranks." % u.name})
            elif u.state == "routed":
                rallied = False
                if not adj and (u.in_command or self.leader_of(u)):
                    target, _ = self.morale_target(u)
                    roll = self._roll(2)
                    if sum(roll) <= target:
                        rallied = True
                        u.state = "disordered"
                        foes = [e for e in self.enemies_of(side) if not e.routed]
                        if foes:
                            near = min(foes, key=lambda e: hx.distance(u.pos, e.pos))
                            u.facing = hx.facing_toward(u.pos, near.pos)
                        ev.append({"type": "rally", "unit": u.id, "state": "disordered",
                                   "roll": roll, "target": target, "side": side, "facing": u.facing,
                                   "text": "%s rallies to the standards." % u.name})
                if not rallied:
                    if self._at_home_edge(side, u.pos):
                        self._eliminate(u, "fled", ev)
                    else:
                        path = self._flee_path(u, None, u.move)
                        if path:
                            start = u.pos
                            self._place(u, path[-1])
                            ev.append({"type": "rout", "unit": u.id, "side": side,
                                       "path": [list(start)] + [list(p) for p in path]})
                        elif adj:
                            self._eliminate(u, "cut down", ev)
                u.moved = u.attacked = True
        ev += self._check_victory()
        return ev

    def _free_near(self, pos: Pos, u: Unit) -> Optional[Pos]:
        seen, frontier = {pos}, [pos]
        for _ in range(4):
            for p in frontier:
                if p in self.hexes and self.unit_at(p) is None \
                        and TERRAIN[self.hexes[p].t]["cost"][u.mclass] is not None:
                    return p
            nxt = []
            for p in frontier:
                for n in hx.neighbors(p):
                    if n in self.hexes and n not in seen:
                        seen.add(n)
                        nxt.append(n)
            frontier = nxt
        return None

    # ---------------------------------------------------------------- victory
    def _check_victory(self) -> List[dict]:
        if self.winner:
            return []
        vic = self.sc.get("victory", {})
        ex = vic.get("exit")
        if ex and self.exited[ex["side"]] >= ex["points"]:
            return self._declare(ex["side"], "breakout", ex["text"])
        broken = [s for s in self.order if self.losses(s) >= self.break_level[s]]
        if len(broken) == 2:
            broken.sort(key=lambda s: self.losses(s) / float(self.break_level[s]))
            broken = broken[-1:]
        if broken:
            loser = broken[0]
            win = self.other(loser)
            return self._declare(win, "decisive", self.sc["sides"][win].get(
                "win_text", "The %s army breaks." % self.sc["sides"][loser]["adjective"]))
        if ex:
            # the breakout can no longer be achieved: nobody left who could leave
            side = ex["side"]
            left = sum(u.value for u in self.side_units(side) if not u.routed) + sum(
                u.value for u in self.reserve if u.side == side)
            if self.exited[side] + left < ex["points"]:
                win = self.other(side)
                return self._declare(win, "decisive", self.sc["sides"][win].get("win_text", ""))
        return []

    def _adjudicate(self) -> List[dict]:
        rule = self.sc.get("victory", {}).get("timeout", {"type": "losses"})
        if rule["type"] == "side":
            return self._declare(rule["winner"], "marginal", rule["text"])
        a, b = self.order
        fa = self.losses(a) / float(self.break_level[a])
        fb = self.losses(b) / float(self.break_level[b])
        if abs(fa - fb) < 0.12:
            return self._declare(None, "draw", rule.get(
                "draw_text", "Night falls on an undecided field."))
        win = a if fa < fb else b
        return self._declare(win, "marginal", rule.get(
            "text", "Night falls. The %s hold the advantage." % self.sc["sides"][win]["name"]))

    def _declare(self, winner: Optional[str], kind: str, text: str) -> List[dict]:
        self.winner = winner or "draw"
        self.victory = {"winner": self.winner, "kind": kind, "text": text, "turn": self.turn}
        self.pending = None
        return [{"type": "victory", "winner": self.winner, "kind": kind, "text": text,
                 "side": winner or self.active}]

    # ------------------------------------------------------------ serialising
    def unit_options(self, u: Unit) -> dict:
        reach = self.reachable(u)
        moves = []
        for p, (cost, prev, stop) in reach.items():
            if p == u.pos:
                continue
            moves.append([p[0], p[1], cost, prev[0], prev[1], 1 if stop else 0])
        melee = []
        for t in self.melee_targets(u):
            prof = self.melee_profile(u, t)
            prof["target"] = t.id
            melee.append(prof)
        fire = []
        for t in self.fire_targets(u):
            prof = self.fire_profile(u, t)
            prof["target"] = t.id
            fire.append(prof)
        l = self.leader_of(u)
        return {
            "moves": moves, "melee": melee, "fire": fire,
            "canFace": not u.routed and not u.attacked and not u.open,
            "canTestudo": self.can_testudo(u),
            "canExit": self.can_exit(u),
            "transfer": [t.id for t in self.transfer_targets(l)] if l else [],
            "ma": self.move_allowance(u),
        }

    def state(self, full: bool = False) -> dict:
        d = {
            "id": self.id, "turn": self.turn, "maxTurns": self.max_turns, "active": self.active,
            "winner": self.winner, "victory": self.victory, "pending": self.pending,
            "controllers": self.controllers, "canUndo": bool(self._undo),
            "difficulty": self.difficulty,
            "units": [u.public() for u in self.units.values()],
            "leaders": [l.public() for l in self.leaders.values()],
            "morale": {s: {"lost": self.losses(s), "break": self.break_level[s],
                           "exited": self.exited[s]} for s in self.order},
            "reserve": [{"name": u.name, "side": u.side, "turn": u.enter, "type": u.type}
                        for u in self.reserve],
            "graveyard": self.graveyard,
            "options": {},
        }
        if not self.winner and self.controllers.get(self.active) == "human":
            d["options"] = {u.id: self.unit_options(u) for u in self.side_units(self.active)
                            if not u.routed}
        if full:
            sc = self.sc
            d["scenario"] = {k: sc.get(k) for k in (
                "id", "name", "subtitle", "date", "place", "intro", "history", "aftermath",
                "special", "order", "sources", "victory_text", "turn_note")}
            d["scenario"]["sides"] = sc["sides"]
            d["scenario"]["exitGoal"] = sc.get("victory", {}).get("exit")
            m = sc["map"]
            d["map"] = {
                "cols": self.cols, "rows": self.rows,
                "hexes": [[p[0], p[1], h.t, h.e, 1 if h.road else 0, h.feat or ""]
                          for p, h in self.hexes.items()],
                "tracks": m.get("tracks", []), "labels": m.get("labels", []),
                "north": m.get("north", 90), "theme": m.get("theme", "mediterranean"),
                "rivers": m.get("rivers", []), "scale": m.get("scale", ""),
                "seed": m.get("seed", 7),
            }
            d["log"] = self.log[-120:]
        return d
