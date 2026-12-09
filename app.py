import os
import io
import time
import json
import base64
import requests
import chess
import chess.pgn
import streamlit as st
import streamlit.components.v1 as components
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
LOCAL_DIR = os.path.expanduser("~/chess_coach")


def resolve_asset(rel_name):
    p1 = os.path.join(BASE_DIR, rel_name)
    if os.path.exists(p1):
        return p1
    p2 = os.path.join(LOCAL_DIR, rel_name)
    return p2


def clean_api_key(raw_val):
    if not raw_val:
        return ""
    s = str(raw_val).strip().strip('"').strip("'").strip("“").strip("”")
    return "".join(ch for ch in s if ord(ch) < 128 and not ch.isspace())


icon_path = resolve_asset("icon.png")
page_icon = icon_path if os.path.exists(icon_path) else "♔"

st.set_page_config(
    page_title="RUBINSTEIN | מאמן שחמט אישי",
    page_icon=page_icon,
    layout="wide",
    initial_sidebar_state="collapsed"
)


def get_base64_image(image_path):
    if image_path and os.path.exists(image_path):
        with open(image_path, "rb") as img_file:
            return base64.b64encode(img_file.read()).decode()
    return None


hero_b64 = get_base64_image(resolve_asset("hero.png"))

css_styles = """
<style>
@import url('https://fonts.googleapis.com/css2?family=Assistant:wght@400;600;700;800&family=Frank+Ruhl+Libre:wght@700;900&family=JetBrains+Mono:wght@400;600&display=swap');

:root {
    --bg-cream: #F6F3EC;
    --bg-card: #FFFFFF;
    --ink-navy: #1A2430;
    --ink-muted: #5A6572;
    --accent-coral: #E14658;
}

html, body, [class*="css"], .stApp {
    font-family: 'Assistant', sans-serif !important;
    background-color: var(--bg-cream) !important;
    color: var(--ink-navy) !important;
}

.block-container {
    padding-top: 1.5rem !important;
    padding-bottom: 3rem !important;
    padding-left: 2.5rem !important;
    padding-right: 2.5rem !important;
    max-width: 1440px !important;
}

[data-testid="stMarkdownContainer"],
[data-testid="stMarkdownContainer"] p,
[data-testid="stMarkdownContainer"] li,
[data-testid="stMarkdownContainer"] ul,
[data-testid="stMarkdownContainer"] ol,
[data-testid="stMarkdownContainer"] h1,
[data-testid="stMarkdownContainer"] h2,
[data-testid="stMarkdownContainer"] h3,
[data-testid="stMarkdownContainer"] h4 {
    direction: rtl !important;
    text-align: right !important;
    unicode-bidi: isolate !important;
    line-height: 1.9 !important;
    color: var(--ink-navy) !important;
}

[data-testid="stMarkdownContainer"] p,
[data-testid="stMarkdownContainer"] li {
    font-size: 1.08rem !important;
}

[data-testid="stMarkdownContainer"] h3 {
    font-family: 'Frank Ruhl Libre', serif !important;
    font-weight: 700 !important;
    font-size: 1.5rem !important;
    color: var(--ink-navy) !important;
    border-bottom: 1px solid rgba(26, 36, 48, 0.25);
    padding-bottom: 6px;
    margin-top: 24px !important;
}

[data-testid="stMarkdownContainer"] code {
    direction: ltr !important;
    unicode-bidi: embed !important;
    display: inline-block !important;
    font-family: 'JetBrains Mono', monospace !important;
    background-color: #EDE8DC !important;
    color: #1A2430 !important;
    border: 1px solid rgba(26, 36, 48, 0.2) !important;
    padding: 1px 8px !important;
    font-size: 0.9rem !important;
    margin: 0 3px !important;
}

.maison-topbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-top: 1px solid var(--ink-navy);
    border-bottom: 1px solid var(--ink-navy);
    padding: 14px 0;
    margin-bottom: 24px;
    direction: rtl;
}

.maison-logo {
    font-family: 'Frank Ruhl Libre', serif;
    font-size: 1.85rem;
    font-weight: 900;
    letter-spacing: 2px;
    color: var(--ink-navy);
}

.maison-meta {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.8rem;
    letter-spacing: 1.5px;
    color: var(--ink-muted);
}

.editorial-hero {
    display: grid;
    grid-template-columns: 1.1fr 0.9fr;
    border: 1px solid var(--ink-navy);
    background-color: #FFFFFF;
    margin-bottom: 30px;
    direction: rtl;
}

.hero-text-pane {
    padding: 36px 40px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    border-left: 1px solid var(--ink-navy);
}

.hero-kicker {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.78rem;
    letter-spacing: 2px;
    color: var(--accent-coral);
    margin-bottom: 10px;
    font-weight: 600;
}

.hero-headline {
    font-family: 'Frank Ruhl Libre', serif;
    font-size: 2.6rem;
    font-weight: 900;
    line-height: 1.15;
    color: var(--ink-navy);
    margin: 0 0 14px 0;
}

.hero-desc {
    font-size: 1.08rem;
    color: var(--ink-muted);
    line-height: 1.7;
}

.hero-art-pane img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.section-tag {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.78rem;
    letter-spacing: 1.2px;
    color: var(--ink-muted);
    border-bottom: 1px solid rgba(26,36,48,0.15);
    padding-bottom: 8px;
    margin-bottom: 16px;
    display: flex;
    justify-content: space-between;
    direction: rtl;
}

label, .stTextInput label, .stTextArea label {
    direction: rtl !important;
    text-align: right !important;
    width: 100% !important;
    display: block !important;
    font-family: 'Assistant', sans-serif !important;
    font-weight: 700 !important;
    font-size: 0.98rem !important;
    color: var(--ink-navy) !important;
    margin-bottom: 6px !important;
}

input[type="text"] {
    direction: ltr !important;
    text-align: left !important;
    font-family: 'JetBrains Mono', monospace !important;
    background-color: #FAF8F5 !important;
    color: var(--ink-navy) !important;
    border: 1px solid var(--ink-navy) !important;
    border-radius: 0px !important;
    font-size: 0.85rem !important;
    padding: 10px 12px !important;
}

textarea {
    direction: rtl !important;
    text-align: right !important;
    unicode-bidi: plaintext !important;
    font-family: 'Assistant', sans-serif !important;
    font-size: 1.06rem !important;
    line-height: 1.65 !important;
    background-color: #FFFFFF !important;
    color: var(--ink-navy) !important;
    border: 1px solid var(--ink-navy) !important;
    border-radius: 0px !important;
    padding: 14px !important;
}

div.stButton > button {
    background-color: #1A2430 !important;
    color: #FFFFFF !important;
    border-radius: 0px !important;
    border: 1px solid #1A2430 !important;
    width: 100% !important;
    padding: 0.85rem 1.5rem !important;
    margin-top: 8px !important;
    transition: all 0.2s ease !important;
}

div.stButton > button p {
    color: #FFFFFF !important;
    font-family: 'Assistant', sans-serif !important;
    font-weight: 700 !important;
    font-size: 1.08rem !important;
    text-align: center !important;
    margin: 0 !important;
}

div.stButton > button:hover {
    background-color: var(--accent-coral) !important;
    border-color: var(--accent-coral) !important;
}

.pv-editorial {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1px solid rgba(26, 36, 48, 0.15);
    padding: 10px 4px;
    direction: ltr;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.86rem;
}

.score-tag {
    background-color: var(--ink-navy);
    color: #F6F3EC;
    padding: 3px 9px;
    font-weight: 600;
    font-size: 0.82rem;
    min-width: 56px;
    text-align: center;
}

.score-tag-coral {
    background-color: var(--accent-coral);
    color: #FFFFFF;
    padding: 3px 9px;
    font-weight: 600;
    font-size: 0.82rem;
    min-width: 56px;
    text-align: center;
}

#MainMenu, footer, header {visibility: hidden;}
</style>
"""
st.markdown(css_styles, unsafe_allow_html=True)

st.markdown("""
<div class="maison-topbar">
    <div class="maison-logo">RUBINSTEIN // ATELIER</div>
    <div class="maison-meta">EDITION N° 40 • STOCKFISH & GEMINI PRO</div>
</div>
""", unsafe_allow_html=True)

if hero_b64:
    st.markdown(f"""
    <div class="editorial-hero">
        <div class="hero-text-pane">
            <div class="hero-kicker">PERSONAL GRANDMASTER INTELLIGENCE</div>
            <h1 class="hero-headline">רובינשטיין — מאמן השחמט האישי שלך</h1>
            <div class="hero-desc">ניתוח עמדות מעמיק, חשיפת חולשות מבניות ובניית תוכניות משחק אסטרטגיות בזמן אמת, בשילוב מנוע Stockfish ובינה מלאכותית.</div>
        </div>
        <div class="hero-art-pane">
            <img src="data:image/png;base64,{hero_b64}" alt="Rubinstein Chess AI" />
        </div>
    </div>
    """, unsafe_allow_html=True)

START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
if "current_fen" not in st.session_state:
    st.session_state.current_fen = START_FEN
if "current_pgn" not in st.session_state:
    st.session_state.current_pgn = ""
if "chat_messages" not in st.session_state:
    st.session_state.chat_messages = []
if "board_sync_nonce" not in st.session_state:
    st.session_state.board_sync_nonce = 0
if "fen_box_nonce" not in st.session_state:
    st.session_state.fen_box_nonce = 0
if "prompt_box_nonce" not in st.session_state:
    st.session_state.prompt_box_nonce = 0
if "fen_error_msg" not in st.session_state:
    st.session_state.fen_error_msg = ""


def parse_position_input(raw_text):
    text = raw_text.strip()
    if not text:
        return None, None, "נא להדביק מחרוזת FEN או מהלכי PGN."
    try:
        b = chess.Board(text)
        return b.fen(), "", None
    except ValueError:
        pass
    try:
        pgn_io = io.StringIO(text)
        game = chess.pgn.read_game(pgn_io)
        if game is not None:
            b = game.board()
            moves_san = []
            for m in game.mainline_moves():
                moves_san.append(b.san(m))
                b.push(m)
            if moves_san:
                return b.fen(), " ".join(moves_san), None
    except Exception:
        pass
    return None, None, "הטקסט שהודבק אינו FEN או PGN תקין. בדוק שלא חסרים תווים בסוף."


def is_transient_503_or_overload(err_str):
    low = err_str.lower()
    return any(token in low for token in [
        "503", "500", "502", "504", "unavailable",
        "overloaded", "resource_exhausted", "429", "deadline"
    ])


def call_gemini_rest(model_name, prompt_text, api_key):
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
    params = {"key": api_key}
    headers = {"Content-Type": "application/json"}
    payload = {
        "contents": [
            {
                "parts": [{"text": prompt_text}]
            }
        ]
    }
    if "pro" in model_name:
        payload["generationConfig"] = {
            "thinkingConfig": {"thinkingBudget": 4096}
        }
    res = requests.post(url, params=params, headers=headers, json=payload, timeout=90)
    if res.status_code != 200:
        raise RuntimeError(f"HTTP {res.status_code}: {res.text}")
    data = res.json()
    candidates = data.get("candidates", [])
    if not candidates:
        raise RuntimeError(f"Empty response: {data}")
    parts = candidates[0].get("content", {}).get("parts", [])
    texts = [p.get("text", "") for p in parts if "text" in p and not p.get("thought")]
    if not texts:
        texts = [p.get("text", "") for p in parts if "text" in p]
    return "\n".join(texts).strip()


def describe_board_explicitly(fen):
    try:
        b = chess.Board(fen)
    except Exception:
        return "עמדת FEN לא תקינה"

    piece_names = {
        chess.PAWN: "רגלי",
        chess.KNIGHT: "פרש",
        chess.BISHOP: "רץ",
        chess.ROOK: "צריח",
        chess.QUEEN: "מלכה",
        chess.KING: "מלך"
    }
    white_pieces = []
    black_pieces = []
    for sq in chess.SQUARES:
        p = b.piece_at(sq)
        if p:
            sq_name = chess.square_name(sq)
            desc = f"{piece_names[p.piece_type]} ב-{sq_name}"
            if p.color == chess.WHITE:
                white_pieces.append(desc)
            else:
                black_pieces.append(desc)

    turn_str = "הלבן" if b.turn == chess.WHITE else "השחור"
    legal_moves = [b.san(m) for m in b.legal_moves]
    return (
        f"תור לשחק: {turn_str}.\n"
        f"כלים לבנים על הלוח כרגע ({len(white_pieces)}): {', '.join(white_pieces)}.\n"
        f"כלים שחורים על הלוח כרגע ({len(black_pieces)}): {', '.join(black_pieces)}.\n"
        f"מהלכים חוקיים אפשריים כעת: {', '.join(legal_moves[:30])}."
    )


def uci_line_to_san(fen, uci_moves_str):
    try:
        b = chess.Board(fen)
        san_moves = []
        for uci in uci_moves_str.split()[:8]:
            move = chess.Move.from_uci(uci)
            if move in b.legal_moves:
                prefix = f"{b.fullmove_number}." if b.turn == chess.WHITE else (f"{b.fullmove_number}..." if not san_moves else "")
                san_moves.append(f"{prefix}{b.san(move)}")
                b.push(move)
            else:
                break
        return " ".join(san_moves) if san_moves else uci_moves_str
    except Exception:
        return uci_moves_str


def get_lichess_eval(fen):
    token = clean_api_key(os.getenv("LICHESS_TOKEN"))
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    url = "https://lichess.org/api/cloud-eval"
    params = {"fen": fen, "multiPv": 3}
    try:
        res = requests.get(url, headers=headers, params=params, timeout=8)
        if res.status_code == 200:
            return res.json()
    except Exception:
        pass
    return None


def build_embedded_board_html(fen_str, white_pct_val, eval_label_val):
    safe_fen = json.dumps(fen_str)
    safe_pct = max(5, min(95, int(white_pct_val)))
    safe_eval = json.dumps(str(eval_label_val))
    return f"""
<!DOCTYPE html>
<html translate="no">
<head>
  <meta name="google" content="notranslate">
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/chessboard-js/1.0.0/chessboard-1.0.0.min.css">
  <script src="https://code.jquery.com/jquery-3.6.0.min.js"></script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/chessboard-js/1.0.0/chessboard-1.0.0.min.js"></script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js"></script>
  <style>
    body {{
      background: #FFFFFF;
      margin: 0;
      padding: 6px 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      font-family: 'Assistant', sans-serif;
    }}
    .board-stage {{
      display: flex;
      align-items: stretch;
      gap: 12px;
      direction: ltr;
    }}
    #myBoard {{
      width: 410px;
      border: 1px solid #1A2430;
    }}
    .eval-bar-wrap {{
      width: 24px;
      border: 1px solid #1A2430;
      display: flex;
      flex-direction: column;
      background: #1A2430;
      position: relative;
      overflow: hidden;
    }}
    .eval-white-fill {{
      background: #F6F3EC;
      width: 100%;
      transition: height 0.25s ease;
    }}
    .eval-black-fill {{
      background: #1A2430;
      flex: 1;
      width: 100%;
    }}
    .eval-badge {{
      margin-top: 8px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.85rem;
      font-weight: 700;
      color: #1A2430;
      background: #F6F3EC;
      border: 1px solid #1A2430;
      padding: 4px 10px;
      direction: ltr;
    }}
    .controls-row {{
      display: flex;
      gap: 8px;
      width: 410px;
      margin-top: 10px;
      direction: ltr;
    }}
    .nav-btn {{
      flex: 1;
      background: #1A2430;
      color: #FFFFFF;
      border: 1px solid #1A2430;
      padding: 8px 12px;
      font-family: 'Assistant', sans-serif;
      font-weight: 700;
      font-size: 0.95rem;
      cursor: pointer;
    }}
    .nav-btn:hover:not(:disabled) {{
      background: #E14658;
      border-color: #E14658;
    }}
    .nav-btn:disabled {{
      opacity: 0.35;
      cursor: not-allowed;
    }}
    .fen-readout {{
      margin-top: 8px;
      width: 410px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.72rem;
      color: #5A6572;
      word-break: break-all;
      text-align: left;
      direction: ltr;
    }}
  </style>
</head>
<body>
  <div class="board-stage">
    <div class="eval-bar-wrap">
      <div class="eval-black-fill"></div>
      <div class="eval-white-fill" id="whiteFill" style="height: {safe_pct}%;"></div>
    </div>
    <div id="myBoard"></div>
  </div>
  <div class="controls-row">
    <button type="button" class="nav-btn" id="btnForward">מסע קדימה</button>
    <button type="button" class="nav-btn" id="btnBack">מסע אחורה</button>
  </div>
  <div class="eval-badge" id="evalLabel">STOCKFISH EVAL: {safe_eval}</div>
  <div class="fen-readout" id="fenText"></div>

  <script>
    var START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    var initFen = {safe_fen};
    var game = new Chess();
    if (!game.load(initFen)) {{
      game = new Chess(START_FEN);
      initFen = START_FEN;
    }}
    var historyStack = [initFen];
    var historyIndex = 0;
    var board = null;

    function refreshMeta() {{
      var el = document.getElementById("fenText");
      if (el) el.innerText = "FEN: " + game.fen();
      var backBtn = document.getElementById("btnBack");
      var fwdBtn = document.getElementById("btnForward");
      if (backBtn) backBtn.disabled = (historyIndex <= 0);
      if (fwdBtn) fwdBtn.disabled = (historyIndex >= historyStack.length - 1);
    }}

    function pushFen(fenStr) {{
      if (historyStack[historyIndex] !== fenStr) {{
        historyStack = historyStack.slice(0, historyIndex + 1);
        historyStack.push(fenStr);
        historyIndex = historyStack.length - 1;
      }}
      refreshMeta();
    }}

    function onDragStart(source, piece) {{
      if (game.game_over()) return false;
      if ((game.turn() === 'w' && piece.search(/^b/) !== -1) ||
          (game.turn() === 'b' && piece.search(/^w/) !== -1)) {{
        return false;
      }}
    }}

    function onDrop(source, target) {{
      var move = game.move({{
        from: source,
        to: target,
        promotion: 'q'
      }});
      if (move === null) return 'snapback';
      pushFen(game.fen());
    }}

    function onSnapEnd() {{
      if (board) board.position(game.fen());
    }}

    document.getElementById("btnBack").addEventListener("click", function() {{
      if (historyIndex > 0) {{
        historyIndex -= 1;
        var nextGame = new Chess();
        if (nextGame.load(historyStack[historyIndex])) {{
          game = nextGame;
          if (board) board.position(game.fen(), false);
          refreshMeta();
        }}
      }}
    }});

    document.getElementById("btnForward").addEventListener("click", function() {{
      if (historyIndex < historyStack.length - 1) {{
        historyIndex += 1;
        var nextGame = new Chess();
        if (nextGame.load(historyStack[historyIndex])) {{
          game = nextGame;
          if (board) board.position(game.fen(), false);
          refreshMeta();
        }}
      }}
    }});

    $(document).ready(function() {{
      board = Chessboard('myBoard', {{
        draggable: true,
        position: game.fen(),
        onDragStart: onDragStart,
        onDrop: onDrop,
        onSnapEnd: onSnapEnd,
        pieceTheme: function(piece) {{
          return 'https://lichess1.org/assets/piece/cburnett/' + piece + '.svg';
        }}
      }});
      refreshMeta();
    }});
  </script>
</body>
</html>
"""


col_board_side, col_coach_side = st.columns([1.05, 1.25], gap="large")

eval_data = get_lichess_eval(st.session_state.current_fen)

white_bar_pct = 50
eval_display_str = "0.0"
formatted_pvs = []

if eval_data and "pvs" in eval_data and len(eval_data["pvs"]) > 0:
    top_pv = eval_data["pvs"][0]
    if "cp" in top_pv:
        cp = top_pv["cp"]
        eval_display_str = f"{cp/100:+.2f}"
        white_bar_pct = max(5, min(95, int(50 + (cp / 15))))
    elif "mate" in top_pv:
        m = top_pv["mate"]
        eval_display_str = f"M{m}"
        white_bar_pct = 98 if m > 0 else 2

    for idx, pv in enumerate(eval_data["pvs"][:3]):
        if "cp" in pv:
            sc = pv["cp"] / 100
            sc_str = f"{sc:+.2f}"
        elif "mate" in pv:
            sc_str = f"M{pv['mate']}"
        else:
            sc_str = "0.00"
        san_line = uci_line_to_san(st.session_state.current_fen, pv.get("moves", ""))
        formatted_pvs.append((sc_str, san_line, idx == 0))

with col_board_side:
    st.markdown("""
    <div class="section-tag">
        <span>02 // לוח ניתוח אינטראקטיבי</span>
        <span>AUTO-SYNC BOARD</span>
    </div>
    """, unsafe_allow_html=True)

    board_html = build_embedded_board_html(
        st.session_state.current_fen,
        white_bar_pct,
        eval_display_str
    )
    components.html(board_html, height=565, scrolling=False)

    depth_val = eval_data.get("depth", "LIVE") if eval_data else "AI"
    st.markdown(f"""
    <div class="section-tag" style="margin-top:16px;">
        <span>קווי מנוע מובילים (STOCKFISH)</span>
        <span>DEPTH: {depth_val}</span>
    </div>
    """, unsafe_allow_html=True)

    if formatted_pvs:
        for sc_str, san_line, is_top in formatted_pvs:
            tag_cls = "score-tag-coral" if is_top else "score-tag"
            st.markdown(f"""
            <div class="pv-editorial">
                <span class="{tag_cls}">{sc_str}</span>
                <span style="color:#1A2430;">{san_line}</span>
            </div>
            """, unsafe_allow_html=True)
    else:
        st.markdown("""
        <div class="pv-editorial">
            <span class="score-tag">READY</span>
            <span style="color:#5A6572; font-family:'Assistant',sans-serif;">העמדה מסונכרנת — שלח הודעה למאמן מימין</span>
        </div>
        """, unsafe_allow_html=True)

with col_coach_side:
    st.markdown("""
    <div class="section-tag">
        <span>01 // התייעצות וצ׳אט רציף עם המאמן</span>
        <span>LIVE COACH DIALOGUE</span>
    </div>
    """, unsafe_allow_html=True)

    fen_widget_key = f"fen_input_box_{st.session_state.fen_box_nonce}"
    pasted_val = st.text_input(
        "הדבק עמדת FEN (או PGN) — מתעדכן אוטומטית על הלוח:",
        value=st.session_state.current_fen,
        key=fen_widget_key,
        placeholder="הדבק כאן מחרוזת FEN מלאה ולחץ Enter או הקלק מחוץ לשדה..."
    )

    if pasted_val.strip() and pasted_val.strip() != st.session_state.current_fen:
        parsed_fen, parsed_pgn, err_msg = parse_position_input(pasted_val)
        if err_msg:
            st.session_state.fen_error_msg = err_msg
        elif parsed_fen and parsed_fen != st.session_state.current_fen:
            st.session_state.fen_error_msg = ""
            st.session_state.current_fen = parsed_fen
            st.session_state.current_pgn = parsed_pgn or ""
            st.session_state.board_sync_nonce += 1
            st.session_state.fen_box_nonce += 1
            st.rerun()

    if st.session_state.fen_error_msg:
        st.error(st.session_state.fen_error_msg)

    col_reset_b, col_clear_chat_b = st.columns([1, 1], gap="small")
    with col_reset_b:
        if st.button("אפס לעמדת פתיחה"):
            st.session_state.current_fen = START_FEN
            st.session_state.fen_error_msg = ""
            st.session_state.current_pgn = ""
            st.session_state.board_sync_nonce += 1
            st.session_state.fen_box_nonce += 1
            st.rerun()
    with col_clear_chat_b:
        if st.button("נקה היסטוריית צ׳אט"):
            st.session_state.chat_messages = []
            st.rerun()

    st.markdown("""
    <div class="section-tag" style="margin-top:20px;">
        <span>היסטוריית השיחה הפתוחה</span>
        <span>PERSISTENT THREAD</span>
    </div>
    """, unsafe_allow_html=True)

    if st.session_state.chat_messages:
        for idx, msg in enumerate(st.session_state.chat_messages):
            if msg["role"] == "user":
                with st.chat_message("user"):
                    st.write(msg["content"])
                    if msg.get("fen"):
                        st.caption(f"FEN: {msg['fen']}")
            else:
                with st.chat_message("assistant"):
                    st.markdown(msg["content"])
    else:
        st.caption("השיחה פתוחה — כתוב למאמן על העמדה שעל הלוח או לחץ על שליחה לניתוח מקיף. כל תשובה שתקבל תישאר פתוחה להמשך התכתבות.")

    prompt_widget_key = f"user_chat_input_{st.session_state.prompt_box_nonce}"
    user_question = st.text_area(
        "כתוב למאמן (שאלת המשך על תשובה קודמת או ניתוח עמדה):",
        height=105,
        key=prompt_widget_key,
        placeholder="לדוגמה: למה הצעת את המסע הזה? מה קורה אם השחור מגיב ב-g6 או ב-Qh4?"
    )

    send_btn = st.button("שלח למאמן / נתח עמדה")

    if send_btn:
        clean_q = user_question.strip() if user_question else ""
        display_q = clean_q if clean_q else "ניתוח אסטרטגי וטקטי מקיף של העמדה הנוכחית על הלוח"

        st.session_state.chat_messages.append({
            "role": "user",
            "content": display_q,
            "fen": st.session_state.current_fen
        })

        status_placeholder = st.empty()
        with st.spinner("המאמן בודק את הכלים על הלוח ומגבש תשובה..."):
            api_key = clean_api_key(os.getenv("GEMINI_API_KEY"))
            if not api_key:
                st.session_state.chat_messages.append({
                    "role": "assistant",
                    "content": "⚠️ לא נמצא מפתח API תקין בקובץ `.env` או ב-Secrets."
                })
            else:
                board_inventory = describe_board_explicitly(st.session_state.current_fen)
                engine_summary = "\n".join([f"- ציון {sc}: `{line}`" for sc, line, _ in formatted_pvs]) if formatted_pvs else "אין הערכת ענן לעמדה זו — חשב בעצמך בדייקנות"

                recent_history = st.session_state.chat_messages[-9:-1]
                history_lines = []
                for m_item in recent_history:
                    role_label = "המשתמש" if m_item["role"] == "user" else "המאמן"
                    clipped = m_item["content"][:1800]
                    history_lines.append(f"[{role_label}]: {clipped}")
                history_block = "\n\n".join(history_lines) if history_lines else "אין הודעות קודמות בשיחה זו."

                is_followup = len(recent_history) > 0 and bool(clean_q)
                if is_followup:
                    task_instructions = "ענה בצורה ממוקדת, ברורה ומעמיקה על שאלת ההמשך בהתייחס לשיחה ולעמדה שעל הלוח כעת, ובמידת הצורך פרט וריאציות מדויקות ותוכניות לשני הצדדים."
                else:
                    task_instructions = """כתוב דו״ח מסודר בעברית הכולל:
### 1. הערכת עמדה ותשובה ישירה לשאלה
מי עומד טוב יותר בעמדה ספציפית זו, מה גודל היתרון, ותשובה ישירה ומנומקת לשאלת המשתמש (אם נשאלה).

### 2. חולשות מבניות ונקודות תורפה
ניתוח מדויק של מבנה הרגלים, משבצות חלשות, ויחסי הכלים הקיימים כרגע על הלוח בלבד.

### 3. תוכניות משחק כלליות
* **תוכנית הלבן:** איך לפתח את שאר הכלים, לאן להצריח, והיכן לתקוף.
* **תוכנית השחור:** כיצד לפתח את אגף המלכה, איך להתמודד עם הלחץ במרכז ובאגף המלך, ומהן האפשרויות העיקריות שלו.

### 4. וריאציות מפתח ואיומים טקטיים
הסבר את הרעיון האסטרטגי והטקטי מאחורי המשכי המנוע המובילים והאיומים המיידיים בעמדה."""

                prompt = f"""אתה מאמן שחמט ברמת רב-אמן (Grandmaster) הכותב בעברית תקנית, עשירה, אלגנטית ומדויקת, ומנהל דו-שיח רציף עם התלמיד שלך.

כללי ברזל שאסור להפר לעולם:
1. הסתמך **אך ורק** על רשימת הכלים המדויקת שסופקה לך למטה עבור העמדה הנוכחית! אל תמציא שכלים הוחלפו או הוזזו אם הם מופיעים ברשימה.
2. כל מסע שחמט, קו וריאציה או סימון משבצת חייב להיות בכתיב אלגברי תקני (כמו `Bxf4`, `Nc6`, `O-O-O`, `g4`, `Qf3`) ועטוף בתוך גרש בודד (`backticks`). לעולם אל תכתוב כתיב מחשב כמו `d6f4` או `b8c6`.
3. שמור על המשכיות טבעית מול הודעות קודמות בשיחה, וענה ישירות על שאלת ההמשך או ההתלבטות של המשתמש.

היסטוריית השיחה האחרונה:
{history_block}

מפת הלוח המדויקת ברגע זה:
- FEN: {st.session_state.current_fen}
- רצף מהלכים שהוביל לעמדה: {st.session_state.current_pgn if st.session_state.current_pgn else 'לא צוין'}
{board_inventory}

קווי המנוע המובילים של Stockfish לעמדה זו:
{engine_summary}

הודעת המשתמש הנוכחית: {display_q}

{task_instructions}"""

                models_to_try = ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"]
                success = False
                last_err = ""
                max_attempts = 6
                for m_name in models_to_try:
                    for attempt in range(1, max_attempts + 1):
                        try:
                            answer_text = call_gemini_rest(m_name, prompt, api_key)
                            st.session_state.chat_messages.append({
                                "role": "assistant",
                                "content": answer_text
                            })
                            success = True
                            break
                        except Exception as e:
                            last_err = str(e)
                            if is_transient_503_or_overload(last_err) and attempt < max_attempts:
                                status_placeholder.info(
                                    f"שגיאת עומס זמנית ({m_name}) — מנסה שוב בעוד 2 שניות (ניסיון {attempt}/{max_attempts})..."
                                )
                                time.sleep(2)
                                continue
                            break
                    if success:
                        break
                status_placeholder.empty()
                if not success:
                    st.session_state.chat_messages.append({
                        "role": "assistant",
                        "content": f"⚠️ לא התקבלה תשובה מהשרת: {last_err}"
                    })

        st.session_state.prompt_box_nonce += 1
        st.rerun()
