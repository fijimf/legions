"""Hex-grid mathematics for LEGIONS.

The board uses *pointy-top* hexes in an "odd-r" offset layout: rows run
east-west and odd rows are shoved half a hex to the right.  Positions are
stored everywhere as ``(col, row)`` offset tuples; axial coordinates are used
internally for distance and line-drawing.

Directions (hex sides) are indexed 0..5 counter-clockwise starting at East::

        NW(2)  NE(1)
      W(3)   *   E(0)
        SW(4)  SE(5)

Formed units face a hex *vertex*, not a side.  Facing ``f`` is the vertex that
lies between direction ``f`` and direction ``f+1``.  Facing 1 is therefore due
north and facing 4 due south.  A unit's two FRONT hexes are directions
``f, f+1``; its FLANK hexes are ``f-1, f+2``; its REAR hexes ``f+3, f+4``.
"""
from __future__ import annotations

import math
from typing import List, Optional, Tuple

Pos = Tuple[int, int]

# axial (dq, dr) for directions E, NE, NW, W, SW, SE
DIRS = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)]
DIR_NAMES = ["E", "NE", "NW", "W", "SW", "SE"]
FACING_NAMES = ["ENE", "N", "WNW", "WSW", "S", "ESE"]
SQRT3 = math.sqrt(3.0)


def to_axial(col: int, row: int) -> Tuple[int, int]:
    return col - (row - (row & 1)) // 2, row


def to_offset(q: int, r: int) -> Pos:
    return q + (r - (r & 1)) // 2, r


def neighbor(pos: Pos, d: int) -> Pos:
    q, r = to_axial(*pos)
    dq, dr = DIRS[d % 6]
    return to_offset(q + dq, r + dr)


def neighbors(pos: Pos) -> List[Pos]:
    q, r = to_axial(*pos)
    return [to_offset(q + dq, r + dr) for dq, dr in DIRS]


def distance(a: Pos, b: Pos) -> int:
    aq, ar = to_axial(*a)
    bq, br = to_axial(*b)
    dq, dr = aq - bq, ar - br
    return (abs(dq) + abs(dr) + abs(dq + dr)) // 2


def direction_to(a: Pos, b: Pos) -> Optional[int]:
    """Direction index from ``a`` to an adjacent hex ``b`` (None if not adjacent)."""
    aq, ar = to_axial(*a)
    bq, br = to_axial(*b)
    try:
        return DIRS.index((bq - aq, br - ar))
    except ValueError:
        return None


def center(pos: Pos) -> Tuple[float, float]:
    """Centre of a hex in unit-radius world coordinates (y grows downward)."""
    col, row = pos
    return SQRT3 * (col + 0.5 * (row & 1)), 1.5 * row


def bearing(a: Pos, b: Pos) -> float:
    """Compass-style angle in degrees from a to b (0 = east, 90 = north)."""
    ax, ay = center(a)
    bx, by = center(b)
    return math.degrees(math.atan2(-(by - ay), bx - ax)) % 360.0


def facing_angle(f: int) -> float:
    return (30.0 + 60.0 * (f % 6)) % 360.0


def angle_diff(a: float, b: float) -> float:
    d = abs(a - b) % 360.0
    return 360.0 - d if d > 180.0 else d


def facing_toward(a: Pos, b: Pos) -> int:
    """The facing (vertex) at ``a`` that points most nearly at ``b``."""
    ang = bearing(a, b)
    return min(range(6), key=lambda f: angle_diff(facing_angle(f), ang))


def front_dirs(f: int) -> Tuple[int, int]:
    return f % 6, (f + 1) % 6


def aspect(defender_facing: int, dir_to_attacker: int) -> str:
    """'front', 'flank' or 'rear' for an attack arriving from ``dir_to_attacker``."""
    rel = (dir_to_attacker - defender_facing) % 6
    if rel in (0, 1):
        return "front"
    if rel in (2, 5):
        return "flank"
    return "rear"


def _cube_round(x: float, y: float, z: float) -> Tuple[int, int, int]:
    rx, ry, rz = round(x), round(y), round(z)
    dx, dy, dz = abs(rx - x), abs(ry - y), abs(rz - z)
    if dx > dy and dx > dz:
        rx = -ry - rz
    elif dy > dz:
        ry = -rx - rz
    else:
        rz = -rx - ry
    return int(rx), int(ry), int(rz)


def line(a: Pos, b: Pos) -> List[Pos]:
    """Hexes on the straight line from a to b, inclusive."""
    n = distance(a, b)
    if n == 0:
        return [a]
    aq, ar = to_axial(*a)
    bq, br = to_axial(*b)
    ax, az = aq + 1e-6, ar + 2e-6      # nudge to break ties consistently
    ay = -ax - az
    bx, bz = float(bq), float(br)
    by = -bx - bz
    out = []
    for i in range(n + 1):
        t = i / n
        x, y, z = _cube_round(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t)
        out.append(to_offset(x, z))
    return out
