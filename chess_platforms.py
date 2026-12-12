"""Chess.com / Lichess game import, blunder & motif analysis, puzzle verification,
weekly mistakes report, and opening repertoire helper.
"""

import datetime
import io
import json
import logging
import re
from collections import Counter, defaultdict

import chess
import chess.engine
import chess.pgn
import requests

logger = logging.getLogger("rubinstein_coach.platforms")

PIECE_VALUES = {
    chess.PAWN: 100,
    chess.KNIGHT: 320,
    chess.BISHOP: 330,
    chess.ROOK: 500,
    chess.QUEEN: 900,
    chess.KING: 0,
}

CHESSCOM_HEADERS = {
    "User-Agent": "RubinsteinChessCoach/1.0 (https://github.com/chess_coach)",
    "Accept": "application/json",
}


def _clean_username(username: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "", (username or "").strip())


def _extract_opening_from_headers(headers) -> str:
    opening = headers.get("Opening") or ""
    if opening and opening != "?":
        return opening
    eco_url = headers.get("ECOUrl") or ""
    if eco_url:
        slug = eco_url.rstrip("/").split("/")[-1]
        slug = re.sub(r"-\d+\..*$", "", slug)
        return slug.replace("-", " ").strip()
    eco = headers.get("ECO") or ""
    return eco


def _parse_pgn_final_fen(pgn_text: str):
    try:
        game = chess.pgn.read_game(io.StringIO(pgn_text))
        if not game:
            return None, 0
        board = game.board()
        cnt = 0
        for mv in game.mainline_moves():
            board.push(mv)
            cnt += 1
        return board.fen(), cnt
    except Exception:
        return None, 0


def _result_for_player(result_str: str, player_color: str) -> str:
    if result_str == "1/2-1/2":
        return "תיקו"
    if result_str == "1-0":
        return "ניצחון" if player_color == "w" else "הפסד"
    if result_str == "0-1":
        return "ניצחון" if player_color == "b" else "הפסד"
    return "לא ידוע"


def fetch_chesscom_games(username: str, limit: int = 10):
    clean_user = _clean_username(username)
    if not clean_user:
        return [], "נא להזין שם משתמש תקין של Chess.com."

    try:
        arch_res = requests.get(
            f"https://api.chess.com/pub/player/{clean_user.lower()}/games/archives",
            headers=CHESSCOM_HEADERS,
            timeout=10,
        )
        if arch_res.status_code == 404:
            return [], f"המשתמש '{clean_user}' לא נמצא ב-Chess.com."
        if arch_res.status_code != 200:
            return [], f"שגיאה בקבלת משחקים מ-Chess.com (קוד {arch_res.status_code})."

        archives = arch_res.json().get("archives") or []
        if not archives:
            return [], f"לא נמצאו משחקים ציבוריים עבור '{clean_user}'."

        collected = []
        for arch_url in reversed(archives[-4:]):
            if len(collected) >= limit:
                break
            g_res = requests.get(arch_url, headers=CHESSCOM_HEADERS, timeout=12)
            if g_res.status_code != 200:
                continue
            month_games = g_res.json().get("games") or []
            for g in reversed(month_games):
                pgn = (g.get("pgn") or "").strip()
                if not pgn or g.get("rules", "chess") != "chess":
                    continue
                white_info = g.get("white") or {}
                black_info = g.get("black") or {}
                w_name = white_info.get("username", "White")
                b_name = black_info.get("username", "Black")
                player_color = "w" if w_name.lower() == clean_user.lower() else "b"
                opponent = b_name if player_color == "w" else w_name

                pgn_game = chess.pgn.read_game(io.StringIO(pgn))
                headers = pgn_game.headers if pgn_game else {}
                res_str = headers.get("Result", "*") if headers else "*"
                res_he = _result_for_player(res_str, player_color)
                opening = _extract_opening_from_headers(headers) if headers else ""
                final_fen, move_cnt = _parse_pgn_final_fen(pgn)
                if not final_fen:
                    continue

                end_ts = g.get("end_time") or 0
                dt_str = (
                    datetime.datetime.fromtimestamp(end_ts).strftime("%d.%m %H:%M")
                    if end_ts
                    else ""
                )
                color_he = "לבן" if player_color == "w" else "שחור"
                time_cls = g.get("time_class", "")
                collected.append(
                    {
                        "source": "chesscom",
                        "external_id": f"chesscom:{g.get('url', '') or end_ts}",
                        "title": f"Chess.com · {res_he} ({color_he}) נגד {opponent} · {dt_str}",
                        "white": w_name,
                        "black": b_name,
                        "opponent": opponent,
                        "player_color": player_color,
                        "result": res_he,
                        "time_class": time_cls,
                        "opening": opening or "פתיחה כללית",
                        "move_count": move_cnt,
                        "pgn": pgn,
                        "fen": final_fen,
                        "url": g.get("url", ""),
                        "date": dt_str,
                    }
                )
                if len(collected) >= limit:
                    break

        if not collected:
            return [], f"לא נמצאו משחקי שחמט רגילים אחרונים עבור '{clean_user}'."
        return collected, ""
    except requests.Timeout:
        return [], "תם הזמן לחיבור ל-Chess.com. נסה שוב בעוד רגע."
    except Exception as e:
        logger.warning("fetch_chesscom_games error: %s", e)
        return [], "אירעה שגיאה בטעינת המשחקים מ-Chess.com."


def fetch_lichess_games(username: str, limit: int = 10, token: str = ""):
    clean_user = _clean_username(username)
    if not clean_user:
        return [], "נא להזין שם משתמש תקין של Lichess."

    headers = {
        "Accept": "application/x-ndjson",
        "User-Agent": "RubinsteinChessCoach/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    try:
        res = requests.get(
            f"https://lichess.org/api/games/user/{clean_user}",
            headers=headers,
            params={
                "max": str(max(1, min(20, int(limit)))),
                "pgnInJson": "true",
                "opening": "true",
                "perfType": "ultraBullet,bullet,blitz,rapid,classical,correspondence",
            },
            timeout=14,
        )
        if res.status_code == 404:
            return [], f"המשתמש '{clean_user}' לא נמצא ב-Lichess."
        if res.status_code != 200:
            return [], f"שגיאה בקבלת משחקים מ-Lichess (קוד {res.status_code})."

        collected = []
        for line in res.text.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                g = json.loads(line)
            except Exception:
                continue
            if g.get("variant", "standard") != "standard":
                continue
            pgn = (g.get("pgn") or "").strip()
            if not pgn:
                continue
            players = g.get("players") or {}
            w_user = ((players.get("white") or {}).get("user") or {}).get("name", "White")
            b_user = ((players.get("black") or {}).get("user") or {}).get("name", "Black")
            player_color = "w" if w_user.lower() == clean_user.lower() else "b"
            opponent = b_user if player_color == "w" else w_user

            winner = g.get("winner")
            if not winner:
                res_he = "תיקו" if g.get("status") in ("draw", "stalemate") else "לא ידוע"
            elif (winner == "white" and player_color == "w") or (
                winner == "black" and player_color == "b"
            ):
                res_he = "ניצחון"
            else:
                res_he = "הפסד"

            opening_name = (g.get("opening") or {}).get("name") or "פתיחה כללית"
            final_fen, move_cnt = _parse_pgn_final_fen(pgn)
            if not final_fen:
                continue

            ts_ms = g.get("lastMoveAt") or g.get("createdAt") or 0
            dt_str = (
                datetime.datetime.fromtimestamp(ts_ms / 1000.0).strftime("%d.%m %H:%M")
                if ts_ms
                else ""
            )
            color_he = "לבן" if player_color == "w" else "שחור"
            gid = g.get("id", "")
            collected.append(
                {
                    "source": "lichess",
                    "external_id": f"lichess:{gid}",
                    "title": f"Lichess · {res_he} ({color_he}) נגד {opponent} · {dt_str}",
                    "white": w_user,
                    "black": b_user,
                    "opponent": opponent,
                    "player_color": player_color,
                    "result": res_he,
                    "time_class": g.get("speed", ""),
                    "opening": opening_name,
                    "move_count": move_cnt,
                    "pgn": pgn,
                    "fen": final_fen,
                    "url": f"https://lichess.org/{gid}" if gid else "",
                    "date": dt_str,
                }
            )
            if len(collected) >= limit:
                break

        if not collected:
            return [], f"לא נמצאו משחקים רגילים אחרונים עבור '{clean_user}' ב-Lichess."
        return collected, ""
    except requests.Timeout:
        return [], "תם הזמן לחיבור ל-Lichess. נסה שוב בעוד רגע."
    except Exception as e:
        logger.warning("fetch_lichess_games error: %s", e)
        return [], "אירעה שגיאה בטעינת המשחקים מ-Lichess."


def _static_eval_white_cp(board: chess.Board) -> int:
    if board.is_checkmate():
        return -10000 if board.turn == chess.WHITE else 10000
    if board.is_stalemate() or board.is_insufficient_material():
        return 0
    score = 0
    center_squares = {chess.D4, chess.E4, chess.D5, chess.E5}
    for sq in chess.SQUARES:
        p = board.piece_at(sq)
        if not p:
            continue
        val = PIECE_VALUES[p.piece_type]
        if sq in center_squares and p.piece_type in (chess.PAWN, chess.KNIGHT, chess.BISHOP):
            val += 15
        score += val if p.color == chess.WHITE else -val
    return score


def _quick_tactical_white_cp(board: chess.Board, depth: int = 2) -> tuple:
    """Fast pure-Python 2-ply minimax with captures priority (used when Stockfish is absent)."""
    if board.is_checkmate():
        return (-10000 if board.turn == chess.WHITE else 10000), None
    if board.is_stalemate() or board.is_insufficient_material():
        return 0, None
    if depth <= 0:
        return _static_eval_white_cp(board), None

    legal = list(board.legal_moves)
    # Order captures and checks first for better accuracy & speed
    legal.sort(
        key=lambda m: (board.is_capture(m), board.gives_check(m)),
        reverse=True,
    )
    maximizing = board.turn == chess.WHITE
    best_move = legal[0]
    best_score = -999999 if maximizing else 999999

    if depth == 1:
        for mv in legal:
            board.push(mv)
            sc = _static_eval_white_cp(board)
            board.pop()
            if (maximizing and sc > best_score) or (not maximizing and sc < best_score):
                best_score = sc
                best_move = mv
        return best_score, best_move

    # Depth 2: inspect top 18 candidate moves + opponent best reply
    for mv in legal[:18]:
        board.push(mv)
        sc, _ = _quick_tactical_white_cp(board, depth=1)
        board.pop()
        if (maximizing and sc > best_score) or (not maximizing and sc < best_score):
            best_score = sc
            best_move = mv
    return best_score, best_move


def classify_mistake_motif(
    board_before: chess.Board,
    move_played: chess.Move,
    best_move: chess.Move = None,
    is_mate_swing: bool = False,
) -> str:
    if is_mate_swing:
        return "החמצת מט / הגנת מלך"

    mover_color = board_before.turn
    opp_color = not mover_color

    # Check if best_move creates a fork (>= 2 higher-value or undefended pieces attacked)
    if best_move and best_move in board_before.legal_moves:
        b_best = board_before.copy(stack=False)
        b_best.push(best_move)
        if b_best.is_checkmate():
            return "החמצת מט / הגנת מלך"
        attacked_sqs = b_best.attacks(best_move.to_square)
        valuable_targets = 0
        for sq in attacked_sqs:
            tgt = b_best.piece_at(sq)
            if tgt and tgt.color == opp_color and tgt.piece_type in (
                chess.QUEEN,
                chess.ROOK,
                chess.BISHOP,
                chess.KNIGHT,
                chess.KING,
            ):
                valuable_targets += 1
        if valuable_targets >= 2:
            moved_piece = board_before.piece_at(best_move.from_square)
            if moved_piece and moved_piece.piece_type == chess.KNIGHT:
                return "פספוס מזלג פרש"
            return "פספוס איום כפול"

    # Check if the played move left a piece hanging / captured unfavorably
    b_after = board_before.copy(stack=False)
    b_after.push(move_played)
    for sq in chess.SQUARES:
        p = b_after.piece_at(sq)
        if p and p.color == mover_color and p.piece_type != chess.KING:
            attackers = len(b_after.attackers(opp_color, sq))
            defenders = len(b_after.attackers(mover_color, sq))
            if attackers > defenders and PIECE_VALUES[p.piece_type] >= 300:
                return "כלי תלוי / איבוד חומר"

    if board_before.fullmove_number <= 10:
        return "טעות בפתיחה"

    minor_major_cnt = sum(
        1
        for sq in chess.SQUARES
        if (p := board_before.piece_at(sq)) and p.piece_type not in (chess.PAWN, chess.KING)
    )
    if minor_major_cnt <= 5:
        return "טעות בסיום"

    return "טעות טקטית"


def analyze_pgn_blunders(
    pgn_text: str,
    player_color: str = None,
    sf_path: str = None,
    stockfish_semaphore=None,
    max_plies: int = 56,
    top_n: int = 3,
):
    """Scan a PGN for blunders using Stockfish (if installed) or pure-Python fallback.

    Returns (markdown_summary, list_of_mistake_bank_dicts).
    Each entry stores `fen_before` so the user can interactively solve the puzzle!
    """
    if not pgn_text:
        return "", []
    try:
        game = chess.pgn.read_game(io.StringIO(pgn_text[:15000]))
        if game is None:
            return "", []
        board = game.board()
        moves = list(game.mainline_moves())
        if not moves:
            return "", []

        start_idx = max(0, len(moves) - max_plies)
        for m in moves[:start_idx]:
            board.push(m)

        swings = []

        def _evaluate_positions_with_engine(engine_obj):
            prev_info = engine_obj.analyse(board, chess.engine.Limit(time=0.06))
            prev_w = prev_info["score"].white()
            prev_cp = prev_w.score(mate_score=10000)
            best_prev = prev_info.get("pv", [None])[0]
            for m in moves[start_idx:]:
                mover_is_white = board.turn == chess.WHITE
                mover_code = "w" if mover_is_white else "b"
                fen_before = board.fen()
                move_num = board.fullmove_number
                dot = "." if mover_is_white else "..."
                san = board.san(m)
                m_uci = m.uci()
                best_uci = best_prev.uci() if (best_prev and best_prev in board.legal_moves) else ""
                best_san = board.san(best_prev) if best_uci else ""
                board_before_copy = board.copy(stack=False)

                board.push(m)
                fen_after = board.fen()
                cur_info = engine_obj.analyse(board, chess.engine.Limit(time=0.06))
                cur_w = cur_info["score"].white()
                cur_cp = cur_w.score(mate_score=10000)

                if prev_cp is not None and cur_cp is not None:
                    drop = (prev_cp - cur_cp) if mover_is_white else (cur_cp - prev_cp)
                    matches_player = (player_color is None) or (mover_code == player_color)
                    if drop >= 120 and matches_player and best_uci and best_uci != m_uci:
                        is_mate_swing = prev_w.is_mate() or cur_w.is_mate() or abs(cur_cp) >= 9000
                        motif = classify_mistake_motif(
                            board_before_copy, m, best_prev, is_mate_swing=is_mate_swing
                        )
                        swings.append(
                            (
                                drop,
                                f"{move_num}{dot} {san}",
                                prev_cp / 100.0,
                                cur_cp / 100.0,
                                best_san,
                                best_uci,
                                fen_before,
                                fen_after,
                                m_uci,
                                motif,
                            )
                        )
                prev_w = cur_w
                prev_cp = cur_cp
                best_prev = cur_info.get("pv", [None])[0]

        if sf_path:
            if stockfish_semaphore:
                with stockfish_semaphore:
                    with chess.engine.SimpleEngine.popen_uci(sf_path) as engine:
                        _evaluate_positions_with_engine(engine)
            else:
                with chess.engine.SimpleEngine.popen_uci(sf_path) as engine:
                    _evaluate_positions_with_engine(engine)
        else:
            prev_cp, best_prev = _quick_tactical_white_cp(board, depth=2)
            for m in moves[start_idx:]:
                mover_is_white = board.turn == chess.WHITE
                mover_code = "w" if mover_is_white else "b"
                fen_before = board.fen()
                move_num = board.fullmove_number
                dot = "." if mover_is_white else "..."
                san = board.san(m)
                m_uci = m.uci()
                best_uci = best_prev.uci() if (best_prev and best_prev in board.legal_moves) else ""
                best_san = board.san(best_prev) if best_uci else ""
                board_before_copy = board.copy(stack=False)

                board.push(m)
                fen_after = board.fen()
                cur_cp, next_best = _quick_tactical_white_cp(board, depth=2)
                drop = (prev_cp - cur_cp) if mover_is_white else (cur_cp - prev_cp)
                matches_player = (player_color is None) or (mover_code == player_color)
                if drop >= 130 and matches_player and best_uci and best_uci != m_uci:
                    is_mate_swing = abs(prev_cp) >= 9000 or abs(cur_cp) >= 9000
                    motif = classify_mistake_motif(
                        board_before_copy, m, best_prev, is_mate_swing=is_mate_swing
                    )
                    swings.append(
                        (
                            drop,
                            f"{move_num}{dot} {san}",
                            prev_cp / 100.0,
                            cur_cp / 100.0,
                            best_san,
                            best_uci,
                            fen_before,
                            fen_after,
                            m_uci,
                            motif,
                        )
                    )
                prev_cp = cur_cp
                best_prev = next_best

        swings.sort(key=lambda x: x[0], reverse=True)
        if not swings:
            return "לא נמצאה נפילת חומר או עמדה חדה מעל 1.2 רגלים במשחק זה.", []

        lines = []
        bank_entries = []
        today_lbl = datetime.datetime.now().strftime("%d.%m %H:%M")
        for (
            drop,
            mv_lbl,
            before_sc,
            after_sc,
            alt_san,
            alt_uci,
            fen_before,
            fen_after,
            m_uci,
            motif,
        ) in swings[:top_n]:
            alt_txt = f" (המסע המומלץ היה `{alt_san}`)" if alt_san else ""
            lines.append(f"- `{mv_lbl}` [{motif}]: הציון זז מ-{before_sc:+.2f} ל-{after_sc:+.2f}{alt_txt}")
            bank_entries.append(
                {
                    "title": f"{mv_lbl} · {motif} ({today_lbl})",
                    "fen": fen_before,
                    "fen_before": fen_before,
                    "fen_after": fen_after,
                    "pgn": pgn_text,
                    "mistake_uci": m_uci,
                    "best_uci": alt_uci,
                    "best_san": alt_san,
                    "drop_cp": int(drop),
                    "motif": motif,
                }
            )
        return "\n".join(lines), bank_entries
    except Exception as e:
        logger.warning("analyze_pgn_blunders error: %s", e)
        return "", []


def check_puzzle_move(
    fen_before: str,
    user_move_uci: str,
    best_uci: str = "",
    mistake_uci: str = "",
    sf_path: str = None,
) -> tuple:
    """Validate a user's attempt in interactive puzzle mode.

    Returns (is_correct: bool, feedback_he: str).
    """
    try:
        board = chess.Board(fen_before)
        user_mv = chess.Move.from_uci(user_move_uci)
        if user_mv not in board.legal_moves:
            return False, "המסע אינו חוקי בעמדה זו."
    except Exception:
        return False, "עמדה או מסע לא תקינים."

    if mistake_uci and user_move_uci == mistake_uci:
        return False, "אופס! זה בדיוק המסע השגוי מהמשחק המקורי. נסה לחפש חלופה טובה יותר."

    if best_uci and user_move_uci == best_uci:
        return True, "מדויק! מצאת את המסע המומלץ של המנוע."

    # Also allow immediate checkmate or an equally strong alternative move
    b_user = board.copy(stack=False)
    b_user.push(user_mv)
    if b_user.is_checkmate():
        return True, "מצוין! מצאת מט מיידי!"

    if best_uci and sf_path:
        try:
            best_mv = chess.Move.from_uci(best_uci)
            if best_mv in board.legal_moves:
                mover_white = board.turn == chess.WHITE
                with chess.engine.SimpleEngine.popen_uci(sf_path) as eng:
                    b_best = board.copy(stack=False)
                    b_best.push(best_mv)
                    sc_best = eng.analyse(b_best, chess.engine.Limit(time=0.05))["score"].white().score(mate_score=10000)
                    sc_user = eng.analyse(b_user, chess.engine.Limit(time=0.05))["score"].white().score(mate_score=10000)
                    diff = (sc_best - sc_user) if mover_white else (sc_user - sc_best)
                    if diff <= 35:
                        return True, "יפה מאוד! זהו מסע חלופי חזק השומר על היתרון."
        except Exception:
            pass

    return False, "לא מדויק — קיים מסע חזק יותר בעמדה. נסה שוב או בקש רמז."


def build_weekly_report(
    games: list,
    sf_path: str = None,
    stockfish_semaphore=None,
    max_games: int = 5,
) -> dict:
    """Aggregate recent games into a structured weekly mistakes & performance report."""
    subset = (games or [])[:max_games]
    wins = sum(1 for g in subset if g.get("result") == "ניצחון")
    losses = sum(1 for g in subset if g.get("result") == "הפסד")
    draws = sum(1 for g in subset if g.get("result") == "תיקו")

    all_blunders = []
    motif_counter = Counter()
    opening_stats = defaultdict(lambda: {"games": 0, "wins": 0, "losses": 0})

    for g in subset:
        op = g.get("opening") or "פתיחה כללית"
        opening_stats[op]["games"] += 1
        if g.get("result") == "ניצחון":
            opening_stats[op]["wins"] += 1
        elif g.get("result") == "הפסד":
            opening_stats[op]["losses"] += 1

        _, blunders = analyze_pgn_blunders(
            g.get("pgn", ""),
            player_color=g.get("player_color"),
            sf_path=sf_path,
            stockfish_semaphore=stockfish_semaphore,
            max_plies=44,
            top_n=2,
        )
        for b in blunders:
            b["game_title"] = g.get("title", "")
            motif_counter[b.get("motif", "טעות טקטית")] += 1
            all_blunders.append(b)

    all_blunders.sort(key=lambda x: x.get("drop_cp", 0), reverse=True)
    top_blunders = all_blunders[:3]

    return {
        "games_scanned": len(subset),
        "wins": wins,
        "losses": losses,
        "draws": draws,
        "top_motifs": motif_counter.most_common(3),
        "top_blunders": top_blunders,
        "all_blunders": all_blunders,
        "opening_stats": dict(opening_stats),
    }


def summarize_openings_for_coach(games: list) -> str:
    if not games:
        return "אין משחקים מיובאים עדיין — תן המלצת פתיחות כללית לפי הרמה."
    by_color = {"w": Counter(), "b": Counter()}
    wins_by_op = Counter()
    losses_by_op = Counter()
    for g in games[:15]:
        col = g.get("player_color", "w")
        op = g.get("opening") or "פתיחה כללית"
        by_color[col][op] += 1
        if g.get("result") == "ניצחון":
            wins_by_op[(col, op)] += 1
        elif g.get("result") == "הפסד":
            losses_by_op[(col, op)] += 1

    lines = []
    for col, label in [("w", "בלבן"), ("b", "בשחור")]:
        if by_color[col]:
            top_ops = []
            for op, cnt in by_color[col].most_common(4):
                w = wins_by_op[(col, op)]
                l = losses_by_op[(col, op)]
                top_ops.append(f"{op} ({cnt} משחקים: {w} ניצ', {l} הפס')")
            lines.append(f"- {label}: " + "; ".join(top_ops))
    return "\n".join(lines) if lines else "אין נתוני פתיחות מספיקים."
