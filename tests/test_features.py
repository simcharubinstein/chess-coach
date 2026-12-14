import datetime
import json
import os
import tempfile
import unittest
from unittest.mock import MagicMock, patch

import chess

from chess_platforms import (
    analyze_pgn_blunders,
    build_weekly_report,
    check_puzzle_move,
    fetch_chesscom_games,
    fetch_lichess_games,
    summarize_openings_for_coach,
)
from storage import PLAN_CLUB, PLAN_FREE, PLAN_PRO, RubinsteinStore


class TestStorageAndClubWorkflow(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmp_dir.name, "test_rubinstein.db")
        self.store = RubinsteinStore(
            db_path=self.db_path,
            pro_codes={"VIP2026"},
        )

    def tearDown(self):
        self.tmp_dir.cleanup()

    def test_auth_isolation_and_usage(self):
        u1, tok1, err1 = self.store.sign_up("alice@example.com", "secret123", "Alice")
        self.assertEqual(err1, "")
        self.assertIsNotNone(u1)
        self.assertEqual(u1["plan_tier"], PLAN_FREE)
        self.assertTrue(tok1.startswith("local:"))

        _, _, dup_err = self.store.sign_up("alice@example.com", "secret123", "Alice2")
        self.assertIn("קיימת", dup_err)

        _, _, bad_pw_err = self.store.sign_in("alice@example.com", "wrongpass")
        self.assertTrue(bool(bad_pw_err))

        u1_in, _, ok_err = self.store.sign_in("alice@example.com", "secret123")
        self.assertEqual(ok_err, "")
        self.assertEqual(u1_in["id"], u1["id"])

        u2, _, err2 = self.store.sign_up("bob@example.com", "secret123", "Bob")
        self.assertEqual(err2, "")

        self.store.save_game(u1["id"], "Alice Game", "1. e4 e5", chess.STARTING_FEN, source="manual")
        self.assertEqual(len(self.store.list_saved_games(u1["id"])), 1)
        self.assertEqual(len(self.store.list_saved_games(u2["id"])), 0)

        today = datetime.date.today().isoformat()
        self.assertEqual(self.store.get_daily_usage(u1["id"], today), 0)
        self.assertEqual(self.store.increment_daily_usage(u1["id"], today), 1)
        self.assertEqual(self.store.increment_daily_usage(u1["id"], today), 2)
        self.assertEqual(self.store.get_daily_usage(u2["id"], today), 0)

    def test_mistakes_spaced_repetition_and_pro_code(self):
        u, _, _ = self.store.sign_up("player@example.com", "password12", "Player")
        res, err = self.store.redeem_activation_code(u["id"], "vip2026")
        self.assertEqual(err, "")
        self.assertEqual(res["plan_tier"], PLAN_PRO)
        self.assertEqual(self.store.get_profile(u["id"])["plan_tier"], PLAN_PRO)

        added = self.store.upsert_mistakes(
            u["id"],
            [
                {
                    "title": "2...f6 blunder",
                    "fen": "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
                    "fen_before": "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
                    "mistake_uci": "f7f6",
                    "best_uci": "b8c6",
                    "best_san": "Nc6",
                    "drop_cp": 220,
                    "motif": "טעות בפתיחה",
                }
            ],
        )
        self.assertEqual(added, 1)
        # Deduplication check
        added_dup = self.store.upsert_mistakes(
            u["id"],
            [
                {
                    "title": "duplicate",
                    "fen_before": "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
                    "mistake_uci": "f7f6",
                    "best_uci": "b8c6",
                }
            ],
        )
        self.assertEqual(added_dup, 0)

        m_id = self.store.list_mistakes(u["id"])[0]["id"]
        after_fail = self.store.record_mistake_attempt(u["id"], m_id, solved=False)
        self.assertEqual(after_fail["attempts"], 1)
        self.assertEqual(after_fail["solved_count"], 0)
        self.assertFalse(after_fail["mastered"])

        after_solve1 = self.store.record_mistake_attempt(u["id"], m_id, solved=True)
        self.assertEqual(after_solve1["solved_count"], 1)
        self.assertFalse(after_solve1["mastered"])

        after_solve2 = self.store.record_mistake_attempt(u["id"], m_id, solved=True)
        self.assertEqual(after_solve2["solved_count"], 2)
        self.assertTrue(after_solve2["mastered"])

    def test_b2b_club_lifecycle_and_analytics(self):
        coach, _, _ = self.store.sign_up("coach@school.il", "coachpass", "Coach Dan")
        club, err = self.store.create_club(coach["id"], "חוג שחמט ת״א", max_students=2)
        self.assertEqual(err, "")
        self.assertTrue(club["access_code"].startswith("RUB-"))
        self.assertEqual(self.store.get_profile(coach["id"])["plan_tier"], PLAN_CLUB)

        s1, _, _ = self.store.sign_up("s1@school.il", "studpass1", "דני")
        s2, _, _ = self.store.sign_up("s2@school.il", "studpass2", "נועה")
        s3, _, _ = self.store.sign_up("s3@school.il", "studpass3", "תומר")

        c1, e1 = self.store.join_club_by_code(s1["id"], club["access_code"])
        self.assertEqual(e1, "")
        self.assertEqual(c1["id"], club["id"])

        c2, e2 = self.store.join_club_by_code(s2["id"], club["access_code"])
        self.assertEqual(e2, "")

        # Capacity limit check (max_students=2)
        c3, e3 = self.store.join_club_by_code(s3["id"], club["access_code"])
        self.assertIsNone(c3)
        self.assertIn("מלאה", e3)

        hw_count = self.store.assign_homework_to_club(
            club["id"],
            {
                "title": "מזלג פרש",
                "fen_before": chess.STARTING_FEN,
                "best_uci": "e2e4",
                "best_san": "e4",
                "motif": "פספוס מזלג פרש",
                "drop_cp": 250,
            },
        )
        self.assertEqual(hw_count, 2)

        s1_mistakes = self.store.list_mistakes(s1["id"])
        self.assertEqual(len(s1_mistakes), 1)
        self.store.record_mistake_attempt(s1["id"], s1_mistakes[0]["id"], solved=True, club_id=club["id"])
        self.store.record_mistake_attempt(s1["id"], s1_mistakes[0]["id"], solved=False, club_id=club["id"])

        overview = self.store.get_club_overview(club["id"])
        self.assertEqual(overview["summary"]["total_students"], 2)
        self.assertEqual(overview["summary"]["active_this_week"], 1)
        self.assertEqual(overview["summary"]["total_solved_week"], 1)
        dani = [st for st in overview["students"] if st["display_name"] == "דני"][0]
        self.assertEqual(dani["accuracy_pct"], 50)
        self.assertEqual(dani["top_motifs"][0][0], "פספוס מזלג פרש")


class TestChessPlatformsAndPuzzles(unittest.TestCase):
    def test_analyze_blunders_without_stockfish_and_puzzle_check(self):
        # White hangs a queen on h5? No: 1. e4 e5 2. Qh5 Nc6 3. Qxf7+?? or 1. e4 e5 2. Nf3 f6 3. Nxe5 fxe5??
        # Actually 1. e4 e5 2. Qh5 g6 3. Qxe5+ winning a rook/pawn, OR 1. e4 d5 2. exd5 Qxd5 3. Nc3 Qe5+ 4. Be2 Bg4 5. Nf3 Bxf3 6. gxf3 Qg5 7. d4 Qg2?
        # Simplest guaranteed hanging queen blunder: 1. e4 e5 2. Qh5 Nc6 3. Bc4 g6 4. Qf3 Nf6 5. d3 Nd4 6. Qg3?? Nxc2+ (or 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. Bxf7+??)
        pgn = '[Result "0-1"]\n1. e4 e5 2. Qh5 g6 3. Qg4 d5 4. Qg5 Qxg5 0-1'
        summary, entries = analyze_pgn_blunders(pgn, player_color="w", sf_path=None, max_plies=20)
        self.assertTrue(len(entries) >= 1)
        top = entries[0]
        self.assertTrue(top["fen_before"])
        self.assertNotEqual(top["fen_before"], top["fen_after"])
        self.assertTrue(top["best_uci"])
        self.assertEqual(top["mistake_uci"], "g4g5")

        # Repeating the original blunder must fail with specific message
        ok_bad, msg_bad = check_puzzle_move(
            top["fen_before"],
            top["mistake_uci"],
            best_uci=top["best_uci"],
            mistake_uci=top["mistake_uci"],
        )
        self.assertFalse(ok_bad)
        self.assertIn("השגוי מהמשחק", msg_bad)

        ok_good, _ = check_puzzle_move(
            top["fen_before"],
            top["best_uci"],
            best_uci=top["best_uci"],
            mistake_uci=top["mistake_uci"],
        )
        self.assertTrue(ok_good)

    @patch("chess_platforms.requests.get")
    def test_fetch_chesscom_and_weekly_report(self, mock_get):
        archives_resp = MagicMock(status_code=200)
        archives_resp.json.return_value = {"archives": ["https://api.chess.com/pub/player/testuser/games/2026/12"]}

        pgn_sample = (
            '[Event "Live Chess"]\n'
            '[White "testuser"]\n'
            '[Black "opponent1"]\n'
            '[Result "0-1"]\n'
            '[ECOUrl "https://www.chess.com/openings/Kings-Pawn-Opening"]\n\n'
            '1. e4 e5 2. Qh5 g6 3. Qg4 d5 4. Qg5 Qxg5 0-1'
        )
        month_resp = MagicMock(status_code=200)
        month_resp.json.return_value = {
            "games": [
                {
                    "rules": "chess",
                    "pgn": pgn_sample,
                    "white": {"username": "testuser"},
                    "black": {"username": "opponent1"},
                    "time_class": "rapid",
                    "end_time": 1765500000,
                    "url": "https://www.chess.com/game/live/123",
                }
            ]
        }
        mock_get.side_effect = [archives_resp, month_resp]

        games, err = fetch_chesscom_games("testuser", limit=10)
        self.assertEqual(err, "")
        self.assertEqual(len(games), 1)
        self.assertEqual(games[0]["player_color"], "w")
        self.assertEqual(games[0]["result"], "הפסד")

        report = build_weekly_report(games, sf_path=None, max_games=5)
        self.assertEqual(report["games_scanned"], 1)
        self.assertEqual(report["losses"], 1)
        self.assertTrue(len(report["top_blunders"]) >= 1)

        op_summary = summarize_openings_for_coach(games)
        self.assertIn("בלבן", op_summary)

    @patch("chess_platforms.requests.get")
    def test_fetch_lichess_games(self, mock_get):
        ndjson_line = json.dumps(
            {
                "id": "abc123",
                "variant": "standard",
                "speed": "blitz",
                "winner": "white",
                "createdAt": 1765500000000,
                "opening": {"name": "Italian Game"},
                "players": {
                    "white": {"user": {"name": "TestUser"}},
                    "black": {"user": {"name": "Rival"}},
                },
                "pgn": '[Result "1-0"]\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 1-0',
            }
        )
        resp = MagicMock(status_code=200, text=ndjson_line + "\n")
        mock_get.return_value = resp

        games, err = fetch_lichess_games("TestUser", limit=10)
        self.assertEqual(err, "")
        self.assertEqual(len(games), 1)
        self.assertEqual(games[0]["source"], "lichess")
        self.assertEqual(games[0]["result"], "ניצחון")
        self.assertEqual(games[0]["opening"], "Italian Game")


class TestOpeningCoursesAndPlans(unittest.TestCase):
    def test_jobava_london_and_variant_plans(self):
        from coach_engine import detect_opening_name_he
        from opening_courses import get_curated_opening_courses

        courses = get_curated_opening_courses()
        by_id = {c["id"]: c for c in courses}
        self.assertIn("jobava_london", by_id)
        self.assertIn("black_lion", by_id)

        jobava = by_id["jobava_london"]
        self.assertEqual(jobava["side"], "w")
        self.assertGreaterEqual(jobava["total_nodes"], 50)
        self.assertGreaterEqual(len(jobava["blueprint"]["ideal_squares"]), 4)
        self.assertGreaterEqual(len(jobava["plans"]), 4)

        lion = by_id["black_lion"]
        self.assertEqual(lion["side"], "b")
        self.assertGreaterEqual(lion["total_nodes"], 45)
        self.assertGreaterEqual(len(lion["blueprint"]["ideal_squares"]), 4)
        self.assertGreaterEqual(len(lion["plans"]), 5)

        for cid, course in by_id.items():
            plans = course.get("plans") or []
            self.assertGreaterEqual(len(plans), 4, f"Expected >= 4 variant plans for {cid}")
            for p in plans:
                self.assertTrue(p.get("demo_fen"), f"Missing demo_fen in {cid}.{p.get('id')}")
                b = chess.Board(p["demo_fen"])
                self.assertTrue(b.is_valid())
                self.assertGreaterEqual(len(p.get("arrows") or []), 3)

        b_jobava = chess.Board()
        for san in ("d4", "d5", "Nc3", "Nf6", "Bf4"):
            b_jobava.push_san(san)
        self.assertIn("Jobava London", detect_opening_name_he("1. d4 d5 2. Nc3 Nf6 3. Bf4", b_jobava.fen()))

        b_lion = chess.Board()
        for san in ("e4", "d6", "d4", "Nf6", "Nc3", "Nbd7"):
            b_lion.push_san(san)
        self.assertIn("Black Lion", detect_opening_name_he("1. e4 d6 2. d4 Nf6 3. Nc3 Nbd7", b_lion.fen()))

    def test_opening_tactical_puzzles(self):
        from coach_engine import OPENING_TACTICAL_PUZZLES

        self.assertGreaterEqual(len(OPENING_TACTICAL_PUZZLES), 18)
        openings_seen = set()
        for pz in OPENING_TACTICAL_PUZZLES:
            self.assertTrue(pz.get("opening"))
            openings_seen.add(pz["opening"])
            b = chess.Board(pz["fen_before"])
            self.assertTrue(b.is_valid())
            ok, _ = check_puzzle_move(
                pz["fen_before"],
                pz["best_uci"],
                best_uci=pz["best_uci"],
                mistake_uci=pz.get("mistake_uci", ""),
            )
            self.assertTrue(ok, f"Puzzle failed check: {pz['id']}")
        self.assertIn("ג׳ובאבה לונדון", openings_seen)
        self.assertIn("האריה השחור", openings_seen)


class TestStreamlitAppEndToEnd(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmp_dir.name, "apptest.db")
        self.prev_db = os.environ.get("RUBINSTEIN_DB_PATH")
        self.prev_pro = os.environ.get("PRO_UNLOCK_CODES")
        os.environ["RUBINSTEIN_DB_PATH"] = self.db_path
        os.environ["PRO_UNLOCK_CODES"] = "PROTEST99"

        import streamlit as st
        st.cache_resource.clear()

    def tearDown(self):
        import streamlit as st
        st.cache_resource.clear()
        if self.prev_db is None:
            os.environ.pop("RUBINSTEIN_DB_PATH", None)
        else:
            os.environ["RUBINSTEIN_DB_PATH"] = self.prev_db
        if self.prev_pro is None:
            os.environ.pop("PRO_UNLOCK_CODES", None)
        else:
            os.environ["PRO_UNLOCK_CODES"] = self.prev_pro
        self.tmp_dir.cleanup()

    def test_app_modes_auth_club_and_quota_gating(self):
        from streamlit.testing.v1 import AppTest

        with patch("requests.get", side_effect=OSError("no net")):
            at = AppTest.from_file("app.py", default_timeout=15)
            at.run()
            self.assertEqual(len(at.exception), 0)

            # 1. Free daily quota enforcement (simulate 3/3 used as guest)
            at.session_state.usage_count = 3
            at.button(key="op_vs_e4_btn").click().run()
            self.assertEqual(len(at.exception), 0)
            self.assertTrue(at.session_state.paywall_hit)
            last_msg = at.session_state.chat_messages[-1]["content"]
            self.assertIn("מכסה היומית", last_msg)

            # 2. Register a Coach user & create a Club
            at.text_input(key="reg_name_inp").set_value("מאמן רועי")
            at.text_input(key="reg_email_inp").set_value("coach@test.il")
            at.text_input(key="reg_pass_inp").set_value("secret123")
            at.button(key="reg_submit_btn").click().run()
            self.assertEqual(len(at.exception), 0)
            self.assertIsNotNone(at.session_state.auth_user)

            at.button(key="gm_club_btn").click().run()
            self.assertEqual(len(at.exception), 0)
            at.text_input(key="club_create_name_inp").set_value("מועדון רובינשטיין")
            at.button(key="club_create_submit_btn").click().run()
            self.assertEqual(len(at.exception), 0)
            self.assertEqual(at.session_state.auth_user["plan_tier"], PLAN_CLUB)
            club_id = at.session_state.auth_user["club_id"]
            self.assertTrue(bool(club_id))

            # 3. Switch to Puzzle mode & test Hint / Reveal / Next
            at.button(key="gm_puzzle_btn").click().run()
            self.assertEqual(len(at.exception), 0)
            self.assertTrue(len(at.session_state.mistakes_bank) >= 1)
            at.button(key="pz_hint_btn").click().run()
            self.assertTrue(at.session_state.puzzle_hint_shown)
            at.button(key="pz_reveal_btn").click().run()
            self.assertTrue(at.session_state.puzzle_solution_revealed)

            # 4. Logout -> Register Student -> Redeem Pro code -> Verify system Gemini unlocks
            at.button(key="logout_btn").click().run()
            self.assertIsNone(at.session_state.auth_user)
            at.text_input(key="reg_name_inp").set_value("תלמיד דני")
            at.text_input(key="reg_email_inp").set_value("dani@test.il")
            at.text_input(key="reg_pass_inp").set_value("secret123")
            at.button(key="reg_submit_btn").click().run()
            at.text_input(key="redeem_code_inp").set_value("PROTEST99")
            at.button(key="redeem_code_btn").click().run()
            self.assertEqual(at.session_state.auth_user["plan_tier"], PLAN_PRO)


if __name__ == "__main__":
    unittest.main()
