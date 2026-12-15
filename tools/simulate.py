#!/usr/bin/env python3
"""Play AI-vs-AI battles headlessly to check balance and shake out bugs.

    python3 tools/simulate.py                 # 20 games of each battle
    python3 tools/simulate.py cannae 100      # 100 games of Cannae
    python3 tools/simulate.py carrhae 1 -v    # one game, with the chronicle
"""
from __future__ import annotations

import os
import sys
import time
from collections import Counter

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from legions import ai, scenarios          # noqa: E402
from legions.game import Game              # noqa: E402


def play(sid: str, seed: int, verbose: bool = False) -> Game:
    sc = scenarios.load(sid)
    g = Game(sc, controllers={s: "ai" for s in sc["order"]}, seed=seed)
    guard = 0
    while not g.winner and guard < 20000:
        ev, _ = ai.step(g)
        guard += 1
        if verbose:
            for e in ev:
                if e.get("text"):
                    print("   ", e["text"])
    return g


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("-")]
    verbose = "-v" in sys.argv
    ids = [args[0]] if args and args[0] in scenarios.ORDER else scenarios.ORDER
    n = int(args[-1]) if args and args[-1].isdigit() else 20
    for sid in ids:
        wins, kinds, turns = Counter(), Counter(), []
        loss = Counter()
        t0 = time.time()
        for seed in range(n):
            g = play(sid, seed, verbose)
            wins[g.winner] += 1
            kinds[(g.winner, g.victory["kind"])] += 1
            turns.append(g.victory["turn"])
            for s in g.order:
                loss[s] += g.losses(s)
        sc = scenarios.load(sid)
        print("%-10s %d games in %.1fs" % (sid, n, time.time() - t0))
        for s in sc["order"]:
            print("   %-9s wins %3d (%3.0f%%)   avg morale lost %.1f / %d   exited %s" % (
                s, wins[s], 100.0 * wins[s] / n, loss[s] / float(n), sc["sides"][s]["break"], ""))
        if wins["draw"]:
            print("   draws     %d" % wins["draw"])
        print("   endings   %s   avg final turn %.1f" % (
            ", ".join("%s/%s:%d" % (k[0], k[1], v) for k, v in sorted(kinds.items(), key=str)),
            sum(turns) / float(n)))


if __name__ == "__main__":
    main()
