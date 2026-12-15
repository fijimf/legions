"""Scenario registry and small helpers for writing orders of battle."""
from __future__ import annotations

from typing import List

from .. import hexgrid as hx


def U(side: str, type: str, name: str, pos, facing: int = 1, **kw) -> dict:
    d = dict(side=side, type=type, name=name, pos=tuple(pos), facing=facing)
    d.update(kw)
    return d


def trace(*waypoints) -> List[list]:
    """A track through the given waypoints (straight hex lines between them)."""
    out: List[tuple] = []
    for a, b in zip(waypoints, waypoints[1:]):
        for p in hx.line(tuple(a), tuple(b)):
            if not out or out[-1] != p:
                out.append(p)
    return [list(p) for p in out]


def _registry():
    from . import cannae, carrhae, teutoburg
    return {"cannae": cannae.build, "teutoburg": teutoburg.build, "carrhae": carrhae.build}


ORDER = ["cannae", "teutoburg", "carrhae"]


def load(scenario_id: str) -> dict:
    reg = _registry()
    if scenario_id not in reg:
        raise KeyError("unknown scenario %r" % scenario_id)
    return reg[scenario_id]()


def catalog() -> List[dict]:
    """Menu summaries, including enough of the map to draw a thumbnail."""
    out = []
    for sid in ORDER:
        sc = load(sid)
        out.append({
            "id": sc["id"], "name": sc["name"], "subtitle": sc["subtitle"], "date": sc["date"],
            "place": sc["place"], "teaser": sc["teaser"], "difficulty": sc.get("difficulty", {}),
            "turns": sc["turns"], "order": sc["order"],
            "sides": {k: {kk: v.get(kk) for kk in ("name", "adjective", "commander", "palette", "blurb")}
                      for k, v in sc["sides"].items()},
            "map": {"rows": [r.replace(" ", "") for r in sc["map"]["rows"]],
                    "theme": sc["map"].get("theme"),
                    "tracks": sc["map"].get("tracks", [])},
            "units": [[u["side"], u["pos"][0], u["pos"][1]] for u in sc["units"]
                      if not u.get("enter")],
        })
    return out
