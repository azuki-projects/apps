#!/data/data/com.termux/files/usr/bin/bash
set -e

BASE="$HOME/.aimcp"
BIN="$PREFIX/bin"
REPO_RAW="https://raw.githubusercontent.com/azuki-projects/apps/main/apps/aimcp/termux/client.js"

echo "======================================"
echo "       AI MCP · TERMUX INSTALLER"
echo "======================================"
mkdir -p "$BASE" "$BIN"

read -r -p "Render server URL (https://your-service.onrender.com): " SERVER_URL
SERVER_URL="${SERVER_URL%/}"
case "$SERVER_URL" in
  https://*) ;;
  *) echo "Use the HTTPS Render URL."; exit 1 ;;
esac

read -r -p "Folder to expose [$HOME]: " ROOT_DIR
ROOT_DIR="${ROOT_DIR:-$HOME}"
ROOT_DIR="${ROOT_DIR/#\~/$HOME}"
if [ ! -d "$ROOT_DIR" ]; then
  echo "Folder does not exist: $ROOT_DIR"
  exit 1
fi

echo "Installing WebSocket dependency..."
cd "$BASE"
npm init -y >/dev/null 2>&1
npm install --omit=dev ws

echo "Downloading complete client..."
if command -v curl >/dev/null 2>&1; then
  curl -fL "$REPO_RAW" -o "$BASE/client.js"
else
  wget -O "$BASE/client.js" "$REPO_RAW"
fi

cat > "$BASE/config.json" <<EOF
{
  "server": "$SERVER_URL",
  "root": "$ROOT_DIR"
}
EOF

cat > "$BIN/aimcp" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
exec node "$HOME/.aimcp/client.js" "$@"
EOF
chmod +x "$BIN/aimcp"

echo
echo "Installation complete."
echo "Run: aimcp"
echo "The access code changes every time you start a session."
