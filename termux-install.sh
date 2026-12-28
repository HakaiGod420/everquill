#!/data/data/com.termux/files/usr/bin/bash
# Everquill — Termux bootstrap for Android.
# Run from the folder that contains server.mjs and dist/:
#   bash termux-install.sh            (port 8080)
#   bash termux-install.sh 9000       (custom port)
set -e

PORT="${1:-8080}"
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Installing Node.js in Termux..."
  pkg update -y >/dev/null 2>&1 || true
  pkg install -y nodejs
fi

if [ ! -f dist/index.html ]; then
  echo "dist/ is missing — this package should include a prebuilt dist/ folder."
  echo "If you copied the source instead, run: npm install && npm run build"
  exit 1
fi

# Keep Android from sleeping the server while you read.
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock || true

echo
echo "Starting Everquill on port ${PORT} (open the shown address in Chrome)."
echo "Add it to your home screen from Chrome's menu: 'Add to Home screen'."
echo
exec node server.mjs "$PORT"
