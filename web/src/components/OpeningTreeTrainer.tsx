import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Target, ChevronRight, ChevronLeft, Sparkles, CheckCircle2, AlertTriangle, GitBranch, RotateCcw } from 'lucide-react';
import type { OpeningCourse, OpeningNode } from '../types';

interface Props {
  courses: OpeningCourse[];
  selectedCourse: OpeningCourse | null;
  selectedNodeId: string;
  mode: 'study' | 'drill';
  drillFeedback: { ok: boolean; text: string } | null;
  masteredLines: string[];
  isDark: boolean;
  isGenerating: boolean;
  genError: string;
  onSelectCourse: (course: OpeningCourse) => void;
  onSelectNode: (node: OpeningNode, path: OpeningNode[]) => void;
  onChangeMode: (mode: 'study' | 'drill') => void;
  onRestartDrill: () => void;
  onGenerateCourse: (openingName: string, side: 'w' | 'b') => void;
}

function findNodePath(root: OpeningNode, targetId: string, trail: OpeningNode[] = []): OpeningNode[] | null {
  const nextTrail = [...trail, root];
  if (root.id === targetId) return nextTrail;
  for (const ch of root.children) {
    const found = findNodePath(ch, targetId, nextTrail);
    if (found) return found;
  }
  return null;
}

function collectLeafLinesCount(node: OpeningNode): number {
  if (!node.children || node.children.length === 0) return 1;
  return node.children.reduce((acc, ch) => acc + collectLeafLinesCount(ch), 0);
}

const TAG_COLORS: Record<string, { bg: string; fg: string }> = {
  עיקרי: { bg: 'var(--accent-tint)', fg: 'var(--accent-primary)' },
  וריאנט: { bg: 'rgba(180, 131, 62, 0.14)', fg: 'var(--accent-gold)' },
  מלכודת: { bg: 'rgba(239, 68, 68, 0.14)', fg: '#EF4444' },
  פתיחה: { bg: 'var(--bg-subtle)', fg: 'var(--ink-secondary)' },
};

export const OpeningTreeTrainer: React.FC<Props> = ({
  courses,
  selectedCourse,
  selectedNodeId,
  mode,
  drillFeedback,
  masteredLines,
  isDark,
  isGenerating,
  genError,
  onSelectCourse,
  onSelectNode,
  onChangeMode,
  onRestartDrill,
  onGenerateCourse,
}) => {
  const [showGenBox, setShowGenBox] = useState(false);
  const [customOpening, setCustomOpening] = useState('');
  const [customSide, setCustomSide] = useState<'w' | 'b'>('w');
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setCollapsedIds({});
  }, [selectedCourse?.id]);

  const activePath = useMemo(() => {
    if (!selectedCourse) return [];
    return findNodePath(selectedCourse.root, selectedNodeId) || [selectedCourse.root];
  }, [selectedCourse, selectedNodeId]);

  const activeNode = activePath[activePath.length - 1] || selectedCourse?.root || null;
  const totalLines = useMemo(() => (selectedCourse ? collectLeafLinesCount(selectedCourse.root) : 0), [selectedCourse]);

  const handleStepBack = () => {
    if (!selectedCourse || activePath.length <= 1) return;
    const parent = activePath[activePath.length - 2];
    onSelectNode(parent, activePath.slice(0, -1));
  };

  const handleStepForward = (childIdx = 0) => {
    if (!activeNode || !activeNode.children.length) return;
    const target = activeNode.children[childIdx] || activeNode.children[0];
    onSelectNode(target, [...activePath, target]);
  };

  const renderTreeNodes = (node: OpeningNode, trail: OpeningNode[], depth: number): React.ReactNode => {
    const isBranchSplit = node.children.length > 1;
    const isCollapsed = Boolean(collapsedIds[node.id]);

    return (
      <div key={node.id} className="space-y-1">
        {node.id !== 'root' && (
          <div className="flex items-start gap-1.5" style={{ paddingRight: `${Math.min(depth - 1, 6) * 14}px` }}>
            {depth > 1 && (
              <span className="mt-2.5 w-3 h-px shrink-0 opacity-35" style={{ background: 'var(--ink-secondary)' }} />
            )}
            <button
              type="button"
              onClick={() => onSelectNode(node, trail)}
              className="flex-1 text-right px-3 py-2 rounded-xl border transition cursor-pointer flex items-center justify-between gap-2"
              style={
                node.id === selectedNodeId
                  ? {
                      background: 'var(--accent-primary)',
                      color: isDark ? '#071310' : '#FFFFFF',
                      borderColor: 'transparent',
                      boxShadow: 'var(--shadow-sm)',
                    }
                  : {
                      background: 'var(--bg-subtle)',
                      color: 'var(--ink-primary)',
                      borderColor: 'var(--border-hairline)',
                    }
              }
            >
              <div className="flex items-center gap-2 min-w-0">
                <span dir="ltr" className="font-mono-num text-xs font-bold shrink-0">
                  {node.move_label}
                </span>
                <span className="text-xs font-semibold truncate">{node.title}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {node.id !== selectedNodeId && (
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                    style={{
                      background: (TAG_COLORS[node.tag] || TAG_COLORS.עיקרי).bg,
                      color: (TAG_COLORS[node.tag] || TAG_COLORS.עיקרי).fg,
                    }}
                  >
                    {node.tag}
                  </span>
                )}
                {masteredLines.includes(node.id) && (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                )}
                {isBranchSplit && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      setCollapsedIds((prev) => ({ ...prev, [node.id]: !prev[node.id] }));
                    }}
                    title="הרחב / כווץ הסתעפויות"
                    className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-black/10 dark:bg-white/15"
                  >
                    <GitBranch className="w-3 h-3" />
                    {node.children.length}
                  </span>
                )}
              </div>
            </button>
          </div>
        )}

        {!isCollapsed &&
          node.children.map((ch) => renderTreeNodes(ch, [...trail, ch], depth + 1))}
      </div>
    );
  };

  return (
    <div dir="rtl" className="space-y-3.5">
      {/* Header + AI Course Generator Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
        <div>
          <h3 className="font-bold text-[15px]">קורס פתיחות אינטראקטיבי · עץ וריאנטים</h3>
          <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
            למד כל פתיחה מהמסע הראשון עם עץ וריאנטים מלא ותרגול אקטיבי בסגנון Chessable
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowGenBox((s) => !s)}
          className="h-8 px-3 rounded-full text-xs font-bold flex items-center gap-1.5 border cursor-pointer"
          style={{ background: 'var(--accent-tint)', color: 'var(--accent-primary)', borderColor: 'var(--border-hairline)' }}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>צור פתיחה עם AI</span>
        </button>
      </div>

      {/* AI Custom Opening Generator */}
      {showGenBox && (
        <div className="p-3.5 rounded-2xl border space-y-2.5" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
          <div className="text-xs font-bold">צור עץ לימוד מלא לכל פתיחה שתרצה:</div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={customOpening}
              onChange={(e) => setCustomOpening(e.target.value)}
              placeholder="למשל: הגנה צרפתית, פתיחה סקוטית, הודית של המלך..."
              className="flex-1 h-9 px-3 rounded-xl border text-xs outline-none"
              style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
            />
            <div className="flex gap-1.5">
              {(['w', 'b'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setCustomSide(s)}
                  className="h-9 px-3 rounded-full text-xs font-bold border cursor-pointer"
                  style={
                    customSide === s
                      ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', borderColor: 'transparent' }
                      : { background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }
                  }
                >
                  {s === 'w' ? 'לבן' : 'שחור'}
                </button>
              ))}
              <button
                type="button"
                disabled={isGenerating || !customOpening.trim()}
                onClick={() => onGenerateCourse(customOpening.trim(), customSide)}
                className="h-9 px-4 rounded-full text-xs font-bold border-0 cursor-pointer disabled:opacity-45"
                style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
              >
                {isGenerating ? 'בונה עץ...' : 'בנה קורס'}
              </button>
            </div>
          </div>
          {genError && <p className="text-xs text-red-500 font-semibold">{genError}</p>}
        </div>
      )}

      {/* Courses Strip */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {courses.map((c) => {
          const active = c.id === selectedCourse?.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectCourse(c)}
              className="shrink-0 px-3.5 py-2 rounded-2xl border text-right transition cursor-pointer"
              style={
                active
                  ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#FFFFFF', borderColor: 'transparent' }
                  : { background: 'var(--bg-subtle)', color: 'var(--ink-primary)', borderColor: 'var(--border-hairline)' }
              }
            >
              <div className="text-xs font-bold whitespace-nowrap">{c.name}</div>
              <div className="text-[10px] opacity-80 whitespace-nowrap">
                {c.side === 'w' ? 'רפרטואר לבן' : 'רפרטואר שחור'} · {c.total_nodes} צמתים
              </div>
            </button>
          );
        })}
      </div>

      {selectedCourse && activeNode && (
        <>
          {/* Study / Drill Mode Segmented Switch */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex p-1 rounded-full border gap-1" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
              <button
                type="button"
                onClick={() => onChangeMode('study')}
                className="h-8 px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                style={
                  mode === 'study'
                    ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                    : { color: 'var(--ink-secondary)' }
                }
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>מצב לימוד (עץ)</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('drill')}
                className="h-8 px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                style={
                  mode === 'drill'
                    ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                    : { color: 'var(--ink-secondary)' }
                }
              >
                <Target className="w-3.5 h-3.5" />
                <span>תרגול זיכרון (Drill)</span>
              </button>
            </div>

            <div className="text-[11px] font-semibold" style={{ color: 'var(--ink-secondary)' }}>
              {totalLines} וריאנטים מלאים · {selectedCourse.level}
            </div>
          </div>

          {/* Drill Feedback Banner */}
          {mode === 'drill' && (
            <div
              className="p-3.5 rounded-2xl border flex items-center justify-between gap-3"
              style={{
                background: drillFeedback
                  ? drillFeedback.ok
                    ? 'rgba(16, 185, 129, 0.12)'
                    : 'rgba(239, 68, 68, 0.12)'
                  : 'var(--accent-tint)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                {drillFeedback ? (
                  drillFeedback.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                ) : (
                  <Target className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                )}
                <span>
                  {drillFeedback?.text ||
                    `מצב אימון פעיל: שחק על הלוח את המסע של ה${selectedCourse.side === 'w' ? 'לבן' : 'שחור'} לפי העץ!`}
                </span>
              </div>
              <button
                type="button"
                onClick={onRestartDrill}
                className="px-3 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 border cursor-pointer shrink-0"
                style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
              >
                <RotateCcw className="w-3 h-3" />
                <span>מההתחלה</span>
              </button>
            </div>
          )}

          {/* Active Move Coaching Explanation Card */}
          <div className="p-4 rounded-2xl border space-y-2" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {activeNode.move_label !== 'עמדת פתיחה' && (
                  <span dir="ltr" className="font-mono-num text-xs font-extrabold px-2.5 py-0.5 rounded-full" style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}>
                    {activeNode.move_label}
                  </span>
                )}
                <h4 className="font-editorial text-lg font-bold">{activeNode.title}</h4>
              </div>
              <span
                className="text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0"
                style={{
                  background: (TAG_COLORS[activeNode.tag] || TAG_COLORS.עיקרי).bg,
                  color: (TAG_COLORS[activeNode.tag] || TAG_COLORS.עיקרי).fg,
                }}
              >
                {activeNode.tag}
              </span>
            </div>

            <p className="text-xs sm:text-[13px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              {activeNode.explanation}
            </p>

            {/* Breadcrumb & Quick Step Buttons in Study Mode */}
            {mode === 'study' && (
              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={activePath.length <= 1}
                    onClick={handleStepBack}
                    className="h-8 px-3 rounded-full text-xs font-semibold flex items-center gap-1 border disabled:opacity-35 cursor-pointer"
                    style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    <span>חזור</span>
                  </button>
                  {activeNode.children.map((ch, idx) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleStepForward(idx)}
                      className="h-8 px-3 rounded-full text-xs font-bold flex items-center gap-1 cursor-pointer border-0"
                      style={{
                        background: idx === 0 ? 'var(--accent-primary)' : 'var(--bg-surface-solid)',
                        color: idx === 0 ? (isDark ? '#071310' : '#fff') : 'var(--ink-primary)',
                      }}
                    >
                      <span dir="ltr" className="font-mono-num">{ch.move_label}</span>
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Interactive Hierarchical Variation Tree */}
          {mode === 'study' && (
            <div className="space-y-1.5">
              <div className="text-xs font-bold px-1" style={{ color: 'var(--ink-secondary)' }}>
                עץ הוריאנטים המלא (לחץ על כל מסע לקפיצה מיידית על הלוח):
              </div>
              <div className="max-h-[340px] overflow-y-auto pr-1 space-y-1">
                {renderTreeNodes(selectedCourse.root, [selectedCourse.root], 0)}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
