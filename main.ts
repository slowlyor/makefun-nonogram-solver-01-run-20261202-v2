// Nonogram solver: DP line solving to a fixed point, probing (trial-and-error
// propagation over all unknown cells), and backtracking search that branches
// on whole line placements when one has few.
// Deterministic: search is bounded by fixed node/trial budgets, never by the
// clock. Stdlib only, no network. Reads /input/<id>/puzzle.txt, writes
// /output/<id>/solution.txt.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = -1;
const EMPTY = 0;
const FILLED = 1;

// Scratch buffers shared by all line solves (max line length 70, max blocks 70).
const MAXN = 72;
const fwdBuf = new Uint8Array((MAXN + 1) * (MAXN + 1));
const bwdBuf = new Uint8Array((MAXN + 2) * (MAXN + 1));
const cntBuf = new Float64Array((MAXN + 1) * (MAXN + 1));
const prefE = new Int32Array(MAXN + 1);
const prefF = new Int32Array(MAXN + 1);

// ---------------------------------------------------------------------------
// Line solver: given one line's known cells and its clue, deduce forced cells.
// Forward/backward DP over block placements. Fills `out` (UNKNOWN where not
// forced). Returns false on contradiction.
// ---------------------------------------------------------------------------
function solveLine(cells, clue, out) {
  const n = cells.length;
  const m = clue.length;
  const W = m + 1; // stride
  for (let i = 0; i < n; i++) {
    prefE[i + 1] = prefE[i] + (cells[i] === EMPTY ? 1 : 0);
    prefF[i + 1] = prefF[i] + (cells[i] === FILLED ? 1 : 0);
  }
  const blockFits = (s, L) => prefE[s + L] - prefE[s] === 0;
  fwdBuf.fill(0, 0, (n + 1) * W);
  fwdBuf[0] = 1;
  for (let i = 1; i <= n; i++) fwdBuf[i * W] = fwdBuf[(i - 1) * W] && cells[i - 1] !== FILLED ? 1 : 0;
  for (let j = 1; j <= m; j++) {
    const L = clue[j - 1];
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (cells[i - 1] !== FILLED && fwdBuf[(i - 1) * W + j]) v = 1;
      if (!v && i >= L && blockFits(i - L, L) && (i - L === 0 || cells[i - L - 1] !== FILLED) && fwdBuf[Math.max(0, i - L - 1) * W + j - 1]) v = 1;
      fwdBuf[i * W + j] = v;
    }
  }
  if (!fwdBuf[n * W + m]) return false;

  bwdBuf.fill(0, 0, (n + 2) * W);
  bwdBuf[n * W + m] = 1;
  bwdBuf[(n + 1) * W + m] = 1;
  for (let i = n - 1; i >= 0; i--) bwdBuf[i * W + m] = cells[i] !== FILLED && bwdBuf[(i + 1) * W + m] ? 1 : 0;
  for (let j = m - 1; j >= 0; j--) {
    const L = clue[j];
    for (let i = n - 1; i >= 0; i--) {
      let v = 0;
      if (cells[i] !== FILLED && bwdBuf[(i + 1) * W + j]) v = 1;
      if (!v && i + L <= n && blockFits(i, L) && (i + L === n || cells[i + L] !== FILLED) && bwdBuf[(i + L + 1) * W + j + 1]) v = 1;
      bwdBuf[i * W + j] = v;
    }
  }

  for (let p = 0; p < n; p++) {
    if (cells[p] !== UNKNOWN) { out[p] = cells[p]; continue; }
    let canEmpty = false;
    for (let j = 0; j <= m; j++) {
      if (fwdBuf[p * W + j] && bwdBuf[(p + 1) * W + j]) { canEmpty = true; break; }
    }
    let canFill = false;
    for (let j = 0; j < m && !canFill; j++) {
      const L = clue[j];
      const sMin = Math.max(0, p - L + 1);
      const sMax = Math.min(p, n - L);
      for (let s = sMin; s <= sMax; s++) {
        if (!blockFits(s, L)) continue;
        if (s > 0 && cells[s - 1] === FILLED) continue;
        if (s + L < n && cells[s + L] === FILLED) continue;
        if (!fwdBuf[(s === 0 ? 0 : s - 1) * W + j]) continue;
        if (!bwdBuf[(s + L + 1) * W + j + 1]) continue;
        canFill = true;
        break;
      }
    }
    if (!canFill && !canEmpty) return false;
    out[p] = canFill && !canEmpty ? FILLED : canEmpty && !canFill ? EMPTY : UNKNOWN;
  }
  return true;
}

// Count consistent placements of a line, capped at `cap`.
function countPlacements(cells, clue, cap) {
  const n = cells.length;
  const m = clue.length;
  const W = m + 1;
  for (let i = 0; i < n; i++) prefE[i + 1] = prefE[i] + (cells[i] === EMPTY ? 1 : 0);
  const blockFits = (s, L) => prefE[s + L] - prefE[s] === 0;
  cntBuf.fill(0, 0, (n + 1) * W);
  cntBuf[0] = 1;
  for (let i = 1; i <= n; i++) cntBuf[i * W] = cntBuf[(i - 1) * W] && cells[i - 1] !== FILLED ? 1 : 0;
  for (let j = 1; j <= m; j++) {
    const L = clue[j - 1];
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (cells[i - 1] !== FILLED) v += cntBuf[(i - 1) * W + j];
      if (i >= L && blockFits(i - L, L) && (i - L === 0 || cells[i - L - 1] !== FILLED)) v += cntBuf[Math.max(0, i - L - 1) * W + j - 1];
      cntBuf[i * W + j] = v > cap ? cap : v;
    }
  }
  return cntBuf[n * W + m];
}

// Enumerate every placement of a line consistent with its known cells,
// up to `cap` placements. Each placement is an Int8Array of EMPTY/FILLED.
function enumPlacements(cells, clue, cap) {
  const n = cells.length;
  const m = clue.length;
  const out = [];
  const cur = new Int8Array(n).fill(EMPTY);
  const restLen = new Int32Array(m + 1);
  for (let j = m - 1; j >= 0; j--) restLen[j] = restLen[j + 1] + clue[j] + (j + 1 < m ? 1 : 0);
  function rec(j, pos) {
    if (out.length >= cap) return;
    if (j === m) {
      for (let i = pos; i < n; i++) {
        if (cells[i] === FILLED) return;
        cur[i] = EMPTY;
      }
      out.push(cur.slice());
      return;
    }
    const L = clue[j];
    for (let s = pos; s + L + restLen[j + 1] <= n; s++) {
      let ok = true;
      for (let i = pos; i < s; i++) {
        if (cells[i] === FILLED) { ok = false; break; }
      }
      if (!ok) break; // a filled cell blocks every later start too
      for (let i = s; i < s + L; i++) {
        if (cells[i] === EMPTY) { ok = false; break; }
      }
      if (!ok) continue;
      if (j < m - 1 && s + L < n && cells[s + L] === FILLED) continue;
      for (let i = pos; i < s; i++) cur[i] = EMPTY;
      for (let i = s; i < s + L; i++) cur[i] = FILLED;
      rec(j + 1, s + L + 1);
      if (out.length >= cap) return;
    }
  }
  rec(0, 0);
  return out;
}

// ---------------------------------------------------------------------------
// Puzzle solver
// ---------------------------------------------------------------------------
class Puzzle {
  constructor(width, height, rowClues, colClues) {
    this.W = width;
    this.H = height;
    this.rowClues = rowClues;
    this.colClues = colClues;
    this.grid = new Int8Array(width * height).fill(UNKNOWN);
    this.rowBuf = new Int8Array(width);
    this.colBuf = new Int8Array(height);
    this.lineOut = new Int8Array(Math.max(width, height));
    // propagation queue: ids 0..H-1 rows, H..H+W-1 cols (plain array: a line
    // may be re-enqueued after being popped, so the queue can exceed W+H)
    this.q = [];
    this.inQ = new Uint8Array(width + height);
  }

  clone() {
    const p = new Puzzle(this.W, this.H, this.rowClues, this.colClues);
    p.grid.set(this.grid);
    return p;
  }

  // Propagate line deductions. `seeds` is an array of line ids to start from,
  // or null for all lines. Incremental calls are correct only when the grid
  // was already at a fixed point except for the seeded lines' cells.
  // Returns false on contradiction.
  propagate(seeds) {
    const W = this.W, H = this.H, g = this.grid;
    const q = this.q, inQ = this.inQ;
    let qh = 0;
    q.length = 0;
    inQ.fill(0);
    if (seeds) {
      for (const id of seeds) {
        if (!inQ[id]) { q.push(id); inQ[id] = 1; }
      }
    } else {
      for (let r = 0; r < H; r++) { q.push(r); inQ[r] = 1; }
      for (let c = 0; c < W; c++) { q.push(H + c); inQ[H + c] = 1; }
    }
    while (qh < q.length) {
      const id = q[qh++];
      inQ[id] = 0;
      if (id < H) {
        const r = id;
        for (let c = 0; c < W; c++) this.rowBuf[c] = g[r * W + c];
        if (!solveLine(this.rowBuf, this.rowClues[r], this.lineOut)) return false;
        for (let c = 0; c < W; c++) {
          if (this.lineOut[c] !== UNKNOWN && g[r * W + c] === UNKNOWN) {
            g[r * W + c] = this.lineOut[c];
            const cid = H + c;
            if (!inQ[cid]) { q.push(cid); inQ[cid] = 1; }
          }
        }
      } else {
        const c = id - H;
        for (let r = 0; r < H; r++) this.colBuf[r] = g[r * W + c];
        if (!solveLine(this.colBuf, this.colClues[c], this.lineOut)) return false;
        for (let r = 0; r < H; r++) {
          if (this.lineOut[r] !== UNKNOWN && g[r * W + c] === UNKNOWN) {
            g[r * W + c] = this.lineOut[r];
            if (!inQ[r]) { q.push(r); inQ[r] = 1; }
          }
        }
      }
    }
    return true;
  }

  isSolved() {
    for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === UNKNOWN) return false;
    return true;
  }
}

// Find the line with the fewest consistent placements in [2, maxCount].
// Only lines with at most 25 unknown cells are counted: a line with more
// unknowns cannot have few placements, and counting them all at every search
// node is the dominant cost. Returns {isRow, idx, count} or null.
function pickBranchLine(puz, maxCount) {
  const W = puz.W, H = puz.H, g = puz.grid;
  let best = null;
  for (let r = 0; r < H; r++) {
    let unk = 0;
    for (let c = 0; c < W; c++) { puz.rowBuf[c] = g[r * W + c]; if (g[r * W + c] === UNKNOWN) unk++; }
    if (unk === 0 || unk > 25) continue;
    const cnt = countPlacements(puz.rowBuf, puz.rowClues[r], maxCount + 1);
    if (cnt >= 2 && cnt <= maxCount && (!best || cnt < best.count)) best = { isRow: true, idx: r, count: cnt };
  }
  for (let c = 0; c < W; c++) {
    let unk = 0;
    for (let r = 0; r < H; r++) { puz.colBuf[r] = g[r * W + c]; if (g[r * W + c] === UNKNOWN) unk++; }
    if (unk === 0 || unk > 25) continue;
    const cnt = countPlacements(puz.colBuf, puz.colClues[c], maxCount + 1);
    if (cnt >= 2 && cnt <= maxCount && (!best || cnt < best.count)) best = { isRow: false, idx: c, count: cnt };
  }
  return best;
}

// Branching cell fallback: first unknown cell of the line with the fewest
// unknown cells. Returns a flat grid index, or -1.
function pickBranchCell(puz) {
  const W = puz.W, H = puz.H, g = puz.grid;
  let bestUnk = Infinity;
  let bestIndex = -1;
  for (let r = 0; r < H; r++) {
    let unk = 0, first = -1;
    for (let c = 0; c < W; c++) {
      if (g[r * W + c] === UNKNOWN) { unk++; if (first === -1) first = c; }
    }
    if (unk > 0 && unk < bestUnk) { bestUnk = unk; bestIndex = r * W + first; }
  }
  for (let c = 0; c < W; c++) {
    let unk = 0, first = -1;
    for (let r = 0; r < H; r++) {
      if (g[r * W + c] === UNKNOWN) { unk++; if (first === -1) first = r; }
    }
    if (unk > 0 && unk < bestUnk) { bestUnk = unk; bestIndex = first * W + c; }
  }
  return bestIndex;
}

// One probing round: try both values of unknown cells, most constrained
// first (fewest unknowns in their row+column); a value that contradicts
// fixes the cell to the other value. The grid must already be at a fixed
// point on entry, and is left at one (a fix is re-propagated incrementally).
// Returns -1 contradiction, 0 no progress / out of trials, 1 progress, 2 solved.
function probeRound(puz, state) {
  if (puz.isSolved()) return 2;
  const W = puz.W, H = puz.H, g = puz.grid;
  const rowUnk = new Int32Array(H);
  const colUnk = new Int32Array(W);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (g[r * W + c] === UNKNOWN) { rowUnk[r]++; colUnk[c]++; }
    }
  }
  const cands = [];
  for (let i = 0; i < W * H; i++) {
    if (g[i] !== UNKNOWN) continue;
    const r = Math.floor(i / W), c = i % W;
    cands.push([rowUnk[r] + colUnk[c], i]);
  }
  cands.sort((a, b) => a[0] - b[0]);
  const limit = Math.min(cands.length, 1200);
  for (let k = 0; k < limit; k++) {
    const cell = cands[k][1];
    if (g[cell] !== UNKNOWN) continue;
    if (state.trials <= 0) return 0;
    const r = Math.floor(cell / W);
    const c = cell % W;
    const seeds = [r, H + c];
    const rowDens = puz.rowClues[r].reduce((a, b) => a + b, 0) / W;
    const tryFirst = rowDens > 0.5 ? EMPTY : FILLED; // try the minority value first
    const t1 = puz.clone();
    t1.grid[cell] = tryFirst;
    state.trials--;
    if (!t1.propagate(seeds)) {
      g[cell] = tryFirst === FILLED ? EMPTY : FILLED;
      if (!puz.propagate(seeds)) return -1;
      return 1;
    }
    if (t1.isSolved()) { puz.grid.set(t1.grid); return 2; }
    if (state.trials <= 0) return 0;
    const t2 = puz.clone();
    t2.grid[cell] = tryFirst === FILLED ? EMPTY : FILLED;
    state.trials--;
    if (!t2.propagate(seeds)) {
      g[cell] = tryFirst;
      if (!puz.propagate(seeds)) return -1;
      return 1;
    }
    if (t2.isSolved()) { puz.grid.set(t2.grid); return 2; }
  }
  return 0;
}

// Depth-first search with deterministic node/trial budgets. Returns a solved
// grid, or null (state.aborted set when a budget ran out).
function search(puz, state, depth, seeds) {
  if (state.aborted) return null;
  if (!puz.propagate(seeds ?? null)) return null;
  if (puz.isSolved()) return puz.grid;
  // Probe at the root and one level down: trial-and-error propagation
  // usually collapses these puzzles before any real branching.
  if (depth <= 1 && state.trials > 0) {
    for (;;) {
      const r = probeRound(puz, state);
      if (r === -1) return null;
      if (r === 2) return puz.grid;
      if (r === 0) break;
    }
    if (puz.isSolved()) return puz.grid;
  }
  if (state.nodes <= 0) { state.aborted = true; return null; }
  state.nodes--;
  // Branch on a whole line when one has few placements: each branch fixes
  // many cells at once.
  const line = pickBranchLine(puz, 64);
  if (line) {
    const cells = line.isRow ? puz.rowBuf : puz.colBuf;
    const W = puz.W;
    if (line.isRow) {
      for (let c = 0; c < W; c++) cells[c] = puz.grid[line.idx * W + c];
    } else {
      for (let r = 0; r < puz.H; r++) cells[r] = puz.grid[r * W + line.idx];
    }
    const placements = enumPlacements(cells, line.isRow ? puz.rowClues[line.idx] : puz.colClues[line.idx], 64);
    for (const pl of placements) {
      const child = puz.clone();
      if (line.isRow) {
        for (let c = 0; c < W; c++) child.grid[line.idx * W + c] = pl[c];
      } else {
        for (let r = 0; r < puz.H; r++) child.grid[r * W + line.idx] = pl[r];
      }
      // A whole line changed, so every perpendicular line must be re-solved:
      // full propagation for this branch.
      const res = search(child, state, depth + 1, null);
      if (res) return res;
      if (state.aborted) return null;
    }
    return null;
  }
  const cell = pickBranchCell(puz);
  if (cell === -1) return puz.grid;
  const W = puz.W;
  const seeds2 = [Math.floor(cell / W), puz.H + (cell % W)];
  for (const val of [FILLED, EMPTY]) {
    const child = puz.clone();
    child.grid[cell] = val;
    const res = search(child, state, depth + 1, seeds2);
    if (res) return res;
    if (state.aborted) return null;
  }
  return null;
}

function parsePuzzle(text) {
  const lines = text.split('\n').filter((l) => l.length > 0);
  const [W, H] = lines[0].split(' ').map(Number);
  const clue = (s) => (s.trim() === '0' ? [] : s.trim().split(/\s+/).map(Number));
  const rowClues = lines.slice(1, 1 + H).map(clue);
  const colClues = lines.slice(1 + H, 1 + H + W).map(clue);
  return { W, H, rowClues, colClues };
}

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  // One work pool for the whole set, so the run fits the wall by work, not by
  // the clock. Small puzzles are served first (ids are already size-ordered);
  // the medium one gets a large share. The four big ones get only a token
  // effort each: on practice they do not solve even with far larger budgets,
  // and their search nodes are the run's time sink (~10 ms a node).
  const pool = { trials: 60000, nodes: 10000 };
  for (const id of ids) {
    const { W, H, rowClues, colClues } = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    const puz = new Puzzle(W, H, rowClues, colClues);
    const cells = W * H;
    const capTrials = cells <= 1200 ? 8000 : cells <= 2500 ? 30000 : 2000;
    const capNodes = cells <= 1200 ? 2000 : cells <= 2500 ? 5000 : 100;
    const state = {
      nodes: Math.min(capNodes, pool.nodes),
      trials: Math.min(capTrials, pool.trials),
      aborted: false,
    };
    const startNodes = state.nodes;
    const startTrials = state.trials;
    const solved = search(puz, state, 0, null);
    pool.nodes -= startNodes - state.nodes;
    pool.trials -= startTrials - state.trials;
    const grid = solved ?? puz.grid;
    const rows = [];
    for (let r = 0; r < H; r++) {
      let s = '';
      for (let c = 0; c < W; c++) s += grid[r * W + c] === FILLED ? '#' : '.';
      rows.push(s);
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), rows.join('\n') + '\n');
  }
}

main();
