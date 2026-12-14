#!/bin/bash
cd "$(dirname "$0")" || exit 1

if [ ! -d ".venv" ]; then
  echo "יוצר סביבת Python..."
  python3 -m venv .venv
  ./.venv/bin/pip install -r requirements.txt
fi

if [ ! -d "web/dist" ] && command -v npm >/dev/null 2>&1; then
  echo "בונה את ממשק ה-React..."
  (cd web && npm install && npm run build)
fi

echo "מפעיל את רובינשטיין אטלייה בכתובת: http://127.0.0.1:8000"
(sleep 2 && open "http://127.0.0.1:8000") &
./.venv/bin/python -m uvicorn api_server:app --host 0.0.0.0 --port 8000
