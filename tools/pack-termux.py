#!/usr/bin/env python3
"""Builds everquill-termux.zip: a prebuilt bundle that runs on Termux/Android (and anywhere with Node).

Usage: python3 tools/pack-termux.py   (after `npm run build`)
"""
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'everquill-termux.zip')

TERMUX_QUICKSTART = """Everquill on Android (Termux)
=============================
1. pkg install -y unzip
2. unzip everquill-termux.zip -d everquill
3. cd everquill
4. bash termux-install.sh            (installs nodejs if needed, serves on port 8080)
5. Open http://127.0.0.1:8080/ in Chrome -> menu -> "Add to Home screen".

Everything is stored inside the browser (IndexedDB + localStorage).
The OpenRouter key goes in Settings -> Connection. See README.md for the full guide.
"""

INCLUDE_FILES = ['server.mjs', 'termux-install.sh', 'README.md', 'LICENSE']
INCLUDE_DIRS = ['dist']

def add_file(zf, path, arcname):
    zf.write(path, arcname.replace(os.sep, '/'))

def main():
    if not os.path.isfile(os.path.join(ROOT, 'dist', 'index.html')):
        raise SystemExit('dist/index.html is missing — run "npm run build" first.')
    if os.path.exists(OUT):
        os.remove(OUT)
    count = 0
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for name in INCLUDE_FILES:
            add_file(zf, os.path.join(ROOT, name), name)
            count += 1
        for d in INCLUDE_DIRS:
            base = os.path.join(ROOT, d)
            for cur, dirs, files in os.walk(base):
                dirs.sort()
                for f in sorted(files):
                    full = os.path.join(cur, f)
                    add_file(zf, full, os.path.relpath(full, ROOT))
                    count += 1
        zf.writestr('TERMUX-QUICKSTART.txt', TERMUX_QUICKSTART)
        count += 1
    size = os.path.getsize(OUT)
    print(f'Wrote {OUT} ({size / 1024 / 1024:.2f} MB, {count} files)')

if __name__ == '__main__':
    main()
