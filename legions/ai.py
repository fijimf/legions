"""The computer opponent.

A one-ply, heuristic commander.  Each call to :func:`step` activates a single
unit (move, turn, shoot or fight, follow up) so that a client can animate the
turn piece by piece.  There is no look-ahead and no cheating: the AI sees the
same board and rolls the same dice as a human player.

Every unit acts according to a *stance*, set per side or per unit by the
scenario:

    attack       close with the enemy and fight
    hold         stay within a hex of its post; fight what comes to it
    reserve      hold until the enemy is close (or a given turn), then attack
    guard        cavalry tethered to a post: sortie, then come home
    opportunist  shock cavalry that waits for a soft target
    harass       (all missile troops) shoot, keep out of reach, fetch arrows
    breakout     march for the exit, cutting through whatever blocks the road
    train        baggage and camels: keep away from trouble
"""
from __future__ import annotations

import heapq
from typing import Dict, List, Optional, Tuple

from . import hexgrid as hx
from .game import Game, RuleError, Unit
from .rules import TERRAIN

Pos = Tuple[int, int]


def step(game: Game) -> Tuple[List[dict], bool]:
    """Run one AI activation.  Returns (events, turn_finished)."""
    if game.winner:
        return [], True
    brain = Brain(game, game.active)
    if game.pending:
        return game.act({"type": "advance", "accept": False}), False
    ev = brain.leaders()
    if ev:
        return ev, False
    u = brain.next_unit()
    if u is None:
        return game.act({"type": "end_turn"}), True
    uid = u.id
    try:
        events = brain.activate(u)
    except RuleError:                    # never let a bad idea stall the turn
        events = []
    if game.pending and not game.winner:
        events += game.act({"type": "advance", "accept": False})
    if uid in game.units:
        game.units[uid].ai_done = True
    return events, False


def play_turn(game: Game) -> List[dict]:
    """Play the whole of the active side's turn (used by tests and simulations)."""
    out: List[dict] = []
    side = game.active
    for _ in range(400):
        ev, done = step(game)
        out += ev
        if done or game.winner or game.active != side:
            break
    return out


class Brain:
    def __init__(self, game: Game, side: str):
        self.g = game
        self.side = side
        self.cfg = game.sc["sides"][side].get("ai", {})
        self.noise = 7.0 if game.difficulty == "easy" else 0.5
        self.foes = [e for e in game.enemies_of(side) if not e.routed]
        self.threats = [e for e in self.foes if e.combat and e.melee >= 2]
        self.reach = {e.id: self._reach(e) for e in self.foes}

    # ------------------------------------------------------------ utilities
    def _reach(self, e: Unit) -> int:
        ma = 1 if e.formation == "testudo" else e.move
        return ma + 1

    def refresh(self) -> None:
        self.foes = [e for e in self.g.enemies_of(self.side) if not e.routed]
        self.threats = [e for e in self.foes if e.combat and e.melee >= 2]
        self.reach = {e.id: self._reach(e) for e in self.foes}

    def nearest(self, pos: Pos, pool: Optional[List[Unit]] = None) -> Tuple[Optional[Unit], int]:
        pool = self.foes if pool is None else pool
        best, bd = None, 99
        for e in pool:
            d = hx.distance(pos, e.pos)
            if d < bd:
                best, bd = e, d
        return best, bd

    def stance(self, u: Unit) -> str:
        cfg = u.ai or self.cfg
        st = cfg.get("stance", "attack")
        if st == "reserve":
            _, d = self.nearest(u.pos)
            if (self.g.turn >= cfg.get("turn", 99) or d <= cfg.get("range", 3)
                    or u.steps < u.max_steps):
                return "attack"
            return "hold"
        return st

    def exit_distance(self) -> Dict[Pos, int]:
        g = self.g
        cache = getattr(g, "_exit_dist", None)
        if cache is None:
            cache = g._exit_dist = {}
        if self.side in cache:
            return cache[self.side]
        dist: Dict[Pos, int] = {}
        heap = []
        for p, h in g.hexes.items():
            if h.feat == "exit:" + self.side:
                dist[p] = 0
                heap.append((0, p))
        heapq.heapify(heap)
        while heap:
            c, cur = heapq.heappop(heap)
            if c > dist[cur]:
                continue
            for n in g.nbrs[cur]:
                if n is None:
                    continue
                hn, hc = g.hexes[n], g.hexes[cur]
                if hn.road and hc.road:
                    step_cost = 1
                else:
                    base = TERRAIN[hn.t]["cost"]["heavy"]
                    if base is None:
                        continue
                    step_cost = base
                if n not in dist or c + step_cost < dist[n]:
                    dist[n] = c + step_cost
                    heapq.heappush(heap, (c + step_cost, n))
        cache[self.side] = dist
        return dist

    # --------------------------------------------------------------- ordering
    def next_unit(self) -> Optional[Unit]:
        best, key = None, None
        for u in self.g.side_units(self.side):
            if u.ai_done or u.routed:
                continue
            if not u.combat:
                cls = 3
            elif u.missile > 0:
                cls = 0
            elif u.mounted:
                cls = 1
            else:
                cls = 2
            _, d = self.nearest(u.pos)
            k = (cls, d, u.id)
            if key is None or k < key:
                best, key = u, k
        return best

    def leaders(self) -> List[dict]:
        """Move a general off a wrecked unit onto a sound one."""
        g = self.g
        for l in g.leaders.values():
            if l.side != self.side or not l.alive or l.moved:
                continue
            host = g.units.get(l.unit)
            if host is None or not (host.weakened or host.routed):
                continue
            cands = [t for t in g.transfer_targets(l) if not t.weakened and t.state == "good"]
            if not cands:
                continue
            dest = max(cands, key=lambda t: (t.steps, t.morale, -hx.distance(t.pos, host.pos)))
            return g.act({"type": "transfer", "leader": l.id, "to": dest.id})
        return []

    # -------------------------------------------------------------- activation
    def activate(self, u: Unit) -> List[dict]:
        st = self.stance(u)
        if not u.combat:
            return self.act_train(u, st)
        if u.missile > 0:
            return self.act_missile(u, st)
        return self.act_shock(u, st)

    # -- values ---------------------------------------------------------------
    def worth(self, e: Unit) -> float:
        w = 1.0 + 0.35 * e.value
        if self.g.leader_of(e):
            w += 0.8
        if e.eagle:
            w += 0.5
        if e.has("supply"):
            w += 1.0
        return w

    def attack_value(self, u: Unit, e: Unit, prof: dict) -> float:
        p = (7 - prof["need"]) / 6.0
        pd = (7 - prof["dneed"]) / 6.0
        exp = prof["dice"] * p
        taken = prof["ddice"] * pd
        we, wu = self.worth(e), self.worth(u)
        v = 10.0 * exp * we - 9.0 * taken * wu
        if exp >= e.steps - 0.3:
            v += 8.0 * we
        if e.state == "disordered":
            v += 4.0
        if e.routed:
            v += 5.0
        if prof["aspect"] != "front":
            v += 3.0
        if taken >= u.steps:
            v -= 15.0
        v *= 1.0 - 0.85 * prof["evade"] / 6.0
        return v

    def fire_value(self, u: Unit, e: Unit) -> float:
        prof = self.g.fire_profile(u, e)
        exp = prof["dice"] * (7 - prof["need"]) / 6.0
        v = 10.0 * exp * self.worth(e)
        if exp >= e.steps - 0.2:
            v += 6.0
        if e.state == "disordered":
            v += 2.0
        if e.routed:
            v *= 0.6
        return v

    def exposure(self, u: Unit, pos: Pos, f: int) -> float:
        """Expected punishment for standing at pos/facing f through the enemy turn."""
        g = self.g
        wu = self.worth(u)
        if u.open:
            pen = 0.0
            for e in self.threats:
                d = hx.distance(pos, e.pos)
                if d <= self.reach[e.id]:
                    pen += 2.5 if e.mounted else (0.8 if u.mounted else 1.4)
            return pen * wu
        nb = g.nbrs[pos]

        def covered(d):
            n = nb[d % 6]
            if n is None:
                return True
            if TERRAIN[g.hexes[n].t]["cost"]["foot"] is None:
                return True
            o = g.unit_at(n)
            return bool(o and o is not u and o.side == u.side and not o.routed and not o.open)
        flank_open = (0 if covered(f - 1) else 1) + (0 if covered(f + 2) else 1)
        rear_open = (0 if covered(f + 3) else 1) + (0 if covered(f + 4) else 1)
        fa = hx.facing_angle(f)
        p_hit = (7 - {0: 4, 1: 5, 2: 5, 3: 6}[u.armor]) / 6.0
        front = side = back = 0.0
        pinned = False
        for e in self.threats:
            d = hx.distance(pos, e.pos)
            if d > self.reach[e.id]:
                continue
            dice = e.melee + (e.impact if e.has("charge") else 0)
            diff = hx.angle_diff(fa, hx.bearing(pos, e.pos))
            if diff <= 75:
                front += dice * p_hit * 0.12
                pinned = True
            elif diff <= 135:
                side += (dice + 1) * p_hit * 0.55 * flank_open / 2.0
            else:
                back += (dice + 2) * p_hit * 0.85 * rear_open / 2.0
        if not pinned or u.state != "good":
            k = 0.35 if u.state == "good" else 1.0   # a steady, unpinned unit can turn
            side *= k
            back *= k
        return (front + side + back) * 5.0 * wu

    def terrain_value(self, u: Unit, pos: Pos) -> float:
        h = self.g.hexes[pos]
        t = TERRAIN[h.t]
        v = 0.4 * h.e
        if t.get("mire") and not u.has("woodsman"):
            v -= 2.0
        if h.feat == "rampart":
            v += 1.5
        if t.get("cover") and (u.has("woodsman") or u.open):
            v += 0.6
        return v

    def pick_target(self, u: Unit) -> Optional[Unit]:
        best, bs = None, None
        for e in self.g.enemies_of(self.side):
            d = hx.distance(u.pos, e.pos)
            if u.mounted:
                w = {"HC": 10, "LC": 6, "HA": 6, "SK": 9, "SL": 9, "AR": 9, "CM": 13, "BG": 9,
                     "CT": 4}.get(e.type, 7)
                if e.type in ("HI", "MI", "WB") and (e.state != "good" or e.weakened):
                    w += 3
            else:
                w = 10 if not e.open else (4 if e.combat else 8)
                if e.mounted:
                    w = min(w, 5)
            if e.routed:
                w = 3 if d > u.move else 8
            s = w / (d + 2.0)
            if bs is None or s > bs:
                best, bs = e, s
        return best

    # -- shock troops ---------------------------------------------------------
    def act_shock(self, u: Unit, st: str) -> List[dict]:
        g = self.g
        ev: List[dict] = []
        if st == "breakout" and g.can_exit(u):
            return g.act({"type": "exit", "unit": u.id})
        ev += self.testudo(u)
        if g.winner or u.id not in g.units:
            return ev
        choice = self.best_shock_option(u, st)
        pos, f, tgt = choice
        if pos != u.pos:
            ev += g.act({"type": "move", "unit": u.id, "to": list(pos), "facing": f})
        elif f != u.facing and not u.open and not u.attacked:
            ev += g.act({"type": "face", "unit": u.id, "facing": f})
        if st == "breakout" and g.can_exit(u) and tgt is None:
            return ev + g.act({"type": "exit", "unit": u.id})
        if tgt is not None and tgt.id in g.units and tgt in g.melee_targets(u):
            ev += g.act({"type": "melee", "unit": u.id, "target": tgt.id})
            ev += self.follow_up(u, st)
        return ev

    def follow_up(self, u: Unit, st: str) -> List[dict]:
        g = self.g
        ev: List[dict] = []
        if g.winner or u.id not in g.units:
            return ev
        if g.pending and g.pending.get("unit") == u.id:
            dest = tuple(g.pending["hex"])
            accept = st in ("attack", "breakout", "opportunist")
            if st in ("hold", "guard"):
                leash = (u.ai or self.cfg).get("leash", 1)
                accept = hx.distance(dest, u.post) <= leash
            if accept and not u.open:
                self.refresh()
                here = self.exposure(u, u.pos, u.facing)
                there = self.exposure(u, dest, u.facing)
                if there > here + 6.0 and not u.has("pursuit"):
                    accept = False
            ev += g.act({"type": "advance", "accept": accept})
        if g.winner or u.id not in g.units:
            return ev
        if not u.attacked and u.bonus_used and not u.routed:
            # pursuit: one bonus attack, wheeling first if it helps
            self.refresh()
            best, bv, bf = None, 2.0, u.facing
            saved = u.facing
            for f in range(6):
                u.facing = f
                for p in g.front_hexes(u):
                    e = g.unit_at(p)
                    if e and e.side != u.side:
                        v = self.attack_value(u, e, g.melee_profile(u, e, moved=True))
                        if v > bv:
                            best, bv, bf = e, v, f
            u.facing = saved
            if best is not None:
                if bf != u.facing:
                    ev += g.act({"type": "face", "unit": u.id, "facing": bf})
                ev += g.act({"type": "melee", "unit": u.id, "target": best.id})
                if g.pending and not g.winner:
                    ev += g.act({"type": "advance", "accept": False})
        return ev

    def testudo(self, u: Unit) -> List[dict]:
        g = self.g
        if not u.has("testudo"):
            return []
        in_t = u.formation == "testudo"
        if not g.can_testudo(u):
            return []
        shooters = lancers = adjacent = False
        for e in self.foes:
            d = hx.distance(u.pos, e.pos)
            if d == 1 and e.combat and e.melee >= 2:
                adjacent = True
            if e.missile > 0 and (e.ammo is None or e.ammo > 0) and d <= e.range + e.move:
                shooters = True
            if e.melee >= 3 and e.mounted and d <= e.move + 1:
                lancers = True
        want = shooters and not lancers and not adjacent
        if want != in_t:
            return g.act({"type": "formation", "unit": u.id, "on": want})
        return []

    def best_shock_option(self, u: Unit, st: str):
        g = self.g
        cfg = u.ai or self.cfg
        reach = g.reachable(u)
        target = self.pick_target(u)
        leash = cfg.get("leash", 1 if st == "hold" else 4)
        exit_d = self.exit_distance() if st == "breakout" else None
        bias = {"attack": 4.0, "breakout": 1.0, "hold": 0.0, "guard": 1.0, "opportunist": -7.0}.get(st, 0.0)
        if u.has("impetuous"):
            bias += 2.0
        start, start_f, start_mh = u.pos, u.facing, u.moved_hexes
        cands = [p for p, (c, prev, stop) in reach.items() if stop]
        if st in ("hold", "guard"):
            inside = [p for p in cands if hx.distance(p, u.post) <= leash]
            cands = inside or [min(cands, key=lambda p: hx.distance(p, u.post))]
        near_cache = {}
        best, best_s = (start, start_f, None), None
        try:
            for pos in cands:
                ne, nd = self.nearest(pos)
                near_cache[pos] = ne
                u.pos = pos
                u.moved_hexes = 0 if pos == start else 1
                if u.open:
                    facings = [hx.facing_toward(pos, ne.pos) if ne else start_f]
                else:
                    facings = set()
                    for f in range(6):
                        for p in g.front_hexes(u, pos, f):
                            o = g.unit_at(p)
                            if o and o.side != u.side:
                                facings.add(f)
                                break
                    if ne is not None:
                        facings.add(hx.facing_toward(pos, ne.pos))
                    if pos == start:
                        facings.add(start_f)
                # facing-independent part of the position score
                base = self.terrain_value(u, pos) + 0.8 * min(3, g.support(u, pos))
                if st == "breakout":
                    base -= 3.0 * exit_d.get(pos, 60)
                elif st in ("hold", "guard"):
                    base -= 2.5 * hx.distance(pos, u.post)
                    if st == "guard" and target is not None:
                        base -= 0.3 * hx.distance(pos, target.pos)
                elif st == "opportunist":
                    if target is not None:
                        d = hx.distance(pos, target.pos)
                        base -= 0.6 * abs(d - (u.move + 1))
                    foot_reach = sum(1 for e in self.threats
                                     if hx.distance(pos, e.pos) <= self.reach[e.id])
                    base -= 2.0 * foot_reach
                elif target is not None:
                    d = hx.distance(pos, target.pos)
                    base -= (1.3 if u.mounted else 2.0) * d
                    if u.mounted and not target.open and d <= 3 and not target.routed:
                        diff = hx.angle_diff(hx.facing_angle(target.facing),
                                             hx.bearing(target.pos, pos))
                        base += 2.5 if diff > 135 else (1.2 if diff > 75 else 0.0)
                if not u.has("independent") and not self.in_radius(u, pos):
                    base -= 1.5
                for f in facings:
                    u.facing = f
                    s = base - self.exposure(u, pos, f) * (2.2 if st == "opportunist" else 1.0)
                    if ne is not None and not u.open:
                        s -= hx.angle_diff(hx.facing_angle(f), hx.bearing(pos, ne.pos)) / 60.0
                    s += g.rng.random() * self.noise
                    tgt, tv = None, 0.0
                    if not u.attacked:
                        for p in g.front_hexes(u, pos, f):
                            e = g.unit_at(p)
                            if e is None or e.side == u.side:
                                continue
                            asp = None
                            if pos != start and g.would_react(e, u, pos):
                                asp = "front"        # it will turn to meet us
                            v = self.attack_value(u, e, g.melee_profile(u, e, aspect=asp)) + bias
                            if v > tv:
                                tgt, tv = e, v
                    s += tv
                    if best_s is None or s > best_s:
                        best, best_s = (pos, f, tgt), s
        finally:
            u.pos, u.facing, u.moved_hexes = start, start_f, start_mh
        return best

    def in_radius(self, u: Unit, pos: Pos) -> bool:
        g = self.g
        for l in g.leaders.values():
            if l.alive and l.side == u.side:
                host = g.units.get(l.unit)
                if host and (host is u or hx.distance(host.pos, pos) <= l.radius):
                    return True
        return False

    # -- missile troops -------------------------------------------------------
    def safety(self, u: Unit, pos: Pos) -> float:
        g = self.g
        s = -self.exposure(u, pos, u.facing)
        s += 0.4 * min(3, g.support(u, pos)) + self.terrain_value(u, pos)
        for e in self.foes:
            if e.missile > 0 and (e.ammo is None or e.ammo > 0) \
                    and hx.distance(pos, e.pos) <= e.range:
                s -= 0.6
        return s

    def act_missile(self, u: Unit, st: str) -> List[dict]:
        g = self.g
        ev: List[dict] = []
        cfg = u.ai or self.cfg
        if st == "breakout" and g.can_exit(u):
            return g.act({"type": "exit", "unit": u.id})

        # light horse will ride down the helpless
        if u.melee >= 2:
            pos, f, tgt = self.best_shock_option(u, "opportunist")
            if tgt is not None:
                if pos != u.pos:
                    ev += g.act({"type": "move", "unit": u.id, "to": list(pos)})
                if tgt.id in g.units and tgt in g.melee_targets(u):
                    ev += g.act({"type": "melee", "unit": u.id, "target": tgt.id})
                    ev += self.follow_up(u, "opportunist")
                return ev

        depots = [d for d in g.side_units(self.side) if d.has("supply") and not d.routed]
        dry = u.max_ammo is not None and u.ammo <= 0
        low = u.max_ammo is not None and u.ammo <= 1

        if g.can_fire(u):
            targets = g.fire_targets(u)
            if targets:
                t = max(targets, key=lambda e: self.fire_value(u, e))
                ev += g.act({"type": "fire", "unit": u.id, "target": t.id})
                if g.winner or u.id not in g.units:
                    return ev
                self.refresh()

        reach = g.reachable(u)
        cands = [p for p, (c, prev, stop) in reach.items() if stop]
        if st in ("hold", "guard"):
            leash = cfg.get("leash", 1)
            inside = [p for p in cands if hx.distance(p, u.post) <= leash]
            cands = inside or [min(cands, key=lambda p: hx.distance(p, u.post))]
        exit_d = self.exit_distance() if st == "breakout" else None
        can_shoot = g.can_fire(u)
        best, best_s = u.pos, None
        for pos in cands:
            s = 1.6 * self.safety(u, pos) + g.rng.random() * self.noise
            ne, nd = self.nearest(pos)
            if st == "breakout":
                s -= 3.0 * exit_d.get(pos, 60)
            elif st in ("hold", "guard"):
                s -= 2.5 * hx.distance(pos, u.post)
            if depots and (dry or (low and not can_shoot)):
                s -= 2.0 * min(hx.distance(pos, d.pos) for d in depots)
            elif can_shoot:
                fv = 0.0
                for e in g.fire_targets(u, pos):
                    fv = max(fv, self.fire_value(u, e))
                s += fv
                if fv == 0.0 and ne is not None and st not in ("hold", "guard", "breakout"):
                    s -= 1.5 * nd
            elif ne is not None and st not in ("hold", "guard", "breakout"):
                # already shot: stand off, but stay in touch
                band = u.move + u.range - 1
                if nd > band:
                    s -= 1.0 * (nd - band)
            if best_s is None or s > best_s:
                best, best_s = pos, s
        if best != u.pos:
            ev += g.act({"type": "move", "unit": u.id, "to": list(best)})
        if g.can_fire(u):
            targets = g.fire_targets(u)
            if targets:
                t = max(targets, key=lambda e: self.fire_value(u, e))
                ev += g.act({"type": "fire", "unit": u.id, "target": t.id})
        if st == "breakout" and u.id in g.units and g.can_exit(u):
            ev += g.act({"type": "exit", "unit": u.id})
        return ev

    # -- trains ------------------------------------------------------------------
    def act_train(self, u: Unit, st: str) -> List[dict]:
        g = self.g
        if st == "breakout" and g.can_exit(u):
            return g.act({"type": "exit", "unit": u.id})
        reach = g.reachable(u)
        exit_d = self.exit_distance() if st == "breakout" else None
        friends = [f for f in g.side_units(self.side) if f.combat and not f.routed]
        best, best_s = u.pos, None
        for pos, (c, prev, stop) in reach.items():
            if not stop:
                continue
            s = g.rng.random() * 0.3
            for e in self.threats:
                d = hx.distance(pos, e.pos)
                if d <= self.reach[e.id] + 2:
                    s -= 4.0 * (self.reach[e.id] + 3 - d)
            if st == "breakout":
                s -= 3.0 * exit_d.get(pos, 60)
            else:
                s -= 0.4 * hx.distance(pos, u.post)
                if friends:
                    s -= 0.15 * min(hx.distance(pos, f.pos) for f in friends)
            if best_s is None or s > best_s:
                best, best_s = pos, s
        ev: List[dict] = []
        if best != u.pos:
            ev += g.act({"type": "move", "unit": u.id, "to": list(best)})
        if st == "breakout" and u.id in g.units and g.can_exit(u):
            ev += g.act({"type": "exit", "unit": u.id})
        return ev
