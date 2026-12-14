import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Target,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  GitBranch,
  RotateCcw,
  Search,
  Network,
  ListTree,
  X,
  Compass,
  Eye,
  Crosshair,
  MapPin,
} from 'lucide-react';
import type { OpeningCourse, OpeningNode, OpeningPlan } from '../types';

interface Props {
  courses: OpeningCourse[];
  selectedCourse: OpeningCourse | null;
  selectedNodeId: string;
  mode: 'study' | 'drill';
  drillFeedback: { ok: boolean; text: string } | null;
  masteredLines: string[];
  activePlanOverlay: OpeningPlan | null;
  isDark: boolean;
  isGenerating: boolean;
  genError: string;
  onSelectCourse: (course: OpeningCourse) => void;
  onSelectNode: (node: OpeningNode, path: OpeningNode[]) => void;
  onChangeMode: (mode: 'study' | 'drill') => void;
  onRestartDrill: () => void;
  onGenerateCourse: (openingName: string, side: 'w' | 'b') => void;
  onVisualizePlan: (plan: OpeningPlan | null) => void;
}

const POPULAR_SEARCH_IDEAS: Array<{ label: string; query: string; side: 'w' | 'b' }> = [
  { label: 'גמביט אבנס', query: 'Evans Gambit (גמביט אבנס)', side: 'w' },
  { label: 'סיציליאנית דרקון', query: 'Sicilian Dragon (סיציליאנית דרקון)', side: 'b' },
  { label: 'גמביט המלך', query: "King's Gambit (גמביט המלך)", side: 'w' },
  { label: 'נימצו-הודית', query: 'Nimzo-Indian Defense (נימצו-הודית)', side: 'b' },
  { label: 'קטלאנית', query: 'Catalan Opening (פתיחה קטלאנית)', side: 'w' },
  { label: 'הגנה סלאבית', query: 'Slav Defense (הגנה סלאבית)', side: 'b' },
  { label: 'אלחין', query: "Alekhine's Defense (הגנת אלחין)", side: 'b' },
  { label: 'פטרוב', query: 'Petrov Defense (הגנת פטרוב)', side: 'b' },
];

const TAG_META: Record<string, { bg: string; fg: string; bar: string }> = {
  עיקרי: { bg: 'var(--accent-tint)', fg: 'var(--accent-primary)', bar: 'var(--accent-primary)' },
  וריאנט: { bg: 'rgba(180, 131, 62, 0.14)', fg: 'var(--accent-gold)', bar: 'var(--accent-gold)' },
  מלכודת: { bg: 'rgba(239, 68, 68, 0.14)', fg: '#EF4444', bar: '#EF4444' },
  פתיחה: { bg: 'var(--bg-subtle)', fg: 'var(--ink-secondary)', bar: 'var(--ink-secondary)' },
};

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

interface ChapterBranch {
  id: string;
  startNode: OpeningNode;
  startTrail: OpeningNode[];
  steps: Array<{ node: OpeningNode; trail: OpeningNode[] }>;
  subFork: OpeningNode | null;
  subForkTrail: OpeningNode[];
  depth: number;
}

/** Collect a linear run of single-child moves stopping before a fork or leaf. */
function extractLinearRun(firstChild: OpeningNode, parentTrail: OpeningNode[]) {
  const steps: Array<{ node: OpeningNode; trail: OpeningNode[] }> = [];
  let curr: OpeningNode | null = firstChild;
  let trail = parentTrail;
  while (curr) {
    const nextTrail = [...trail, curr];
    steps.push({ node: curr, trail: nextTrail });
    if (curr.children.length === 1) {
      curr = curr.children[0];
      trail = nextTrail;
    } else if (curr.children.length > 1) {
      return { steps, forkNode: curr, forkTrail: nextTrail };
    } else {
      return { steps, forkNode: null, forkTrail: nextTrail };
    }
  }
  return { steps, forkNode: null, forkTrail: parentTrail };
}

/** Flatten branch choices cleanly into calm, readable chapters without deep UI border nesting. */
function buildCalmStructure(root: OpeningNode): {
  trunk: Array<{ node: OpeningNode; trail: OpeningNode[] }>;
  chapters: ChapterBranch[];
} {
  if (!root.children.length) return { trunk: [], chapters: [] };

  let trunk: Array<{ node: OpeningNode; trail: OpeningNode[] }> = [];
  let firstFork: OpeningNode = root;
  let firstForkTrail: OpeningNode[] = [root];

  if (root.children.length === 1) {
    const run = extractLinearRun(root.children[0], [root]);
    trunk = run.steps;
    if (!run.forkNode) return { trunk, chapters: [] };
    firstFork = run.forkNode;
    firstForkTrail = run.forkTrail;
  }

  const chapters: ChapterBranch[] = [];
  const walkFork = (forkNode: OpeningNode, forkTrail: OpeningNode[], depth: number) => {
    for (const ch of forkNode.children) {
      const sub = extractLinearRun(ch, forkTrail);
      chapters.push({
        id: ch.id,
        startNode: ch,
        startTrail: [...forkTrail, ch],
        steps: sub.steps,
        subFork: sub.forkNode,
        subForkTrail: sub.forkTrail,
        depth,
      });
      if (sub.forkNode) {
        walkFork(sub.forkNode, sub.forkTrail, depth + 1);
      }
    }
  };

  walkFork(firstFork, firstForkTrail, 0);
  return { trunk, chapters };
}

interface GraphNode {
  node: OpeningNode;
  trail: OpeningNode[];
  col: number;
  row: number;
  parentId: string | null;
}

function buildGraphLayout(root: OpeningNode): {
  nodes: GraphNode[];
  edges: Array<{ from: GraphNode; to: GraphNode }>;
  maxCol: number;
  maxRow: number;
} {
  const nodes: GraphNode[] = [];
  const byId = new Map<string, GraphNode>();
  let nextRow = 0;

  const visit = (n: OpeningNode, trail: OpeningNode[], col: number, parentId: string | null): number => {
    const nextTrail = [...trail, n];
    if (!n.children || n.children.length === 0) {
      const r = nextRow++;
      const g: GraphNode = { node: n, trail: nextTrail, col, row: r, parentId };
      nodes.push(g);
      byId.set(n.id, g);
      return r;
    }
    const childRows = n.children.map((ch) => visit(ch, nextTrail, col + 1, n.id));
    const midRow = (childRows[0] + childRows[childRows.length - 1]) / 2;
    const g: GraphNode = { node: n, trail: nextTrail, col, row: midRow, parentId };
    nodes.push(g);
    byId.set(n.id, g);
    return midRow;
  };

  visit(root, [], 0, null);
  const edges: Array<{ from: GraphNode; to: GraphNode }> = [];
  for (const g of nodes) {
    if (g.parentId && byId.has(g.parentId)) {
      edges.push({ from: byId.get(g.parentId)!, to: g });
    }
  }
  const maxCol = nodes.reduce((m, g) => Math.max(m, g.col), 0);
  const maxRow = Math.max(0, nextRow - 1);
  return { nodes, edges, maxCol, maxRow };
}

export const OpeningTreeTrainer: React.FC<Props> = ({
  courses,
  selectedCourse,
  selectedNodeId,
  mode,
  drillFeedback,
  masteredLines,
  activePlanOverlay,
  isDark,
  isGenerating,
  genError,
  onSelectCourse,
  onSelectNode,
  onChangeMode,
  onRestartDrill,
  onGenerateCourse,
  onVisualizePlan,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [customSide, setCustomSide] = useState<'w' | 'b'>('w');
  const [treeView, setTreeView] = useState<'compact' | 'visual' | 'plans'>('compact');
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setExpandedChapters({});
    setTreeView('compact');
  }, [selectedCourse?.id]);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q)
    );
  }, [courses, searchQuery]);

  const activePath = useMemo(() => {
    if (!selectedCourse) return [];
    return findNodePath(selectedCourse.root, selectedNodeId) || [selectedCourse.root];
  }, [selectedCourse, selectedNodeId]);

  const activePathIds = useMemo(() => new Set(activePath.map((n) => n.id)), [activePath]);
  const activeNode = activePath[activePath.length - 1] || selectedCourse?.root || null;
  const totalLines = useMemo(() => (selectedCourse ? collectLeafLinesCount(selectedCourse.root) : 0), [selectedCourse]);

  const calmStructure = useMemo(() => {
    if (!selectedCourse) return { trunk: [], chapters: [] };
    return buildCalmStructure(selectedCourse.root);
  }, [selectedCourse]);

  const graphLayout = useMemo(() => {
    if (!selectedCourse || treeView !== 'visual') return null;
    return buildGraphLayout(selectedCourse.root);
  }, [selectedCourse, treeView]);

  const handleStepBack = () => {
    if (!selectedCourse || activePath.length <= 1) return;
    onSelectNode(activePath[activePath.length - 2], activePath.slice(0, -1));
  };

  const handleStepForward = (childIdx = 0) => {
    if (!activeNode || !activeNode.children.length) return;
    const target = activeNode.children[childIdx] || activeNode.children[0];
    onSelectNode(target, [...activePath, target]);
  };

  const trimmedQuery = searchQuery.trim();
  const hasExactCourseMatch = courses.some((c) => c.name.toLowerCase() === trimmedQuery.toLowerCase());

  const hasBlueprint =
    (selectedCourse?.blueprint?.ideal_squares?.length || 0) > 0 ||
    (selectedCourse?.blueprint?.pressure_targets?.length || 0) > 0;

  return (
    <div dir="rtl" className="space-y-4 min-w-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="min-w-0">
          <h3 className="font-bold text-[15px]">מאמן הפתיחות · עץ וריאנטים ותוכניות משחק</h3>
          <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
            למד כל פתיחה לפי פרקים ברורים, מיקום כלים אידיאלי והמחשה בחיצים על הלוח
          </p>
        </div>
        <span
          className="text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0"
          style={{ background: 'var(--accent-tint)', color: 'var(--accent-primary)' }}
        >
          {courses.length} פתיחות · {totalLines} קווים
        </span>
      </div>

      {/* Unified Search & AI Generator */}
      <div className="p-3 rounded-2xl border space-y-2" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && trimmedQuery && filteredCourses.length === 0 && !isGenerating) {
                  onGenerateCourse(trimmedQuery, customSide);
                }
              }}
              placeholder="חפש פתיחה או וריאנט (למשל: הודית של המלך, גמביט אבנס, צרפתית)..."
              className="w-full h-9 pr-9 pl-8 rounded-xl border text-xs outline-none"
              style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {trimmedQuery && !hasExactCourseMatch && (
            <div className="flex items-center gap-1.5 shrink-0">
              {(['w', 'b'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setCustomSide(s)}
                  className="h-9 px-2.5 rounded-xl text-[11px] font-bold border cursor-pointer"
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
                disabled={isGenerating}
                onClick={() => onGenerateCourse(trimmedQuery, customSide)}
                className="h-9 px-3 rounded-xl text-xs font-bold border-0 cursor-pointer disabled:opacity-45 inline-flex items-center gap-1.5"
                style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isGenerating ? 'בונה עץ...' : 'למד עם AI'}</span>
              </button>
            </div>
          )}
        </div>

        {(!trimmedQuery || filteredCourses.length === 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold" style={{ color: 'var(--ink-secondary)' }}>
              {filteredCourses.length === 0 ? 'לא ברשימה המובנית — צור תוך שניות עם AI:' : 'הוסף עוד פתיחות עם AI:'}
            </span>
            {POPULAR_SEARCH_IDEAS.filter(
              (idea) => !trimmedQuery || idea.label.includes(trimmedQuery) || idea.query.toLowerCase().includes(trimmedQuery.toLowerCase())
            )
              .slice(0, 5)
              .map((idea) => (
                <button
                  key={idea.label}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => {
                    setSearchQuery(idea.label);
                    setCustomSide(idea.side);
                    onGenerateCourse(idea.query, idea.side);
                  }}
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer hover:opacity-85 disabled:opacity-40"
                  style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)', color: 'var(--accent-primary)' }}
                >
                  + {idea.label}
                </button>
              ))}
          </div>
        )}
        {genError && <p className="text-xs text-red-500 font-semibold">{genError}</p>}
      </div>

      {/* Courses Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {filteredCourses.map((c) => {
          const active = c.id === selectedCourse?.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectCourse(c)}
              className="px-3 py-2 rounded-2xl border text-right transition cursor-pointer min-w-0"
              style={
                active
                  ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#FFFFFF', borderColor: 'transparent', boxShadow: 'var(--shadow-sm)' }
                  : { background: 'var(--bg-subtle)', color: 'var(--ink-primary)', borderColor: 'var(--border-hairline)' }
              }
            >
              <div className="text-xs font-bold truncate">{c.name}</div>
              <div className="text-[10px] opacity-80 truncate">
                {c.side === 'w' ? 'רפרטואר לבן' : 'רפרטואר שחור'} · {c.total_nodes} צמתים
              </div>
            </button>
          );
        })}
      </div>

      {selectedCourse && activeNode && (
        <>
          {/* Mode Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex p-1 rounded-full border gap-1" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
              <button
                type="button"
                onClick={() => onChangeMode('study')}
                className="h-8 px-3 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                style={
                  mode === 'study'
                    ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                    : { color: 'var(--ink-secondary)' }
                }
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>לימוד העץ</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('drill')}
                className="h-8 px-3 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                style={
                  mode === 'drill'
                    ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                    : { color: 'var(--ink-secondary)' }
                }
              >
                <Target className="w-3.5 h-3.5" />
                <span>תרגול זיכרון</span>
              </button>
            </div>

            {mode === 'study' && (
              <div className="inline-flex flex-wrap p-1 rounded-full border gap-1" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
                <button
                  type="button"
                  onClick={() => {
                    setTreeView('compact');
                    onVisualizePlan(null);
                  }}
                  className="h-7 px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
                  style={
                    treeView === 'compact'
                      ? { background: 'var(--bg-surface-solid)', color: 'var(--accent-primary)', boxShadow: 'var(--shadow-sm)' }
                      : { color: 'var(--ink-secondary)' }
                  }
                >
                  <ListTree className="w-3 h-3" />
                  <span>רשימת וריאנטים</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTreeView('visual');
                    onVisualizePlan(null);
                  }}
                  className="h-7 px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
                  style={
                    treeView === 'visual'
                      ? { background: 'var(--bg-surface-solid)', color: 'var(--accent-primary)', boxShadow: 'var(--shadow-sm)' }
                      : { color: 'var(--ink-secondary)' }
                  }
                >
                  <Network className="w-3 h-3" />
                  <span>מפת עץ גרפית</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTreeView('plans');
                    const firstPlan = selectedCourse.plans?.[0] || null;
                    if (firstPlan && !activePlanOverlay) onVisualizePlan(firstPlan);
                  }}
                  className="h-7 px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
                  style={
                    treeView === 'plans'
                      ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', boxShadow: 'var(--shadow-sm)' }
                      : { color: 'var(--accent-gold)' }
                  }
                >
                  <Compass className="w-3 h-3" />
                  <span>מיקום כלים ותוכניות</span>
                </button>
              </div>
            )}
          </div>

          {/* Drill Feedback */}
          {mode === 'drill' && (
            <div
              className="p-3 rounded-2xl border flex items-center justify-between gap-3"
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

          {/* Active Move Editorial Card */}
          <div className="p-4 rounded-2xl border space-y-2" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {activeNode.move_label !== 'עמדת פתיחה' && (
                  <span dir="ltr" className="font-mono-num text-xs font-extrabold px-2.5 py-0.5 rounded-full shrink-0" style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}>
                    {activeNode.move_label}
                  </span>
                )}
                <h4 className="font-editorial text-base sm:text-lg font-bold truncate">{activeNode.title}</h4>
              </div>
              <span
                className="text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0"
                style={{
                  background: (TAG_META[activeNode.tag] || TAG_META.עיקרי).bg,
                  color: (TAG_META[activeNode.tag] || TAG_META.עיקרי).fg,
                }}
              >
                {activeNode.tag}
              </span>
            </div>

            <p className="text-xs sm:text-[13px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              {activeNode.explanation}
            </p>

            {mode === 'study' && (
              <div className="pt-2.5 space-y-2 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                {activePath.length > 1 && (
                  <div dir="ltr" className="flex flex-wrap items-center gap-1 text-[11px]">
                    {activePath.map((pNode, pIdx) => (
                      <React.Fragment key={pNode.id}>
                        {pIdx > 0 && <span className="opacity-30">›</span>}
                        <button
                          type="button"
                          onClick={() => onSelectNode(pNode, activePath.slice(0, pIdx + 1))}
                          className="px-1.5 py-0.5 rounded-md font-mono-num font-semibold cursor-pointer hover:underline"
                          style={
                            pNode.id === activeNode.id
                              ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                              : { color: 'var(--ink-secondary)' }
                          }
                        >
                          {pIdx === 0 ? 'Start' : pNode.move_label}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={activePath.length <= 1}
                    onClick={handleStepBack}
                    className="h-8 px-3 rounded-full text-xs font-bold border flex items-center gap-1 cursor-pointer disabled:opacity-35"
                    style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    <span>חזור</span>
                  </button>

                  {activeNode.children.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeNode.children.map((ch, idx) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => handleStepForward(idx)}
                          className="h-8 px-3 rounded-full text-xs font-bold flex items-center gap-1 cursor-pointer"
                          style={
                            idx === 0
                              ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                              : { background: 'var(--bg-surface-solid)', border: '1px solid var(--border-hairline)' }
                          }
                        >
                          {activeNode.children.length > 1 && <GitBranch className="w-3 h-3 opacity-80" />}
                          <span dir="ltr" className="font-mono-num">{ch.move_label}</span>
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[11px] font-bold" style={{ color: 'var(--accent-primary)' }}>
                      סוף הוריאנט ✓
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* VIEW 1: Calm Editorial Chapter & Notation Tree */}
          {mode === 'study' && treeView === 'compact' && (
            <div className="space-y-3 max-h-[430px] overflow-y-auto pl-1">
              {/* Opening Trunk (Main intro sequence cleanly flowed like a book) */}
              {calmStructure.trunk.length > 0 && (
                <div className="px-3.5 py-2.5 rounded-2xl" style={{ background: 'var(--bg-subtle)' }}>
                  <div className="text-[11px] font-bold mb-1.5" style={{ color: 'var(--ink-secondary)' }}>
                    מהלכי המוצא המשותפים:
                  </div>
                  <div dir="ltr" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 leading-relaxed">
                    {calmStructure.trunk.map(({ node, trail }) => {
                      const active = node.id === selectedNodeId;
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => onSelectNode(node, trail)}
                          title={node.title}
                          className="font-mono-num text-xs px-1.5 py-0.5 rounded-md transition cursor-pointer"
                          style={
                            active
                              ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', fontWeight: 800 }
                              : { color: 'var(--ink-primary)', fontWeight: 600 }
                          }
                        >
                          {node.move_label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Calm Named Chapters List (no nested box-inside-box borders) */}
              <div className="space-y-2">
                {calmStructure.chapters.map((ch) => {
                  const tagMeta = TAG_META[ch.startNode.tag] || TAG_META.עיקרי;
                  const containsActive = ch.steps.some((s) => s.node.id === selectedNodeId);
                  const isOpen = expandedChapters[ch.id] ?? (ch.depth === 0 || containsActive);

                  return (
                    <div
                      key={ch.id}
                      className="rounded-2xl px-3.5 py-2.5 transition"
                      style={{
                        marginRight: ch.depth > 0 ? `${Math.min(ch.depth, 3) * 14}px` : undefined,
                        background: containsActive ? 'var(--accent-tint)' : 'var(--bg-subtle)',
                        borderRight: `3px solid ${tagMeta.bar}`,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedChapters((prev) => ({ ...prev, [ch.id]: !isOpen }));
                            onSelectNode(ch.startNode, ch.startTrail);
                          }}
                          className="flex items-center gap-2 min-w-0 text-right cursor-pointer flex-1"
                        >
                          <span dir="ltr" className="font-mono-num text-xs font-extrabold shrink-0" style={{ color: tagMeta.fg }}>
                            {ch.startNode.move_label}
                          </span>
                          <span className="text-[13px] font-bold truncate">{ch.startNode.title}</span>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: tagMeta.bg, color: tagMeta.fg }}>
                            {ch.startNode.tag}
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpandedChapters((prev) => ({ ...prev, [ch.id]: !isOpen }))}
                            className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                            title={isOpen ? 'כווץ' : 'הרחב'}
                          >
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="mt-2 pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--border-hairline)' }}>
                          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                            {ch.startNode.explanation}
                          </p>
                          <div dir="ltr" className="flex flex-wrap items-center gap-x-1 gap-y-1">
                            {ch.steps.map(({ node, trail }) => {
                              const active = node.id === selectedNodeId;
                              const onPath = activePathIds.has(node.id);
                              const mastered = masteredLines.includes(node.id);
                              return (
                                <button
                                  key={node.id}
                                  type="button"
                                  onClick={() => onSelectNode(node, trail)}
                                  title={node.title}
                                  className="px-1.5 py-0.5 rounded-md font-mono-num text-xs transition cursor-pointer inline-flex items-center gap-1"
                                  style={
                                    active
                                      ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', fontWeight: 800 }
                                      : onPath
                                      ? { background: 'var(--bg-surface-solid)', color: 'var(--accent-primary)', fontWeight: 700 }
                                      : { color: 'var(--ink-primary)', fontWeight: 600 }
                                  }
                                >
                                  <span>{node.move_label}</span>
                                  {mastered && <CheckCircle2 className="w-3 h-3 text-emerald-500" />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* VIEW 2: Visual SVG Tree Diagram */}
          {mode === 'study' && treeView === 'visual' && graphLayout && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold px-1" style={{ color: 'var(--ink-secondary)' }}>
                <span>מפת עץ גרפית (גלול לצדדים ולמטה · לחץ על כל מסע):</span>
                <span>{selectedCourse.total_nodes} צמתים</span>
              </div>
              <div
                dir="ltr"
                className="relative rounded-2xl border overflow-auto max-h-[380px] p-4"
                style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              >
                {(() => {
                  const colW = 148;
                  const rowH = 60;
                  const nodeW = 122;
                  const nodeH = 44;
                  const padX = 16;
                  const padY = 16;
                  const canvasW = padX * 2 + (graphLayout.maxCol + 1) * colW;
                  const canvasH = padY * 2 + (graphLayout.maxRow + 1) * rowH;

                  const getX = (c: number) => padX + c * colW;
                  const getY = (r: number) => padY + r * rowH;

                  return (
                    <div className="relative" style={{ width: `${canvasW}px`, height: `${canvasH}px` }}>
                      <svg width={canvasW} height={canvasH} className="absolute inset-0 pointer-events-none">
                        {graphLayout.edges.map(({ from, to }) => {
                          const x1 = getX(from.col) + nodeW;
                          const y1 = getY(from.row) + nodeH / 2;
                          const x2 = getX(to.col);
                          const y2 = getY(to.row) + nodeH / 2;
                          const mx = (x1 + x2) / 2;
                          const highlighted = activePathIds.has(from.node.id) && activePathIds.has(to.node.id);
                          return (
                            <path
                              key={`${from.node.id}_${to.node.id}`}
                              d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                              fill="none"
                              stroke={highlighted ? 'var(--accent-primary)' : isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.18)'}
                              strokeWidth={highlighted ? 2.5 : 1.5}
                            />
                          );
                        })}
                      </svg>

                      {graphLayout.nodes.map((gn) => {
                        const active = gn.node.id === selectedNodeId;
                        const onPath = activePathIds.has(gn.node.id);
                        const isTrap = gn.node.tag === 'מלכודת';
                        return (
                          <button
                            key={gn.node.id}
                            type="button"
                            onClick={() => onSelectNode(gn.node, gn.trail)}
                            title={`${gn.node.move_label} — ${gn.node.title}`}
                            style={{
                              left: `${getX(gn.col)}px`,
                              top: `${getY(gn.row)}px`,
                              width: `${nodeW}px`,
                              height: `${nodeH}px`,
                              ...(active
                                ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', borderColor: 'transparent', boxShadow: 'var(--shadow-sm)' }
                                : onPath
                                ? { background: 'var(--accent-tint)', color: 'var(--accent-primary)', borderColor: 'var(--accent-primary)' }
                                : { background: 'var(--bg-surface-solid)', color: 'var(--ink-primary)', borderColor: isTrap ? '#EF4444' : 'var(--border-hairline)' }),
                            }}
                            className="absolute px-2.5 py-1 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-center"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono-num text-[11px] font-extrabold truncate">
                                {gn.node.id === 'root' ? 'Start' : gn.node.move_label}
                              </span>
                              {masteredLines.includes(gn.node.id) && (
                                <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                              )}
                            </div>
                            <div dir="rtl" className="text-[10px] opacity-80 truncate">
                              {gn.node.title}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* VIEW 3: Piece Placement Blueprint, Pressure Targets & Board Arrows */}
          {mode === 'study' && treeView === 'plans' && (
            <div className="space-y-3.5 max-h-[450px] overflow-y-auto pl-1">
              {/* Ideal Piece Placements & Pressure Targets Blueprint */}
              {hasBlueprint && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div className="p-3.5 rounded-2xl border space-y-2" style={{ background: 'rgba(14, 165, 233, 0.08)', borderColor: 'rgba(14, 165, 233, 0.25)' }}>
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-sky-600 dark:text-sky-400">
                      <MapPin className="w-4 h-4 shrink-0" />
                      <span>היכן מניחים את הכלים שלנו</span>
                    </div>
                    <div className="space-y-2">
                      {selectedCourse.blueprint?.ideal_squares.map((item, i) => (
                        <div key={i} className="text-[11px] leading-snug space-y-0.5">
                          <div className="flex items-center gap-1.5 font-bold">
                            <span>{item.piece}</span>
                            <span dir="ltr" className="px-1.5 py-0.5 rounded-md bg-sky-500/15 text-sky-700 dark:text-sky-300 font-mono-num text-[10px]">
                              {item.squares}
                            </span>
                          </div>
                          <p style={{ color: 'var(--ink-secondary)' }}>{item.why}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl border space-y-2" style={{ background: 'rgba(239, 68, 68, 0.08)', borderColor: 'rgba(239, 68, 68, 0.25)' }}>
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-red-600 dark:text-red-400">
                      <Crosshair className="w-4 h-4 shrink-0" />
                      <span>היכן לוחצים ותוקפים את היריב</span>
                    </div>
                    <div className="space-y-2">
                      {selectedCourse.blueprint?.pressure_targets.map((pt, i) => (
                        <div key={i} className="text-[11px] leading-snug space-y-0.5">
                          <div className="font-bold text-red-700 dark:text-red-300">{pt.target}</div>
                          <p style={{ color: 'var(--ink-secondary)' }}>{pt.how}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Visual Plan Controls & Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="text-[11px] font-bold" style={{ color: 'var(--ink-secondary)' }}>
                  תוכניות משחק לפי וריאנטים ({selectedCourse.plans?.length || 0}) — לחץ על תוכנית להמחשה על הלוח:
                </div>
                {activePlanOverlay && (
                  <button
                    type="button"
                    onClick={() => onVisualizePlan(null)}
                    className="px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer"
                    style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
                  >
                    נקה חיצים מהלוח
                  </button>
                )}
              </div>

              {selectedCourse.plans && selectedCourse.plans.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 px-1">
                  {selectedCourse.plans.map((pl) => {
                    const isActive = activePlanOverlay?.id === pl.id;
                    return (
                      <button
                        key={`pill_${pl.id}`}
                        type="button"
                        onClick={() => onVisualizePlan(isActive ? null : pl)}
                        className="px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer"
                        style={
                          isActive
                            ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff', borderColor: 'transparent' }
                            : { background: 'var(--bg-surface-solid)', color: 'var(--ink-primary)', borderColor: 'var(--border-hairline)' }
                        }
                      >
                        {pl.badge}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 px-2.5 py-2 rounded-xl border text-[10px] font-semibold" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-500" /> התקפה ולחץ</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-sky-500" /> מיקום ותמרון כלים</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> משבצת מפתח</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> איום היריב</span>
              </div>

              {selectedCourse.plans?.map((pl) => {
                const isActive = activePlanOverlay?.id === pl.id;
                return (
                  <div
                    key={pl.id}
                    onClick={() => onVisualizePlan(isActive ? null : pl)}
                    className="p-3.5 rounded-2xl border space-y-2 transition cursor-pointer"
                    style={{
                      background: isActive ? 'var(--accent-tint)' : 'var(--bg-subtle)',
                      borderColor: isActive ? 'var(--accent-primary)' : 'var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <span
                          className="inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full"
                          style={{
                            background: pl.badge === 'תוכנית היריב' ? 'rgba(245, 158, 11, 0.16)' : 'rgba(14, 107, 94, 0.14)',
                            color: pl.badge === 'תוכנית היריב' ? '#D97706' : 'var(--accent-primary)',
                          }}
                        >
                          {pl.badge}
                        </span>
                        <h5 className="text-sm font-bold">{pl.title}</h5>
                      </div>

                      <span
                        className="px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                        style={
                          isActive
                            ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                            : { background: 'var(--bg-surface-solid)', border: '1px solid var(--border-hairline)' }
                        }
                      >
                        <Eye className="w-3 h-3" />
                        <span>{isActive ? 'מוצג על הלוח' : 'הצג על הלוח'}</span>
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                      {pl.summary}
                    </p>

                    {pl.piece_roles && pl.piece_roles.length > 0 && (
                      <ul className="space-y-1 pt-1.5 border-t text-[11px]" style={{ borderColor: 'var(--border-hairline)' }}>
                        {pl.piece_roles.map((r, rIdx) => (
                          <li key={rIdx} className="flex items-start gap-1.5">
                            <span style={{ color: 'var(--accent-primary)' }}>•</span>
                            <span>{r}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
