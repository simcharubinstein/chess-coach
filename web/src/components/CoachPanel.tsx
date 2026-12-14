import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Send, SearchCode, Trash2, ChevronDown, Lightbulb, Eye, ArrowLeft, Sparkles, Globe, Upload } from 'lucide-react';
import type { ChatMessage, EvalResult, GameMode, PlatformGame, PuzzleItem, SavedGame, SkillLevel, WeeklyReport } from '../types';
import { api } from '../api';
import { EvalGraph, type EvalPoint } from './EvalGraph';

interface Props {
  gameMode: GameMode;
  skillLevel: SkillLevel;
  evalData: EvalResult | null;
  evalSeries: EvalPoint[];
  activePly: number;
  onJumpPly: (ply: number) => void;
  currentFen: string;
  fullPgn: string;
  messages: ChatMessage[];
  isThinking: boolean;
  isDark: boolean;
  onAskCoach: (question: string, mode: 'analysis' | 'blunder' | 'opening' | 'puzzle_explain', extraContext?: string) => void;
  onClearChat: () => void;
  onLoadPositionText: (text: string) => void;
  onLoadSampleBlunder: () => void;
  savedGames: SavedGame[];
  onLoadSavedGame: (g: SavedGame) => void;
  mistakes: PuzzleItem[];
  openingPuzzles: PuzzleItem[];
  activePuzzle: PuzzleItem | null;
  puzzleFeedback: { ok: boolean; text: string } | null;
  puzzleSolved: boolean;
  onSelectPuzzle: (p: PuzzleItem) => void;
  onNextPuzzle: () => void;
  onSwitchToPuzzle: (p: PuzzleItem) => void;
  onLoadPlatformGame: (g: PlatformGame) => void;
  token: string;
}

export const CoachPanel: React.FC<Props> = ({
  gameMode,
  skillLevel,
  evalData,
  evalSeries,
  activePly,
  onJumpPly,
  currentFen,
  fullPgn,
  messages,
  isThinking,
  isDark,
  onAskCoach,
  onClearChat,
  onLoadPositionText,
  onLoadSampleBlunder,
  savedGames,
  onLoadSavedGame,
  mistakes,
  openingPuzzles,
  activePuzzle,
  puzzleFeedback,
  puzzleSolved,
  onSelectPuzzle,
  onNextPuzzle,
  onSwitchToPuzzle,
  onLoadPlatformGame,
  token,
}) => {
  const [question, setQuestion] = useState('');
  const [pgnInput, setPgnInput] = useState('');
  const [openSection, setOpenSection] = useState<'none' | 'load' | 'import' | 'openings' | 'saved'>('none');
  const [platform, setPlatform] = useState<'chesscom' | 'lichess'>('chesscom');
  const [platUser, setPlatUser] = useState('');
  const [platGames, setPlatGames] = useState<PlatformGame[]>([]);
  const [selectedPlatId, setSelectedPlatId] = useState('');
  const [platReport, setPlatReport] = useState<WeeklyReport | null>(null);
  const [platBusy, setPlatBusy] = useState(false);
  const [platErr, setPlatErr] = useState('');
  const [openingStyle, setOpeningStyle] = useState('מאוזן וברור');
  const [hintShown, setHintShown] = useState(false);
  const [solutionShown, setSolutionShown] = useState(false);
  const [puzzleBankTab, setPuzzleBankTab] = useState<'openings' | 'personal'>(() =>
    mistakes.some((m) => m.id !== 'sample_f6') ? 'personal' : 'openings'
  );
  const [openingFilter, setOpeningFilter] = useState<string>('הכל');
  const thinkingAnchorRef = useRef<HTMLDivElement>(null);

  const isBeginner = skillLevel === 'מתחיל';

  useEffect(() => {
    setHintShown(false);
    setSolutionShown(false);
    if (activePuzzle) {
      const inPersonal = mistakes.some((m) => m.id === activePuzzle.id && m.id !== 'sample_f6');
      const inOpenings = openingPuzzles.some((m) => m.id === activePuzzle.id);
      if (inPersonal) setPuzzleBankTab('personal');
      else if (inOpenings) setPuzzleBankTab('openings');
    }
  }, [activePuzzle?.id, mistakes, openingPuzzles]);

  useEffect(() => {
    if (isThinking && thinkingAnchorRef.current) {
      thinkingAnchorRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isThinking, messages.length]);

  const handleSend = () => {
    if (isThinking) return;
    const q = question.trim();
    setQuestion('');
    onAskCoach(q, 'analysis');
  };

  const renderMarkdownText = (txt: string) => {
    // Clean lightweight inline renderer for bold, inline code, and headings
    const lines = txt.split('\n');
    return lines.map((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('### ')) {
        return (
          <h4 key={i} className="font-bold text-[15px] mt-3 mb-1 pb-1 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
            {trimmed.slice(4)}
          </h4>
        );
      }
      const parts = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
      return (
        <p key={i} className="text-[14.5px] leading-relaxed my-1">
          {parts.map((part, j) => {
            if (part.startsWith('`') && part.endsWith('`')) {
              return (
                <code
                  key={j}
                  dir="ltr"
                  className="inline-block font-mono-num text-xs font-bold px-1.5 py-0.5 mx-0.5 rounded-md border"
                  style={{ color: 'var(--accent-primary)', background: 'var(--accent-tint)', borderColor: 'var(--border-hairline)' }}
                >
                  {part.slice(1, -1)}
                </code>
              );
            }
            if (part.startsWith('**') && part.endsWith('**')) {
              return <strong key={j}>{part.slice(2, -2)}</strong>;
            }
            return <React.Fragment key={j}>{part}</React.Fragment>;
          })}
        </p>
      );
    });
  };

  const renderPlatformImporter = (defaultExpanded = false) => {
    const isOpen = openSection === 'import' || (defaultExpanded && openSection === 'none');
    return (
      <div className="rounded-2xl border overflow-hidden" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}>
        <button
          type="button"
          onClick={() => setOpenSection(openSection === 'import' ? 'none' : 'import')}
          className="w-full px-4 py-3 flex items-center justify-between text-sm font-semibold cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Globe className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
            <span>יבוא מ-Chess.com / Lichess ודו״ח שבועי</span>
          </span>
          <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>
        {isOpen && (
          <div className="px-4 pb-4 space-y-3 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="grid grid-cols-2 gap-2">
              {(['chesscom', 'lichess'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className="h-9 rounded-full text-xs font-bold cursor-pointer border"
                  style={
                    platform === p
                      ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', borderColor: 'transparent' }
                      : { background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }
                  }
                >
                  {p === 'chesscom' ? 'Chess.com' : 'Lichess'}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={platUser}
                onChange={(e) => setPlatUser(e.target.value)}
                placeholder="שם משתמש (לדוגמה MagnusCarlsen)"
                className="flex-1 h-10 px-3 rounded-xl border text-sm outline-none"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              />
              <button
                type="button"
                disabled={platBusy || !platUser.trim()}
                onClick={async () => {
                  setPlatErr('');
                  setPlatBusy(true);
                  try {
                    const res = await api.fetchPlatformGames(platform, platUser.trim(), 10);
                    setPlatGames(res.games);
                    if (res.games[0]) setSelectedPlatId(res.games[0].id);
                  } catch (e: any) {
                    setPlatErr(e.message);
                  } finally {
                    setPlatBusy(false);
                  }
                }}
                className="px-4 h-10 rounded-full text-xs font-bold cursor-pointer border-0 disabled:opacity-40"
                style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
              >
                {platBusy ? 'מושך...' : 'משוך משחקים'}
              </button>
            </div>
            {platErr && <p className="text-xs text-red-500 font-semibold">{platErr}</p>}
            {platGames.length > 0 && (
              <div className="space-y-2">
                <select
                  value={selectedPlatId}
                  onChange={(e) => setSelectedPlatId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border text-xs outline-none"
                  style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                >
                  {platGames.map((g) => (
                    <option key={g.id} value={g.id}>{g.title}</option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = platGames.find((g) => g.id === selectedPlatId) || platGames[0];
                      if (chosen) onLoadPlatformGame(chosen);
                    }}
                    className="h-9 rounded-full text-xs font-semibold border cursor-pointer"
                    style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                  >
                    טען ללוח לניתוח
                  </button>
                  <button
                    type="button"
                    disabled={platBusy}
                    onClick={async () => {
                      setPlatErr('');
                      setPlatBusy(true);
                      try {
                        const res = await api.buildWeeklyReport(platform, platUser, platGames, token);
                        setPlatReport(res.report);
                      } catch (e: any) {
                        setPlatErr(e.message);
                      } finally {
                        setPlatBusy(false);
                      }
                    }}
                    className="h-9 rounded-full text-xs font-bold cursor-pointer border-0"
                    style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
                  >
                    הפק דו״ח טעויות שבועי
                  </button>
                </div>
              </div>
            )}
            {platReport && (
              <div className="p-3 rounded-xl border space-y-2 text-xs" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
                <div className="font-bold">נסרקו {platReport.games_scanned} משחקים · {platReport.wins} ניצחונות / {platReport.losses} הפסדים / {platReport.draws} תיקו</div>
                {platReport.top_blunders.map((bl, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2 pt-1 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                    <span className="truncate">{bl.title}</span>
                    <button
                      type="button"
                      onClick={() => onSwitchToPuzzle(bl)}
                      className="px-3 py-1 rounded-full text-[11px] font-bold shrink-0 cursor-pointer border-0"
                      style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
                    >
                      תרגל עכשיו
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  if (gameMode === 'puzzle') {
    const openingNames = Array.from(new Set(openingPuzzles.map((p) => p.opening).filter(Boolean) as string[]));
    const filteredOpenings =
      openingFilter === 'הכל' ? openingPuzzles : openingPuzzles.filter((p) => p.opening === openingFilter);
    const currentList = puzzleBankTab === 'openings' ? filteredOpenings : mistakes;
    const masteredCnt = currentList.filter((m) => m.mastered).length;
    const displayPuzzle =
      (activePuzzle && currentList.some((p) => p.id === activePuzzle.id) ? activePuzzle : currentList[0]) || activePuzzle;

    return (
      <div dir="rtl" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
          <h3 className="font-bold text-[15px]">חידות טקטיות ובנק טעויות</h3>
          <span className="font-mono-num text-[11px] font-semibold px-3 py-1 rounded-full" style={{ background: 'var(--accent-tint)', color: 'var(--accent-primary)' }}>
            חידות: {currentList.length} · נפתרו: {masteredCnt}
          </span>
        </div>

        {/* Source Toggle: Curated Opening Blunder Traps vs Personal Mistakes */}
        <div className="inline-flex w-full p-1 rounded-full border gap-1" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
          <button
            type="button"
            onClick={() => {
              setPuzzleBankTab('openings');
              const first = filteredOpenings[0] || openingPuzzles[0];
              if (first) onSelectPuzzle(first);
            }}
            className="flex-1 h-8 px-2.5 rounded-full text-[11px] font-bold cursor-pointer transition truncate"
            style={
              puzzleBankTab === 'openings'
                ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                : { color: 'var(--ink-secondary)' }
            }
          >
            טעויות יריבים בפתיחות ({openingPuzzles.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setPuzzleBankTab('personal');
              if (mistakes[0]) onSelectPuzzle(mistakes[0]);
            }}
            className="flex-1 h-8 px-2.5 rounded-full text-[11px] font-bold cursor-pointer transition truncate"
            style={
              puzzleBankTab === 'personal'
                ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                : { color: 'var(--ink-secondary)' }
            }
          >
            הטעויות שלי ({mistakes.length})
          </button>
        </div>

        {/* Opening Filter Chips */}
        {puzzleBankTab === 'openings' && openingNames.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {['הכל', ...openingNames].map((opName) => {
              const active = openingFilter === opName;
              return (
                <button
                  key={opName}
                  type="button"
                  onClick={() => {
                    setOpeningFilter(opName);
                    const nextList = opName === 'הכל' ? openingPuzzles : openingPuzzles.filter((p) => p.opening === opName);
                    if (nextList.length && (!activePuzzle || !nextList.some((p) => p.id === activePuzzle.id))) {
                      onSelectPuzzle(nextList[0]);
                    }
                  }}
                  className="px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer"
                  style={
                    active
                      ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', borderColor: 'transparent' }
                      : { background: 'var(--bg-subtle)', color: 'var(--ink-secondary)', borderColor: 'var(--border-hairline)' }
                  }
                >
                  {opName}
                </button>
              );
            })}
          </div>
        )}

        {displayPuzzle ? (
          <div className="space-y-3">
            <div>
              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                {displayPuzzle.opening && (
                  <span
                    className="text-[10px] font-extrabold px-2 py-0.5 rounded-full"
                    style={{ background: 'var(--accent-tint)', color: 'var(--accent-primary)' }}
                  >
                    {displayPuzzle.opening}
                  </span>
                )}
                <div className="font-bold text-sm">{displayPuzzle.title}</div>
              </div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
                נושא: {displayPuzzle.motif || 'טקטיקה'} · נפתרה {displayPuzzle.solved_count || 0} מתוך {displayPuzzle.attempts || 0} ניסיונות
              </div>
            </div>

            {puzzleFeedback && (
              <div
                className={`p-3 rounded-2xl border text-xs font-semibold ${
                  puzzleFeedback.ok ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/12 border-red-500/35 text-red-700 dark:text-red-300'
                }`}
              >
                {puzzleFeedback.text}
                {puzzleFeedback.ok && displayPuzzle.best_san && (
                  <span className="mr-1 font-mono-num">({displayPuzzle.best_san})</span>
                )}
              </div>
            )}

            {hintShown && !puzzleSolved && (
              <div className="p-3 rounded-2xl border text-xs font-medium" style={{ background: 'var(--accent-tint)', borderColor: 'var(--border-hairline)' }}>
                רמז: כדאי לבדוק מסע עם הכלי במשבצת <code dir="ltr" className="font-mono-num font-bold">{displayPuzzle.best_uci?.slice(0, 2) || '?'}</code> ({displayPuzzle.motif || 'טקטיקה'}).
              </div>
            )}

            {solutionShown && !puzzleSolved && (
              <div className="p-3 rounded-2xl border text-xs font-semibold bg-amber-500/10 border-amber-500/30">
                פתרון המנוע: <code dir="ltr" className="font-mono-num font-bold">{displayPuzzle.best_san}</code>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setHintShown(true)}
                className="h-10 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span>רמז</span>
              </button>
              <button
                type="button"
                onClick={() => setSolutionShown(true)}
                className="h-10 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>פתרון</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (currentList.length > 0) {
                    const idx = currentList.findIndex((p) => p.id === displayPuzzle.id);
                    onSelectPuzzle(currentList[(idx + 1) % currentList.length]);
                  } else {
                    onNextPuzzle();
                  }
                }}
                className="h-10 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer border-0"
                style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
              >
                <span>הבאה</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              disabled={isThinking}
              onClick={() =>
                onAskCoach(
                  displayPuzzle.mistake_uci
                    ? `הסבר לי למה \`${displayPuzzle.best_san || ''}\` עדיף על הטעות מהמשחק בעמדה זו`
                    : `הסבר לי למה \`${displayPuzzle.best_san || ''}\` מעניש את טעות היריב בפתיחה בעמדה זו`,
                  'puzzle_explain',
                  `המסע המומלץ: ${displayPuzzle.best_san} (${displayPuzzle.best_uci}). ${
                    displayPuzzle.mistake_uci ? `הטעות: ${displayPuzzle.mistake_uci}. ` : ''
                  }פתיחה: ${displayPuzzle.opening || ''}. נושא: ${displayPuzzle.motif}.`
                )
              }
              className="w-full h-10 rounded-full text-xs font-semibold flex items-center justify-center gap-2 border cursor-pointer"
              style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
            >
              <Sparkles className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <span>הסבר AI למה זה המסע הנכון</span>
            </button>

            {isThinking && (
              <div
                ref={thinkingAnchorRef}
                className="flex items-center gap-3 p-3.5 rounded-2xl border"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--accent-primary)' }}
              >
                <div className="flex gap-1.5">
                  {[0, 1, 2].map((d) => (
                    <motion.span
                      key={d}
                      animate={{ scale: [0.75, 1.2, 0.75], opacity: [0.4, 1, 0.4] }}
                      transition={{ duration: 1.1, repeat: Infinity, delay: d * 0.16 }}
                      className="w-2 h-2 rounded-full"
                      style={{ background: 'var(--accent-primary)' }}
                    />
                  ))}
                </div>
                <span className="text-xs font-bold">המאמן מכין הסבר לחידה...</span>
              </div>
            )}

            {messages.length > 0 && !isThinking && (
              <div className="p-3.5 rounded-2xl border text-sm" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
                {renderMarkdownText(messages[messages.length - 1].content)}
              </div>
            )}

            {currentList.length > 1 && (
              <select
                value={displayPuzzle.id}
                onChange={(e) => {
                  const found = currentList.find((m) => m.id === e.target.value);
                  if (found) onSelectPuzzle(found);
                }}
                className="w-full h-10 px-3 rounded-xl border text-xs outline-none"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              >
                {currentList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.mastered ? '✓ ' : ''}
                    {m.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : (
          <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
            בנק הטעויות ריק עדיין. משוך משחק למטה כדי לייצר חידות אישיות!
          </p>
        )}

        {puzzleBankTab === 'personal' && renderPlatformImporter(mistakes.length <= 1)}
      </div>
    );
  }

  return (
    <div dir="rtl" className="space-y-3.5">
      {/* Top Engine Lines or Play Status */}
      {gameMode === 'play' ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
            <h3 className="font-bold text-[15px]">משחק מול התוכנה</h3>
            <span className="text-xs font-semibold px-3 py-1 rounded-full" style={{ background: 'var(--accent-tint)', color: 'var(--accent-primary)' }}>
              {evalData?.play_status || 'תורך לשחק'}
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
            <h3 className="font-bold text-[15px]">קווי מנוע מובילים</h3>
            <span className="font-mono-num text-[11px] font-semibold px-3 py-0.5 rounded-full" style={{ background: 'var(--accent-tint)', color: 'var(--accent-primary)' }}>
              Stockfish · Depth {evalData?.depth ?? 'LIVE'}
            </span>
          </div>
          {evalData?.opening && (
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border text-xs" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--accent-gold)' }} />
              <span style={{ color: 'var(--ink-secondary)' }}>פתיחה / שלב:</span>
              <strong className="font-bold">{evalData.opening}</strong>
            </div>
          )}
          {isBeginner ? (
            <div className="p-2.5 rounded-2xl border flex items-center justify-between" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
              <span className="text-xs font-bold px-3 py-1 rounded-full" style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}>
                {evalData?.human_eval || 'עמדה מאוזנת'}
              </span>
              <span className="text-xs" style={{ color: 'var(--ink-secondary)' }}>רמת מתחיל</span>
            </div>
          ) : (
            <div className="space-y-1.5">
              {(evalData?.pvs || []).map((pv, i) => (
                <div key={i} dir="ltr" className="px-3 py-2 rounded-2xl border flex items-center justify-between gap-3 text-xs font-mono-num" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
                  <span
                    className="px-2.5 py-0.5 rounded-full font-bold shrink-0"
                    style={
                      pv.is_top
                        ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                        : { background: 'var(--bg-surface-solid)', color: 'var(--ink-primary)' }
                    }
                  >
                    {pv.score}
                  </span>
                  <span className="truncate font-medium">{pv.line}</span>
                </div>
              ))}
            </div>
          )}
          <EvalGraph series={evalSeries} activePly={activePly} onSelectPly={onJumpPly} isDark={isDark} />
        </div>
      )}

      {/* Coach Conversation */}
      <div className="pt-1 space-y-2.5">
        <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
          <h3 className="font-bold text-[15px]">שיחה וניתוח עם המאמן</h3>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              className="text-xs flex items-center gap-1 px-2.5 py-1 rounded-full hover:bg-red-500/10 hover:text-red-500 transition cursor-pointer"
              style={{ color: 'var(--ink-secondary)' }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>נקה</span>
            </button>
          )}
        </div>

        {messages.length === 0 && !isThinking ? (
          <div className="p-4 rounded-2xl border" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
            <div className="font-editorial text-lg font-bold mb-1">אטלייה האימון מוכן</div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              בצע מסעים על הלוח, טען משחק מ-Chess.com או Lichess, או בחר שאלה מהירה למטה כדי לקבל ניתוח של רב-אמן.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-0.5">
            {messages.map((m) => (
              <motion.div
                key={m.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3.5 rounded-2xl border"
                style={
                  m.role === 'user'
                    ? { background: 'var(--accent-tint)', borderColor: 'var(--border-hairline)' }
                    : { background: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }
                }
              >
                <div className="text-[11px] font-bold mb-1 opacity-65">{m.role === 'user' ? 'אתה' : 'מאמן רובינשטיין'}</div>
                {renderMarkdownText(m.content)}
              </motion.div>
            ))}

            {/* LIVE THINKING INDICATOR DIRECTLY BELOW THE CHAT */}
            {isThinking && (
              <motion.div
                ref={thinkingAnchorRef}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3.5 rounded-2xl border flex items-center gap-3"
                style={{ background: 'var(--bg-surface)', borderColor: 'var(--accent-primary)' }}
              >
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full" style={{ background: 'var(--accent-tint)' }}>
                  {[0, 1, 2].map((d) => (
                    <motion.span
                      key={d}
                      animate={{ scale: [0.72, 1.2, 0.72], opacity: [0.38, 1, 0.38] }}
                      transition={{ duration: 1.15, repeat: Infinity, delay: d * 0.18 }}
                      className="w-2 h-2 rounded-full"
                      style={{ background: 'var(--accent-primary)' }}
                    />
                  ))}
                </div>
                <div>
                  <div className="text-xs font-bold">המאמן רובינשטיין חושב ומנתח את העמדה...</div>
                  <div className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>בודק איומים, מבנה רגלים ותוכנית משחק</div>
                </div>
              </motion.div>
            )}
          </div>
        )}

        {/* Quick-prompt Coaching Chips */}
        {gameMode !== 'play' && (
          <div className="grid grid-cols-3 gap-1.5 pt-1">
            {[
              { label: 'תוכנית משחק', q: 'מה התוכנית האסטרטגית המדויקת ביותר מכאן עבור הצד שבתורו?' },
              { label: 'איומים וטקטיקה', q: 'אילו איומים טקטיים, מלכודות או הקרבות קיימים בעמדה זו?' },
              { label: 'מבנה רגלים', q: 'נתח את מבנה הרגלים, המשבצות החלשות ואיך לנצל אותן.' },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={isThinking}
                onClick={() => onAskCoach(chip.q, 'analysis')}
                className="h-8 px-2 rounded-full text-[11.5px] font-semibold border truncate hover:opacity-85 transition cursor-pointer disabled:opacity-45"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {/* Input Box & Send */}
        <div className="space-y-2">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            rows={2}
            placeholder="שאל את המאמן על העמדה, מסע מומלץ או תוכנית..."
            className="w-full p-3 rounded-2xl border text-sm outline-none resize-none"
            style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isThinking}
              onClick={handleSend}
              className="h-10 rounded-full text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer border-0 disabled:opacity-50"
              style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
            >
              <Send className="w-4 h-4" />
              <span>שלח / נתח</span>
            </button>
            <button
              type="button"
              disabled={isThinking}
              onClick={() => onAskCoach(question.trim(), 'blunder')}
              className="h-10 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 border cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
            >
              <SearchCode className="w-4 h-4" />
              <span>נתח טעויות</span>
            </button>
          </div>
        </div>
      </div>

      {/* Expandable Tool Drawers */}
      <div className="space-y-2 pt-1">
        {/* Load FEN / PGN */}
        <div className="rounded-2xl border overflow-hidden" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}>
          <button
            type="button"
            onClick={() => setOpenSection(openSection === 'load' ? 'none' : 'load')}
            className="w-full px-4 py-3 flex items-center justify-between text-sm font-semibold cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Upload className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <span>טעינת משחק (FEN / PGN)</span>
            </span>
            <ChevronDown className={`w-4 h-4 transition-transform ${openSection === 'load' ? 'rotate-180' : ''}`} />
          </button>
          {openSection === 'load' && (
            <div className="px-4 pb-4 space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <button
                type="button"
                onClick={onLoadSampleBlunder}
                className="w-full h-9 rounded-full text-xs font-semibold border cursor-pointer"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              >
                טען משחק לדוגמה עם טעות גסה
              </button>
              <textarea
                rows={3}
                value={pgnInput}
                onChange={(e) => setPgnInput(e.target.value)}
                placeholder="הדבק כאן מחרוזת FEN או PGN מלא..."
                className="w-full p-2.5 rounded-xl border text-xs font-mono-num outline-none"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              />
              <button
                type="button"
                onClick={() => {
                  if (pgnInput.trim()) onLoadPositionText(pgnInput);
                }}
                className="w-full h-9 rounded-full text-xs font-bold cursor-pointer border-0"
                style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
              >
                טען FEN / PGN ללוח
              </button>
            </div>
          )}
        </div>

        {renderPlatformImporter(false)}

        {/* Opening Coach */}
        <div className="rounded-2xl border overflow-hidden" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}>
          <button
            type="button"
            onClick={() => setOpenSection(openSection === 'openings' ? 'none' : 'openings')}
            className="w-full px-4 py-3 flex items-center justify-between text-sm font-semibold cursor-pointer"
          >
            <span>מאמן פתיחות אישי</span>
            <ChevronDown className={`w-4 h-4 transition-transform ${openSection === 'openings' ? 'rotate-180' : ''}`} />
          </button>
          {openSection === 'openings' && (
            <div className="px-4 pb-4 space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <select
                value={openingStyle}
                onChange={(e) => setOpeningStyle(e.target.value)}
                className="w-full h-9 px-3 rounded-xl border text-xs outline-none"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              >
                <option value="מאוזן וברור">סגנון: מאוזן וברור</option>
                <option value="התקפי וטקטי">סגנון: התקפי וטקטי</option>
                <option value="סולידי ואסטרטגי">סגנון: סולידי ואסטרטגי</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: 'מה לשחק נגד 1.e4?', q: `מה ההגנה הכי מומלצת לי בשחור נגד 1.e4 בסגנון ${openingStyle}?` },
                  { label: 'מה לשחק נגד 1.d4?', q: `מה ההגנה הכי מומלצת לי בשחור נגד 1.d4 בסגנון ${openingStyle}?` },
                  { label: 'פתיחה מומלצת ללבן', q: `איזו פתיחה הכי מתאימה לי בלבן בסגנון ${openingStyle}?` },
                  { label: 'התאם לפי המשחקים שלי', q: `נתח את היסטוריית הפתיחות שלי ובנה לי רפרטואר בסגנון ${openingStyle}.` },
                ].map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    disabled={isThinking}
                    onClick={() => onAskCoach(b.q, 'opening', `סגנון מועדף: ${openingStyle}`)}
                    className="h-9 px-2 rounded-full text-xs font-semibold border cursor-pointer"
                    style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Saved Games & Mistakes */}
        <div className="rounded-2xl border overflow-hidden" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}>
          <button
            type="button"
            onClick={() => setOpenSection(openSection === 'saved' ? 'none' : 'saved')}
            className="w-full px-4 py-3 flex items-center justify-between text-sm font-semibold cursor-pointer"
          >
            <span>משחקים שמורים ובנק טעויות ({savedGames.length})</span>
            <ChevronDown className={`w-4 h-4 transition-transform ${openSection === 'saved' ? 'rotate-180' : ''}`} />
          </button>
          {openSection === 'saved' && (
            <div className="px-4 pb-4 space-y-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--border-hairline)' }}>
              {fullPgn && (
                <div dir="ltr" className="p-2.5 rounded-xl border font-mono-num text-[11px] break-words" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
                  {fullPgn}
                </div>
              )}
              {savedGames.length > 0 ? (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {savedGames.map((g, idx) => (
                    <button
                      key={g.id || idx}
                      type="button"
                      onClick={() => onLoadSavedGame(g)}
                      className="w-full text-right px-3 py-2 rounded-xl border hover:opacity-85 cursor-pointer"
                      style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                    >
                      {g.title}
                    </button>
                  ))}
                </div>
              ) : (
                <p style={{ color: 'var(--ink-secondary)' }}>בצע מסעים על הלוח או טען PGN כדי לשמור משחקים.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
