#!/usr/bin/env python3
"""Start LEGIONS.

    python3 run.py                 # serve on http://127.0.0.1:8216 and open a browser
    python3 run.py --port 9000 --no-browser
"""
from __future__ import annotations

import argparse
import threading
import webbrowser

from legions.server import serve


def main() -> None:
    ap = argparse.ArgumentParser(description="LEGIONS — battles of the ancient world")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8216)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()

    httpd = serve(args.host, args.port)
    url = "http://%s:%d/" % (args.host, args.port)
    print("LEGIONS is ready at %s   (Ctrl-C to stop)" % url)
    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nVale.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
