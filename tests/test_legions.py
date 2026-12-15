"""Tests for the LEGIONS rules engine, scenarios, AI and HTTP API.

    python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from legions import ai, hexgrid as hx, scenarios          # noqa: E402
from legions.game import Game, RuleError                  # noqa: E402
from legions.server import serve                          # noqa: E402


def sandbox(units, leaders=(), rows=9, cols=9, order=("a", "b"), terrain=None, **extra):
    """A tiny open-field scenario for exercising single rules."""
    grid = [["."] * cols for _ in range(rows)]
    for (c, r), ch in (terrain or {}).items():
        grid[r][c] = ch
    side = dict(name="A", adjective="A", commander="x", palette="rome", ai={})
    sc = {
        "id": "sandbox", "name": "Sandbox", "turns": 20, "order": list(order),
        "map": {"rows": ["".join(row) for row in grid]},
        "sides": {"a": dict(side, home_edge="S", **{"break": 99}),
                  "b": dict(side, name="B", home_edge="N", **{"break": 99})},
        "units": list(units), "leaders": list(leaders), "victory": {"timeout": {"type": "losses"}},
    }
    sc.update(extra)
    return sc


def U(side, type, pos, facing=1, **kw):
    return dict(side=side, type=type, name="%s %s %s" % (side, type, pos), pos=pos, facing=facing, **kw)


def find(g, pos):
    u = g.unit_at(tuple(pos))
    assert u is not None, "no unit at %s" % (pos,)
    return u


class HexMath(unittest.TestCase):
    def test_neighbours_are_mutual_and_distance_one(self):
        for pos in [(3, 3), (3, 4), (0, 0), (5, 7)]:
            for d in range(6):
                n = hx.neighbor(pos, d)
                self.assertEqual(hx.distance(pos, n), 1)
                self.assertEqual(hx.neighbor(n, d + 3), pos)
                self.assertEqual(hx.direction_to(pos, n), d)

    def test_line_is_contiguous(self):
        line = hx.line((0, 0), (7, 5))
        self.assertEqual(line[0], (0, 0))
        self.assertEqual(line[-1], (7, 5))
        for a, b in zip(line, line[1:]):
            self.assertEqual(hx.distance(a, b), 1)

    def test_facing_arcs(self):
        # facing 1 is north: NE and NW are front, E and W flanks, SE and SW rear
        self.assertEqual([hx.aspect(1, d) for d in range(6)],
                         ["flank", "front", "front", "flank", "rear", "rear"])
        self.assertEqual(hx.facing_toward((4, 4), (4, 0)), 1)
        self.assertEqual(hx.facing_toward((4, 4), (4, 8)), 4)


class Scenarios(unittest.TestCase):
    def test_all_scenarios_build(self):
        for sid in scenarios.ORDER:
            g = Game(scenarios.load(sid), seed=1)
            self.assertGreater(len(g.units), 25)
            for side in g.order:
                self.assertTrue(any(l.side == side for l in g.leaders.values()))
                self.assertLess(g.break_level[side], sum(u.value for u in g.side_units(side)) + 20)
            json.dumps(g.state(full=True))          # must serialise

    def test_catalog(self):
        cat = scenarios.catalog()
        self.assertEqual([c["id"] for c in cat], ["cannae", "teutoburg", "carrhae"])

    def test_teutoburg_ambush_setup(self):
        g = Game(scenarios.load("teutoburg"), seed=1)
        romans = g.side_units("rome")
        self.assertTrue(all(u.state == "disordered" for u in romans))
        self.assertEqual(sum(1 for u in romans if u.eagle), 3)
        self.assertEqual(len(g.reserve), 4)
        self.assertEqual(g.active, "germans")


class Movement(unittest.TestCase):
    def test_zoc_stops_movement_and_blocks_sliding(self):
        g = Game(sandbox([U("a", "HC", (4, 7), 1), U("b", "HI", (4, 3), 4)]), seed=1)
        cav = find(g, (4, 7))
        zoc = g.enemy_zoc("a")
        reach = g.reachable(cav)
        for p, (cost, prev, stop) in reach.items():
            if prev is not None and prev in zoc and prev != cav.pos:
                self.fail("moved on through a zone of control at %s" % (prev,))
        self.assertIn((4, 4), zoc)                     # a front hex of the legion
        self.assertNotIn(hx.neighbor((4, 3), 1), zoc)  # its rear is not controlled

    def test_heavy_infantry_is_slow_in_forest(self):
        g = Game(sandbox([U("a", "HI", (4, 7), 1, key="k"), U("b", "HI", (0, 0), 4)],
                         leaders=[dict(name="Dux", side="a", unit="k", radius=2)],
                         terrain={(4, 6): "f", (3, 6): "f", (5, 6): "f"}), seed=1)
        reach = g.reachable(find(g, (4, 7)))
        self.assertEqual(reach[(4, 6)][0], 2)          # the whole of its allowance
        self.assertNotIn((4, 5), reach)
        self.assertEqual(reach[(3, 7)][0], 1)          # open ground beside it

    def test_cannot_enter_river_or_enemy(self):
        g = Game(sandbox([U("a", "LC", (4, 7), 1), U("b", "HI", (4, 5), 4)],
                         terrain={(3, 6): "~"}), seed=1)
        reach = g.reachable(find(g, (4, 7)))
        self.assertNotIn((3, 6), reach)
        self.assertNotIn((4, 5), reach)

    def test_skirmishers_pass_through_friends(self):
        g = Game(sandbox([U("a", "SK", (4, 7), 1), U("a", "HI", (4, 6), 1), U("a", "HI", (3, 6), 1),
                          U("b", "HI", (0, 0), 4)]), seed=1)
        reach = g.reachable(find(g, (4, 7)))
        self.assertFalse(reach[(4, 6)][2])             # may pass, may not stop
        self.assertIn((4, 5), reach)

    def test_undo_restores_position(self):
        g = Game(sandbox([U("a", "HI", (4, 7), 1), U("b", "HI", (0, 0), 4)]), seed=1)
        u = find(g, (4, 7))
        g.act({"type": "move", "unit": u.id, "to": [4, 6]})
        self.assertEqual(g.units[u.id].pos, (4, 6))
        g.act({"type": "undo"})
        self.assertEqual(g.units[u.id].pos, (4, 7))
        self.assertFalse(g.units[u.id].moved)


class Combat(unittest.TestCase):
    def test_flank_and_rear_bonuses(self):
        # defender at (4,4) faces north; attackers from the front, the flank and the rear
        g = Game(sandbox([U("a", "HI", (4, 3), 4), U("a", "HI", (5, 4), 3), U("a", "HI", (4, 5), 1),
                          U("b", "HI", (4, 4), 1)]), seed=1)
        d = find(g, (4, 4))
        front = g.melee_profile(find(g, (4, 3)), d)
        flank = g.melee_profile(find(g, (5, 4)), d)
        rear = g.melee_profile(find(g, (4, 5)), d)
        self.assertEqual((front["aspect"], flank["aspect"], rear["aspect"]), ("front", "flank", "rear"))
        self.assertEqual((front["dice"], flank["dice"], rear["dice"]), (4, 5, 6))
        self.assertEqual((front["ddice"], flank["ddice"], rear["ddice"]), (2, 1, 0))

    def test_cavalry_charge_blunted_by_steady_foot(self):
        g = Game(sandbox([U("a", "HC", (4, 5), 1), U("b", "HI", (4, 4), 4), U("b", "SK", (0, 0), 4)]), seed=1)
        cav, leg = find(g, (4, 5)), find(g, (4, 4))
        self.assertEqual(g.melee_profile(cav, leg, moved=True)["dice"], 4)     # 3 + (2 - 1)
        leg.state = "disordered"
        self.assertEqual(g.melee_profile(cav, leg, moved=True)["dice"], 5)     # full impact
        self.assertEqual(g.melee_profile(cav, leg, moved=False)["dice"], 3)    # no charge at the halt

    def test_unpinned_unit_turns_to_face_a_flanker(self):
        g = Game(sandbox([U("a", "HC", (7, 4), 3), U("b", "HI", (4, 4), 1)]), seed=1)
        cav, leg = find(g, (7, 4)), find(g, (4, 4))
        g.act({"type": "move", "unit": cav.id, "to": [5, 4]})
        self.assertEqual(g.attack_aspect(cav.pos, leg), "front")

    def test_pinned_unit_cannot_turn(self):
        g = Game(sandbox([U("a", "HI", (4, 3), 4), U("a", "HC", (7, 4), 3), U("b", "HI", (4, 4), 1)]), seed=1)
        cav, leg = find(g, (7, 4)), find(g, (4, 4))
        self.assertTrue(g.pinned(leg))
        g.act({"type": "move", "unit": cav.id, "to": [5, 4]})
        self.assertEqual(g.attack_aspect(cav.pos, leg), "flank")

    def test_melee_resolves_and_spends_the_attacker(self):
        g = Game(sandbox([U("a", "HI", (4, 5), 1), U("b", "HI", (4, 4), 4)]), seed=3)
        a, d = find(g, (4, 5)), find(g, (4, 4))
        ev = g.act({"type": "melee", "unit": a.id, "target": d.id})
        m = [e for e in ev if e["type"] == "melee"][0]
        self.assertEqual(len(m["dice"]), 4)
        self.assertEqual(len(m["ddice"]), 2)
        self.assertEqual(m["hits"], sum(1 for x in m["dice"] if x >= 5))
        self.assertTrue(a.attacked)
        with self.assertRaises(RuleError):
            g.act({"type": "melee", "unit": a.id, "target": d.id})

    def test_surrounded_unit_cannot_retreat(self):
        ring = [U("a", "HI", hx.neighbor((4, 4), d), hx.facing_toward(hx.neighbor((4, 4), d), (4, 4)))
                for d in range(6)]
        g = Game(sandbox(ring + [U("b", "HI", (4, 4), 1)]), seed=1)
        victim = find(g, (4, 4))
        self.assertIsNone(g._retreat_path(victim, hx.neighbor((4, 4), 1)))
        ev = []
        before = victim.steps
        g._fall_back(victim, hx.neighbor((4, 4), 1), ev)
        self.assertEqual(victim.steps, before - 1)
        self.assertEqual(victim.pos, (4, 4))

    def test_testudo_blunts_arrows_but_invites_lancers(self):
        g = Game(sandbox([U("a", "HA", (4, 7), 1), U("a", "CT", (4, 5), 1),
                          U("b", "HI", (4, 4), 4, traits=["testudo"])], order=("b", "a")), seed=1)
        leg, ha, ct = find(g, (4, 4)), find(g, (4, 7)), find(g, (4, 5))
        open_fire = g.fire_profile(ha, leg)
        open_melee = g.melee_profile(ct, leg, moved=True)["dice"]
        g.act({"type": "formation", "unit": leg.id, "on": True})
        shut = g.fire_profile(ha, leg)
        self.assertEqual((open_fire["dice"], open_fire["need"]), (2, 5))
        self.assertEqual((shut["dice"], shut["need"]), (1, 6))
        self.assertEqual(g.move_allowance(leg), 1)
        self.assertGreater(g.melee_profile(ct, leg, moved=True)["dice"], open_melee)

    def test_ammunition_and_resupply(self):
        g = Game(sandbox([U("a", "HA", (4, 6), 1), U("a", "CM", (4, 7), 1), U("b", "HI", (4, 4), 4)]), seed=1)
        ha, leg = find(g, (4, 6)), find(g, (4, 4))
        g.act({"type": "fire", "unit": ha.id, "target": leg.id})
        self.assertEqual(ha.ammo, ha.max_ammo - 1)
        g.act({"type": "end_turn"})
        g.act({"type": "end_turn"})
        self.assertEqual(g.units[ha.id].ammo, ha.max_ammo)

    def test_line_of_sight_blocked_by_forest(self):
        clear = Game(sandbox([U("a", "AR", (2, 4), 1), U("b", "HI", (5, 4), 4)]), seed=1)
        self.assertEqual(len(clear.fire_targets(find(clear, (2, 4)))), 1)
        g = Game(sandbox([U("a", "AR", (2, 4), 1), U("b", "HI", (5, 4), 4)], terrain={(3, 4): "f"}), seed=1)
        self.assertEqual(g.fire_targets(find(g, (2, 4))), [])

    def test_out_of_command_halves_movement(self):
        g = Game(sandbox([U("a", "HC", (1, 7), 1, key="k"), U("a", "HC", (8, 7), 1), U("b", "HI", (4, 0), 4)],
                         leaders=[dict(name="Dux", side="a", unit="k", radius=2)]), seed=1)
        self.assertEqual(g.move_allowance(find(g, (1, 7))), 4)
        self.assertEqual(g.move_allowance(find(g, (8, 7))), 2)


class Victory(unittest.TestCase):
    def test_army_breaks_when_morale_is_gone(self):
        sc = sandbox([U("a", "HI", (4, 5), 1), U("b", "SK", (4, 4), 4), U("b", "HI", (0, 0), 4)])
        sc["sides"]["b"]["break"] = 1
        g = Game(sc, seed=1)
        sk = find(g, (4, 4))
        ev = []
        g._eliminate(sk, "destroyed", ev)
        out = g._check_victory()
        self.assertEqual(g.winner, "a")
        self.assertEqual(out[0]["kind"], "decisive")

    def test_time_limit_adjudication(self):
        sc = sandbox([U("a", "HI", (0, 8), 1), U("b", "HI", (8, 0), 4)])
        sc["turns"] = 1
        g = Game(sc, seed=1)
        g.act({"type": "end_turn"})
        g.act({"type": "end_turn"})
        self.assertEqual(g.winner, "draw")


class Computer(unittest.TestCase):
    def test_ai_plays_every_battle_to_a_finish(self):
        for sid in scenarios.ORDER:
            sc = scenarios.load(sid)
            g = Game(sc, controllers={s: "ai" for s in sc["order"]}, seed=11)
            for _ in range(6000):
                if g.winner:
                    break
                ai.step(g)
            self.assertIsNotNone(g.winner, "%s never finished" % sid)
            self.assertLessEqual(g.victory["turn"], g.max_turns)
            self.assertEqual(len(g.occ), len(g.units))
            for u in g.units.values():
                self.assertEqual(g.occ[u.pos], u.id)
                self.assertGreater(u.steps, 0)

    def test_ai_turn_hands_back_to_the_player(self):
        sc = scenarios.load("cannae")
        g = Game(sc, controllers={"carthage": "human", "rome": "ai"}, seed=5)
        g.act({"type": "end_turn"})
        self.assertEqual(g.active, "rome")
        ai.play_turn(g)
        self.assertEqual((g.active, g.turn), ("carthage", 2))
        self.assertTrue(g.state()["options"])


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = serve("127.0.0.1", 0)
        cls.base = "http://127.0.0.1:%d" % cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def call(self, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data,
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req) as r:
            return json.loads(r.read().decode())

    def test_round_trip(self):
        self.assertEqual(len(self.call("/api/scenarios")["scenarios"]), 3)
        st = self.call("/api/games", {"scenario": "carrhae", "controllers": {"rome": "ai"}})["state"]
        gid = st["id"]
        self.assertEqual(st["active"], "parthia")
        self.assertIn("map", st)
        uid = next(u["id"] for u in st["units"] if u["side"] == "parthia" and st["options"][u["id"]]["moves"])
        dest = st["options"][uid]["moves"][0]
        r = self.call("/api/games/%s/act" % gid, {"action": {"type": "move", "unit": uid, "to": dest[:2]}})
        self.assertEqual(r["events"][0]["type"], "move")
        r = self.call("/api/games/%s/act" % gid, {"action": {"type": "end_turn"}})
        self.assertEqual(r["state"]["active"], "rome")
        for _ in range(80):
            r = self.call("/api/games/%s/ai" % gid, {})
            if r["done"]:
                break
        self.assertEqual(r["state"]["active"], "parthia")
        self.assertEqual(self.call("/api/games/%s" % gid)["state"]["turn"], 2)

    def test_illegal_action_is_refused(self):
        st = self.call("/api/games", {"scenario": "cannae"})["state"]
        enemy = next(u["id"] for u in st["units"] if u["side"] == "rome")
        with self.assertRaises(urllib.error.HTTPError) as cm:
            self.call("/api/games/%s/act" % st["id"], {"action": {"type": "move", "unit": enemy, "to": [0, 0]}})
        self.assertEqual(cm.exception.code, 400)

    def test_static_files_and_traversal(self):
        with urllib.request.urlopen(self.base + "/") as r:
            self.assertIn(b"LEGIONS", r.read())
        with self.assertRaises(urllib.error.HTTPError) as cm:
            urllib.request.urlopen(self.base + "/static/../legions/game.py")
        self.assertEqual(cm.exception.code, 404)


if __name__ == "__main__":
    unittest.main()
