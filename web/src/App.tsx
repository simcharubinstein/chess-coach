import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, SignalLow, SignalMedium, SignalHigh, User } from 'lucide-react';
import { api } from './api';
import { ChessBoardStage } from './components/ChessBoardStage';
import { CoachPanel } from './components/CoachPanel';
import { ClubPanel } from './components/ClubPanel';
import { OpeningTreeTrainer } from './components/OpeningTreeTrainer';
import { LiquidBottomDock, DockTabId } from './components/LiquidBottomDock';
import { AccountModal, SettingsModal } from './components/Modals';
import type { EvalPoint } from './components/EvalGraph';
import type {
  AiEngineMode,
  BoardTheme,
  ChatMessage,
  EvalResult,
  GameMode,
  HistoryPosition,
  OpeningCourse,
  OpeningNode,
  OpeningPlan,
  PlatformGame,
  PlayDifficulty,
  PuzzleItem,
  SavedGame,
  SkillLevel,
  UiTheme,
  UserProfile,
} from './types';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const SAMPLE_BLUNDER_PGN = '1. e4 e5 2. Nf3 f6';
const DEFAULT_SAMPLE_PUZZLE: PuzzleItem = {
  id: 'sample_f6',
  title: 'דוגמה: עונש על פתיחה חלשה (2...f6)',
  fen: 'rnbqkbnr/pppp2pp/5p2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3',
  fen_before: 'rnbqkbnr/pppp2pp/5p2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3',
  fen_after: 'rnbqkbnr/pppp2pp/5p2/4N3/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 0 3',
  pgn: SAMPLE_BLUNDER_PGN,
  mistake_uci: 'd2d4',
  best_uci: 'f3e5',
  best_san: 'Nxe5',
  drop_cp: 260,
  motif: 'טעות בפתיחה',
};
const FREE_DAILY_LIMIT = 3;

export function App() {
  const [uiTheme, setUiTheme] = useState<UiTheme>(() => (localStorage.getItem('rubinstein_ui_theme') === 'dark' ? 'dark' : 'light'));
  const [boardTheme, setBoardTheme] = useState<BoardTheme>(() => {
    const b = localStorage.getItem('rubinstein_board_theme');
    return b === 'walnut' || b === 'emerald' || b === 'obsidian' ? b : 'slate';
  });
  const [skillLevel, setSkillLevel] = useState<SkillLevel>(() =>
    localStorage.getItem('rubinstein_skill_level') === 'מתקדם' ? 'מתקדם' : 'מתחיל'
  );
  const [aiMode, setAiMode] = useState<AiEngineMode>(() =>
    localStorage.getItem('rubinstein_ai_mode') === 'gemini' ? 'gemini' : 'free'
  );
  const [geminiKey, setGeminiKey] = useState<string>(() => localStorage.getItem('rubinstein_gemini_key') || '');

  const [gameMode, setGameMode] = useState<GameMode>('analysis');
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [token, setToken] = useState<string>(() => localStorage.getItem('rubinstein_auth_token') || '');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [guestUsage, setGuestUsage] = useState<number>(() => Number(localStorage.getItem('rubinstein_guest_usage') || '0'));
  const [userUsage, setUserUsage] = useState<number>(0);

  const [history, setHistory] = useState<HistoryPosition[]>([{ fen: START_FEN, label: 'עמדת פתיחה' }]);
  const [ply, setPly] = useState<number>(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [fullPgn, setFullPgn] = useState<string>('');
  const [evalData, setEvalData] = useState<EvalResult | null>(null);
  const [evalSeries, setEvalSeries] = useState<EvalPoint[]>([]);
  const [mistakeMoveUci, setMistakeMoveUci] = useState<string>('');

  const [playColor, setPlayColor] = useState<'w' | 'b'>('w');
  const [playDifficulty, setPlayDifficulty] = useState<PlayDifficulty>('בינוני');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [savedGames, setSavedGames] = useState<SavedGame[]>([]);
  const [mistakes, setMistakes] = useState<PuzzleItem[]>([DEFAULT_SAMPLE_PUZZLE]);
  const [openingPuzzles, setOpeningPuzzles] = useState<PuzzleItem[]>([DEFAULT_SAMPLE_PUZZLE]);
  const [activePuzzleId, setActivePuzzleId] = useState<string>(DEFAULT_SAMPLE_PUZZLE.id);
  const [puzzleFeedback, setPuzzleFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [puzzleSolved, setPuzzleSolved] = useState<boolean>(false);

  const [openingCourses, setOpeningCourses] = useState<OpeningCourse[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('rubinstein_custom_openings') || '[]');
    } catch {
      return [];
    }
  });
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [selectedOpeningNodeId, setSelectedOpeningNodeId] = useState<string>('root');
  const [openingTrainerMode, setOpeningTrainerMode] = useState<'study' | 'drill'>('study');
  const [openingDrillFeedback, setOpeningDrillFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [openingHintUci, setOpeningHintUci] = useState<string>('');
  const [masteredOpeningNodes, setMasteredOpeningNodes] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('rubinstein_mastered_openings') || '[]');
    } catch {
      return [];
    }
  });
  const [isGeneratingCourse, setIsGeneratingCourse] = useState(false);
  const [openingGenErr, setOpeningGenErr] = useState('');
  const [activePlanOverlay, setActivePlanOverlay] = useState<OpeningPlan | null>(null);

  const isDark = uiTheme === 'dark';
  const currentFen = history[ply]?.fen || START_FEN;
  const activePuzzle = useMemo(() => {
    const all = [...mistakes, ...openingPuzzles];
    return all.find((m) => m.id === activePuzzleId) || openingPuzzles[0] || mistakes[0] || null;
  }, [mistakes, openingPuzzles, activePuzzleId]);
  const selectedCourse = useMemo(
    () => openingCourses.find((c) => c.id === selectedCourseId) || openingCourses[0] || null,
    [openingCourses, selectedCourseId]
  );

  const findOpeningPath = useCallback((root: OpeningNode, targetId: string, trail: OpeningNode[] = []): OpeningNode[] | null => {
    const next = [...trail, root];
    if (root.id === targetId) return next;
    for (const ch of root.children) {
      const res = findOpeningPath(ch, targetId, next);
      if (res) return res;
    }
    return null;
  }, []);

  const activeOpeningPath = useMemo(() => {
    if (!selectedCourse) return [];
    return findOpeningPath(selectedCourse.root, selectedOpeningNodeId) || [selectedCourse.root];
  }, [selectedCourse, selectedOpeningNodeId, findOpeningPath]);

  const activeOpeningNode = activeOpeningPath[activeOpeningPath.length - 1] || selectedCourse?.root || null;

  // Sync theme attributes & localStorage
  useEffect(() => {
    document.documentElement.setAttribute('data-ui-theme', uiTheme);
    document.documentElement.setAttribute('data-board-theme', boardTheme);
    localStorage.setItem('rubinstein_ui_theme', uiTheme);
    localStorage.setItem('rubinstein_board_theme', boardTheme);
    localStorage.setItem('rubinstein_skill_level', skillLevel);
    localStorage.setItem('rubinstein_ai_mode', aiMode);
    if (geminiKey) localStorage.setItem('rubinstein_gemini_key', geminiKey);
    else localStorage.removeItem('rubinstein_gemini_key');
  }, [uiTheme, boardTheme, skillLevel, aiMode, geminiKey]);

  // Initial auth sync
  useEffect(() => {
    if (!token) return;
    api
      .syncUser(token)
      .then((res) => {
        setUser(res.user);
        if (res.saved_games?.length) setSavedGames(res.saved_games);
        if (res.mistakes?.length) setMistakes(res.mistakes);
        setUserUsage(res.usage_count || 0);
      })
      .catch(() => {});
  }, [token]);

  // Load opening courses on mount (merging custom AI courses saved locally)
  useEffect(() => {
    api
      .getOpeningCourses()
      .then((res) => {
        if (res.courses?.length) {
          setOpeningCourses((prev) => {
            const curatedIds = new Set(res.courses.map((c) => c.id));
            const customOnly = prev.filter((c) => !curatedIds.has(c.id));
            return [...customOnly, ...res.courses];
          });
          setSelectedCourseId((prev) => prev || res.courses[0].id);
        }
      })
      .catch(() => {});

    api
      .getOpeningPuzzles()
      .then((res) => {
        if (res.puzzles?.length) {
          let solvedIds: string[] = [];
          try {
            solvedIds = JSON.parse(localStorage.getItem('rubinstein_solved_opening_puzzles') || '[]');
          } catch {}
          const solvedSet = new Set(solvedIds);
          setOpeningPuzzles(
            res.puzzles.map((p) =>
              solvedSet.has(p.id)
                ? { ...p, solved_count: Math.max(1, p.solved_count || 0), attempts: Math.max(1, p.attempts || 0), mastered: true }
                : p
            )
          );
        }
      })
      .catch(() => {});
  }, []);

  // Evaluate position whenever FEN changes
  useEffect(() => {
    if (gameMode === 'puzzle' || gameMode === 'club' || gameMode === 'openings') return;
    let cancelled = false;
    api
      .evalPosition(currentFen, fullPgn, playColor)
      .then((res) => {
        if (!cancelled) setEvalData(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentFen, fullPgn, gameMode, playColor]);

  // Compute advantage sparkline whenever game history updates
  useEffect(() => {
    if (gameMode !== 'analysis' || history.length < 2) {
      setEvalSeries([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .evalSeries(history.map((h) => h.fen))
        .then((res) => {
          if (!cancelled) setEvalSeries(res.series || []);
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [history, gameMode]);

  // Play mode: trigger computer move if it's AI turn
  useEffect(() => {
    if (gameMode !== 'play') return;
    if (ply !== history.length - 1) return;
    const fenTurn = currentFen.split(' ')[1] || 'w';
    const aiTurn = playColor === 'w' ? 'b' : 'w';
    if (fenTurn !== aiTurn) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .playMove(currentFen, playDifficulty)
        .then((res) => {
          if (cancelled || !res.move_uci) return;
          setHistory((prev) => {
            const nextList = [...prev.slice(0, ply + 1), { fen: res.fen, label: res.label || res.san || '', from: res.from, to: res.to }];
            setPly(nextList.length - 1);
            setFullPgn(nextList.slice(1).map((x) => x.label).join(' '));
            return nextList;
          });
        })
        .catch(() => {});
    }, 240);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [gameMode, currentFen, ply, history.length, playColor, playDifficulty]);

  // Openings Drill Mode: automatically play opponent move when it's opponent's turn
  useEffect(() => {
    if (gameMode !== 'openings' || openingTrainerMode !== 'drill' || !selectedCourse || !activeOpeningNode) return;
    if (!activeOpeningNode.children.length) return;
    const fenTurn = activeOpeningNode.fen.split(' ')[1] || 'w';
    if (fenTurn === selectedCourse.side) return;

    const oppMove = activeOpeningNode.children[Math.floor(Math.random() * activeOpeningNode.children.length)];
    const timer = setTimeout(() => {
      const nextPath = [...activeOpeningPath, oppMove];
      setSelectedOpeningNodeId(oppMove.id);
      setHistory(
        nextPath.map((n) => ({
          fen: n.fen,
          label: n.move_label,
          from: n.from || undefined,
          to: n.to || undefined,
        }))
      );
      setPly(nextPath.length - 1);
      setOpeningHintUci('');
    }, 320);
    return () => clearTimeout(timer);
  }, [gameMode, openingTrainerMode, selectedCourse, activeOpeningNode, activeOpeningPath]);

  const applyOpeningCourseSelection = useCallback((course: OpeningCourse, drillMode: 'study' | 'drill' = openingTrainerMode) => {
    setSelectedCourseId(course.id);
    setOrientation(course.side === 'b' ? 'black' : 'white');
    setOpeningDrillFeedback(null);
    setOpeningHintUci('');
    setActivePlanOverlay(null);
    if (drillMode === 'study' && course.root.children.length > 0) {
      const first = course.root.children[0];
      setSelectedOpeningNodeId(first.id);
      setHistory([
        { fen: course.root.fen, label: 'עמדת פתיחה' },
        { fen: first.fen, label: first.move_label, from: first.from, to: first.to },
      ]);
      setPly(1);
    } else {
      setSelectedOpeningNodeId(course.root.id);
      setHistory([{ fen: course.root.fen, label: 'עמדת פתיחה' }]);
      setPly(0);
    }
  }, [openingTrainerMode]);

  const loadPuzzleIntoBoard = useCallback((p: PuzzleItem) => {
    const f = p.fen_before || p.fen || START_FEN;
    const turn = f.split(' ')[1] === 'b' ? 'black' : 'white';
    setActivePuzzleId(p.id);
    setHistory([{ fen: f, label: 'עמדת תרגול' }]);
    setPly(0);
    setOrientation(turn);
    setMistakeMoveUci('');
    setPuzzleFeedback(null);
    setPuzzleSolved(false);
  }, []);

  const handleDockSelect = (tab: DockTabId) => {
    if (tab === 'settings') {
      setSettingsOpen(true);
      return;
    }
    setAccountOpen(false);
    setSettingsOpen(false);
    setGameMode(tab);
    if (tab === 'play') {
      setOrientation(playColor === 'b' ? 'black' : 'white');
    } else if (tab === 'puzzle' && activePuzzle) {
      loadPuzzleIntoBoard(activePuzzle);
    } else if (tab === 'openings' && selectedCourse) {
      applyOpeningCourseSelection(selectedCourse, openingTrainerMode);
    }
  };

  const handleBoardMove = async (newFen: string, pgn: string, label: string, from: string, to: string, moveUci: string) => {
    if (gameMode === 'openings' && selectedCourse && activeOpeningNode) {
      if (openingTrainerMode === 'drill') {
        const matched = activeOpeningNode.children.find((ch) => ch.uci === moveUci);
        if (matched) {
          const nextPath = [...activeOpeningPath, matched];
          setSelectedOpeningNodeId(matched.id);
          setHistory(
            nextPath.map((n) => ({
              fen: n.fen,
              label: n.move_label,
              from: n.from || undefined,
              to: n.to || undefined,
            }))
          );
          setPly(nextPath.length - 1);
          setOpeningHintUci('');
          if (matched.children.length === 0) {
            setOpeningDrillFeedback({ ok: true, text: `כל הכבוד! השלמת את הוריאנט: ${matched.title}` });
            if (!masteredOpeningNodes.includes(matched.id)) {
              const updated = [...masteredOpeningNodes, matched.id];
              setMasteredOpeningNodes(updated);
              localStorage.setItem('rubinstein_mastered_openings', JSON.stringify(updated));
            }
          } else {
            setOpeningDrillFeedback({ ok: true, text: `מדויק! ${matched.move_label} — ${matched.title}` });
          }
        } else if (activeOpeningNode.children.length > 0) {
          const expected = activeOpeningNode.children[0];
          setOpeningHintUci(expected.uci);
          setOpeningDrillFeedback({ ok: false, text: `כמעט! בעץ הפתיחה משחקים כאן ${expected.move_label}` });
          setHistory(
            activeOpeningPath.map((n) => ({
              fen: n.fen,
              label: n.move_label,
              from: n.from || undefined,
              to: n.to || undefined,
            }))
          );
          setPly(activeOpeningPath.length - 1);
        }
      } else {
        const matched = activeOpeningNode.children.find((ch) => ch.uci === moveUci);
        if (matched) {
          const nextPath = [...activeOpeningPath, matched];
          setSelectedOpeningNodeId(matched.id);
          setHistory(
            nextPath.map((n) => ({
              fen: n.fen,
              label: n.move_label,
              from: n.from || undefined,
              to: n.to || undefined,
            }))
          );
          setPly(nextPath.length - 1);
        }
      }
      return;
    }

    if (gameMode === 'puzzle' && activePuzzle && !puzzleSolved) {
      const fenBefore = activePuzzle.fen_before || activePuzzle.fen || currentFen;
      try {
        const res = await api.checkPuzzle(
          {
            fen_before: fenBefore,
            move_uci: moveUci,
            best_uci: activePuzzle.best_uci,
            mistake_uci: activePuzzle.mistake_uci,
            puzzle_id: activePuzzle.id,
          },
          token
        );
        setPuzzleFeedback({ ok: res.ok, text: res.feedback });
        if (res.ok) {
          setPuzzleSolved(true);
          setHistory((prev) => [...prev.slice(0, ply + 1), { fen: newFen, label, from, to }]);
          setPly((p) => p + 1);
          setMistakes((prev) =>
            prev.map((m) =>
              m.id === activePuzzle.id
                ? { ...m, attempts: (m.attempts || 0) + 1, solved_count: (m.solved_count || 0) + 1, mastered: (m.solved_count || 0) + 1 >= 2 }
                : m
            )
          );
          setOpeningPuzzles((prev) =>
            prev.map((m) =>
              m.id === activePuzzle.id
                ? { ...m, attempts: (m.attempts || 0) + 1, solved_count: (m.solved_count || 0) + 1, mastered: true }
                : m
            )
          );
          if (activePuzzle.id.startsWith('op_') || activePuzzle.id === 'sample_f6') {
            try {
              const prevIds: string[] = JSON.parse(localStorage.getItem('rubinstein_solved_opening_puzzles') || '[]');
              if (!prevIds.includes(activePuzzle.id)) {
                localStorage.setItem('rubinstein_solved_opening_puzzles', JSON.stringify([...prevIds, activePuzzle.id]));
              }
            } catch {}
          }
        } else {
          // Reset back to puzzle starting position
          setHistory([{ fen: fenBefore, label: 'עמדת תרגול' }]);
          setPly(0);
        }
      } catch {
        // ignore network check error
      }
      return;
    }

    const nextHistory = [...history.slice(0, ply + 1), { fen: newFen, label, from, to }];
    setHistory(nextHistory);
    setPly(nextHistory.length - 1);
    setFullPgn(pgn);
    setMistakeMoveUci('');
  };

  const handleAskCoach = async (
    rawQ: string,
    mode: 'analysis' | 'blunder' | 'opening' | 'puzzle_explain',
    extraContext?: string
  ) => {
    const cleanQ = rawQ.trim() || (mode === 'blunder' ? 'ניתוח טעויות גסות בעמדה' : 'ניתוח אסטרטגי וטקטי מקיף של העמדה הנוכחית');
    const userMsg: ChatMessage = { id: `${Date.now()}_u`, role: 'user', content: cleanQ, fen: currentFen };
    const assistantMsgId = `${Date.now()}_a`;
    setMessages((prev) => [...prev, userMsg]);
    setIsThinking(true);

    let streamedInserted = false;
    let accumulated = '';
    try {
      await api.streamCoach(
        {
          fen: currentFen,
          pgn: fullPgn,
          question: rawQ,
          mode,
          skill_level: skillLevel,
          ai_engine_mode: aiMode,
          user_gemini_api_key: geminiKey,
          history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
          extra_context: extraContext || '',
          guest_usage_count: guestUsage,
        },
        token,
        {
          onMeta: (meta) => {
            if (meta.mistake_move_uci) setMistakeMoveUci(meta.mistake_move_uci);
            if (meta.discovered_mistakes?.length) {
              setMistakes((prev) => [...meta.discovered_mistakes!, ...prev]);
            }
          },
          onDelta: (chunk) => {
            accumulated += chunk;
            if (!streamedInserted) {
              streamedInserted = true;
              setIsThinking(false);
              setMessages((prev) => [...prev, { id: assistantMsgId, role: 'assistant', content: accumulated }]);
            } else {
              setMessages((prev) => prev.map((m) => (m.id === assistantMsgId ? { ...m, content: accumulated } : m)));
            }
          },
          onDone: (res) => {
            if (typeof res.usage_count === 'number') {
              if (user) setUserUsage(res.usage_count);
              else {
                setGuestUsage(res.usage_count);
                localStorage.setItem('rubinstein_guest_usage', String(res.usage_count));
              }
            }
            if (!streamedInserted) {
              setMessages((prev) => [...prev, { id: assistantMsgId, role: 'assistant', content: res.reply }]);
            } else if (!res.ok && res.reply) {
              setMessages((prev) => prev.map((m) => (m.id === assistantMsgId ? { ...m, content: res.reply } : m)));
            }
          },
        }
      );
    } catch (e: any) {
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}_err`, role: 'assistant', content: e.message || 'שגיאה בקבלת תשובה מהמאמן.' },
      ]);
    } finally {
      setIsThinking(false);
    }
  };

  const handleLoadPositionText = async (text: string) => {
    try {
      const res = await api.parsePosition(text);
      setHistory(res.positions);
      setPly(res.positions.length - 1);
      setFullPgn(res.pgn);
      setMistakeMoveUci('');
      if (res.pgn) {
        const entry: SavedGame = { title: `משחק (${res.positions.length - 1} מסעים)`, pgn: res.pgn, fen: res.fen };
        setSavedGames((prev) => [entry, ...prev.filter((g) => g.pgn !== res.pgn)].slice(0, 40));
        if (token) {
          api.saveGame(entry, token).catch(() => {});
        }
      }
    } catch (e: any) {
      setMessages((prev) => [...prev, { id: `${Date.now()}_pe`, role: 'assistant', content: e.message }]);
    }
  };

  const startNewPlayGame = (color: 'w' | 'b') => {
    setPlayColor(color);
    setOrientation(color === 'b' ? 'black' : 'white');
    setHistory([{ fen: START_FEN, label: 'עמדת פתיחה' }]);
    setPly(0);
    setFullPgn('');
    setMistakeMoveUci('');
  };

  const modeTitleMap: Record<GameMode, string> = {
    analysis: 'ניתוח עמדה',
    openings: 'קורס פתיחות',
    play: 'משחק מול מחשב',
    puzzle: 'תרגול טעויות',
    club: 'מועדון ומאמן',
  };

  const effectiveUsage = user ? userUsage : guestUsage;
  const remFree = Math.max(0, FREE_DAILY_LIMIT - effectiveUsage);
  const tierLower = (user?.plan_tier || '').toLowerCase();
  const isPaidUser = tierLower === 'pro' || tierLower === 'club';
  const planLabel = tierLower === 'club' ? 'מועדון · Gemini כלול' : tierLower === 'pro' ? 'Pro · Gemini כלול' : geminiKey ? 'מפתח אישי' : `חינמי · ${remFree}/${FREE_DAILY_LIMIT}`;
  const evalBadgeText =
    gameMode === 'openings'
      ? `${selectedCourse?.name || 'פתיחה'} · ${activeOpeningNode?.move_label || 'עמדת פתיחה'}`
      : gameMode === 'puzzle'
      ? puzzleSolved
        ? 'חידה נפתרה!'
        : `חידה · תור ה${currentFen.split(' ')[1] === 'b' ? 'שחור' : 'לבן'} למצוא את המסע הטוב ביותר`
      : gameMode === 'play'
      ? evalData?.play_status || 'תורך לשחק'
      : skillLevel === 'מתחיל'
      ? evalData?.human_eval || 'עמדה מאוזנת'
      : `STOCKFISH EVAL: ${evalData?.eval_str || '0.0'} · ${evalData?.human_eval || 'עמדה מאוזנת'}`;

  return (
    <div className="min-h-screen pb-28 px-3 sm:px-6 pt-3 sm:pt-5 max-w-[1360px] mx-auto">
      {/* Architectural Atelier Header */}
      <header dir="rtl" className="atelier-glass rounded-[24px] px-4 py-3 sm:px-6 sm:py-3.5 mb-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 sm:w-12 sm:h-12 rounded-[14px] flex items-center justify-center font-editorial text-2xl font-black border shrink-0"
            style={{ background: 'var(--bg-subtle)', borderColor: 'var(--glass-border)', color: 'var(--accent-primary)' }}
          >
            ♔
          </div>
          <div>
            <h1 className="font-editorial text-2xl sm:text-[28px] font-bold leading-none tracking-tight">
              רובינשטיין<span style={{ color: 'var(--accent-gold)' }}>.</span>
            </h1>
            <p className="text-[11px] sm:text-xs font-semibold tracking-wide mt-1" style={{ color: 'var(--ink-secondary)' }}>
              ATELIER · מאמן שחמט אישי
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span
            className="px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap border"
            style={{ color: 'var(--accent-primary)', background: 'var(--accent-tint)', borderColor: 'var(--border-hairline)' }}
          >
            {modeTitleMap[gameMode]}
          </span>
          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            className="px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap border inline-flex items-center gap-1.5 cursor-pointer hover:opacity-85 transition"
            style={{ color: 'var(--accent-gold)', background: 'rgba(180,131,62,0.12)', borderColor: 'rgba(180,131,62,0.32)' }}
          >
            <User className="w-3 h-3" />
            <span>{user?.display_name || 'התחבר / חשבון'} · {planLabel}</span>
          </button>
          <span
            className="px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap border"
            style={{ color: 'var(--ink-secondary)', background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
          >
            רמה: {skillLevel} · {isPaidUser ? 'Gemini Pro' : aiMode === 'gemini' ? 'Gemini שלי' : 'AI חינמי'}
          </span>
        </div>
      </header>

      {/* Play Mode Secondary Controls */}
      {gameMode === 'play' && (
        <div dir="rtl" className="atelier-glass w-full sm:w-fit rounded-full p-1.5 mb-3 flex items-center gap-1.5">
          {(['w', 'b'] as const).map((col) => (
            <button
              key={col}
              type="button"
              onClick={() => startNewPlayGame(col)}
              className="h-9 px-4 rounded-full text-xs font-bold cursor-pointer border transition"
              style={
                playColor === col
                  ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', borderColor: 'transparent' }
                  : { background: 'transparent', borderColor: 'transparent', color: 'var(--ink-secondary)' }
              }
            >
              {col === 'w' ? '♔ לבן' : '♚ שחור'}
            </button>
          ))}
          <div className="w-px h-5 mx-0.5" style={{ background: 'var(--border-hairline)' }} />
          {[
            { id: 'קל' as PlayDifficulty, Icon: SignalLow },
            { id: 'בינוני' as PlayDifficulty, Icon: SignalMedium },
            { id: 'חזק' as PlayDifficulty, Icon: SignalHigh },
          ].map(({ id, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setPlayDifficulty(id)}
              title={`קושי: ${id}`}
              className="h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1 cursor-pointer border transition"
              style={
                playDifficulty === id
                  ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', borderColor: 'transparent' }
                  : { background: 'transparent', borderColor: 'transparent', color: 'var(--ink-secondary)' }
              }
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{id}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => startNewPlayGame(playColor)}
            title="משחק חדש"
            className="h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Area */}
      {gameMode === 'club' ? (
        <ClubPanel
          user={user}
          token={token}
          currentFen={currentFen}
          mistakes={mistakes}
          isDark={isDark}
          onUserUpdated={(u) => setUser(u)}
          onOpenAccount={() => setAccountOpen(true)}
          onGoPuzzles={() => handleDockSelect('puzzle')}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1.24fr)] gap-4 sm:gap-5 items-start">
          <div className="sticky top-2 lg:top-4 z-30 atelier-glass rounded-[22px] lg:rounded-[26px] p-2.5 sm:p-4 lg:p-5 min-w-0 lg:max-h-[calc(100dvh-28px)] lg:overflow-y-auto no-scrollbar">
            <ChessBoardStage
              fen={currentFen}
              history={history}
              ply={ply}
              orientation={orientation}
              onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
              onJumpPly={(idx) => setPly(Math.max(0, Math.min(history.length - 1, idx)))}
              onMove={handleBoardMove}
              whitePct={evalData?.white_pct ?? 50}
              evalLabel={evalBadgeText}
              bestMoveUci={
                gameMode === 'openings'
                  ? openingTrainerMode === 'drill'
                    ? openingHintUci
                    : activeOpeningNode?.uci || ''
                  : gameMode === 'puzzle'
                  ? puzzleSolved
                    ? activePuzzle?.best_uci || ''
                    : ''
                  : evalData?.best_uci || ''
              }
              mistakeMoveUci={
                gameMode === 'openings'
                  ? ''
                  : gameMode === 'puzzle'
                  ? puzzleSolved
                    ? activePuzzle?.mistake_uci || ''
                    : ''
                  : mistakeMoveUci
              }
              hideEval={gameMode === 'openings' || (gameMode === 'puzzle' && !puzzleSolved)}
              gameMode={gameMode}
              playerColor={gameMode === 'openings' ? (selectedCourse?.side || 'w') : playColor}
              puzzleLocked={gameMode === 'puzzle' && puzzleSolved}
              boardTheme={boardTheme}
              isDark={isDark}
              planArrows={gameMode === 'openings' ? activePlanOverlay?.arrows || [] : []}
              planHighlights={gameMode === 'openings' ? activePlanOverlay?.highlights || [] : []}
            />
          </div>

          <div className="atelier-glass rounded-[26px] p-4 sm:p-5 min-w-0 overflow-hidden">
            {gameMode === 'openings' ? (
              <OpeningTreeTrainer
                courses={openingCourses}
                selectedCourse={selectedCourse}
                selectedNodeId={selectedOpeningNodeId}
                mode={openingTrainerMode}
                drillFeedback={openingDrillFeedback}
                masteredLines={masteredOpeningNodes}
                activePlanOverlay={activePlanOverlay}
                isDark={isDark}
                isGenerating={isGeneratingCourse}
                genError={openingGenErr}
                onSelectCourse={(c) => applyOpeningCourseSelection(c, openingTrainerMode)}
                onSelectNode={(node, path) => {
                  setActivePlanOverlay(null);
                  setSelectedOpeningNodeId(node.id);
                  setOpeningDrillFeedback(null);
                  setOpeningHintUci('');
                  setHistory(
                    path.map((n) => ({
                      fen: n.fen,
                      label: n.move_label,
                      from: n.from || undefined,
                      to: n.to || undefined,
                    }))
                  );
                  setPly(path.length - 1);
                }}
                onChangeMode={(m) => {
                  setActivePlanOverlay(null);
                  setOpeningTrainerMode(m);
                  if (selectedCourse) applyOpeningCourseSelection(selectedCourse, m);
                }}
                onRestartDrill={() => {
                  setActivePlanOverlay(null);
                  if (selectedCourse) applyOpeningCourseSelection(selectedCourse, 'drill');
                }}
                onVisualizePlan={(plan) => {
                  setActivePlanOverlay(plan);
                  if (plan?.demo_fen) {
                    setHistory([{ fen: plan.demo_fen, label: plan.title }]);
                    setPly(0);
                  } else if (!plan && selectedCourse && activeOpeningPath.length > 0) {
                    setHistory(
                      activeOpeningPath.map((n) => ({
                        fen: n.fen,
                        label: n.move_label,
                        from: n.from || undefined,
                        to: n.to || undefined,
                      }))
                    );
                    setPly(activeOpeningPath.length - 1);
                  }
                }}
                onGenerateCourse={async (openingName, side) => {
                  setOpeningGenErr('');
                  setIsGeneratingCourse(true);
                  try {
                    const res = await api.generateOpeningCourse(
                      {
                        opening_name: openingName,
                        side,
                        skill_level: skillLevel,
                        ai_engine_mode: aiMode,
                        user_gemini_api_key: geminiKey,
                        guest_usage_count: guestUsage,
                      },
                      token
                    );
                    setOpeningCourses((prev) => {
                      const nextAll = [res.course, ...prev.filter((x) => x.id !== res.course.id)];
                      try {
                        const customs = nextAll.filter((x) => x.id.startsWith('ai_')).slice(0, 12);
                        localStorage.setItem('rubinstein_custom_openings', JSON.stringify(customs));
                      } catch {}
                      return nextAll;
                    });
                    applyOpeningCourseSelection(res.course, 'study');
                  } catch (e: any) {
                    setOpeningGenErr(e.message || 'שגיאה ביצירת הקורס');
                  } finally {
                    setIsGeneratingCourse(false);
                  }
                }}
              />
            ) : (
              <CoachPanel
                gameMode={gameMode}
                skillLevel={skillLevel}
                evalData={evalData}
                evalSeries={evalSeries}
                activePly={ply}
                onJumpPly={(idx) => setPly(Math.max(0, Math.min(history.length - 1, idx)))}
                currentFen={currentFen}
                fullPgn={fullPgn}
                messages={messages}
                isThinking={isThinking}
                isDark={isDark}
                onAskCoach={handleAskCoach}
                onClearChat={() => setMessages([])}
                onLoadPositionText={handleLoadPositionText}
                onLoadSampleBlunder={() => {
                  handleLoadPositionText(SAMPLE_BLUNDER_PGN).then(() => setMistakeMoveUci('f7f6'));
                }}
                savedGames={savedGames}
                onLoadSavedGame={(g) => handleLoadPositionText(g.pgn || g.fen)}
                mistakes={mistakes}
                openingPuzzles={openingPuzzles}
                activePuzzle={activePuzzle}
                puzzleFeedback={puzzleFeedback}
                puzzleSolved={puzzleSolved}
                onSelectPuzzle={loadPuzzleIntoBoard}
                onNextPuzzle={() => {
                  if (!mistakes.length) return;
                  const curIdx = mistakes.findIndex((m) => m.id === activePuzzle?.id);
                  loadPuzzleIntoBoard(mistakes[(curIdx + 1) % mistakes.length]);
                }}
                onSwitchToPuzzle={(p) => {
                  setMistakes((prev) => [p, ...prev.filter((x) => x.id !== p.id)]);
                  setGameMode('puzzle');
                  loadPuzzleIntoBoard(p);
                }}
                onLoadPlatformGame={(g) => {
                  setGameMode('analysis');
                  handleLoadPositionText(g.pgn || g.fen);
                }}
                token={token}
              />
            )}
          </div>
        </div>
      )}

      {/* True Native Touch-Draggable iOS Liquid Glass Bottom Dock */}
      <LiquidBottomDock
        activeTab={settingsOpen ? 'settings' : gameMode}
        onSelect={handleDockSelect}
        isDark={isDark}
      />

      {/* Glass Sheet Modals */}
      <AccountModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        user={user}
        token={token}
        usageCount={effectiveUsage}
        freeLimit={FREE_DAILY_LIMIT}
        isDark={isDark}
        onAuthSuccess={(data) => {
          setUser(data.user);
          setToken(data.token);
          localStorage.setItem('rubinstein_auth_token', data.token);
          if (data.saved_games?.length) setSavedGames(data.saved_games);
          if (data.mistakes?.length) setMistakes(data.mistakes);
          setUserUsage(data.usage_count || 0);
        }}
        onLogout={() => {
          setUser(null);
          setToken('');
          localStorage.removeItem('rubinstein_auth_token');
          setSavedGames([]);
          setMistakes([DEFAULT_SAMPLE_PUZZLE]);
          setUserUsage(0);
        }}
        onUserUpdated={(u) => setUser(u)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        uiTheme={uiTheme}
        setUiTheme={setUiTheme}
        boardTheme={boardTheme}
        setBoardTheme={setBoardTheme}
        skillLevel={skillLevel}
        setSkillLevel={setSkillLevel}
        aiMode={aiMode}
        setAiMode={setAiMode}
        geminiKey={geminiKey}
        setGeminiKey={setGeminiKey}
        onOpenAccount={() => setAccountOpen(true)}
        isPaidUser={isPaidUser}
      />
    </div>
  );
}

export default App;
