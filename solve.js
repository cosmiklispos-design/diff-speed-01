// Fast exact line diff: returns, for { old, new }, the same patch string makefun-diff 1.0.0
// returns, byte for byte. Same rule: lines split after every "\n" (a "\r" stays part of its
// line, a last line without "\n" is a line), common prefix then common suffix trimmed, then
// Myers's greedy search where, of a deletion and an insertion reaching the same point, the
// deletion wins, no edge diagonal is pruned, and every run of equal lines is followed fully.
// Patches: a header line, then hunks of "@ os ol ns nl" with "=" / "-" / "+" lines, 3 kept
// lines of context, hunks merged when at most 6 kept lines apart, and a "%" line after a
// line that ends its text with no newline.
//
// Speed comes from interning every distinct line to a small integer id (one Map lookup per
// line, integer compares in the search), from running the search on Int32Array V-vectors
// with the full trace kept for one backtrack, and from never allocating per-step objects.
// Each V-vector carries two padding slots on each side, set to -1, so the search reads its
// neighbours without a bounds check on every diagonal.

/** The patch's first word, and the kept lines a hunk shows before and after each change run. */
const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

/**
 * A text's lines as integer ids, interned in one shared table. `strs` holds each distinct
 * line string once (by id), `hasNL` whether that line ends with "\n". Returns the ids in
 * order as an Int32Array. A line is cut after every "\n"; a last stretch with no "\n" is a
 * line too; the empty text has no lines.
 */
function lineIds(text, table, strs, hasNL) {
  const ids = [];
  let start = 0;
  const len = text.length;
  while (start < len) {
    const j = text.indexOf('\n', start);
    const line = j === -1 ? text.slice(start) : text.slice(start, j + 1);
    let id = table.get(line);
    if (id === undefined) {
      id = strs.length;
      table.set(line, id);
      strs.push(line);
      hasNL.push(line.charCodeAt(line.length - 1) === 10 ? 1 : 0);
    }
    ids.push(id);
    start = j === -1 ? len : j + 1;
  }
  return Int32Array.from(ids);
}

/**
 * The greedy search over the middle lines A (old) and B (new). Returns the per-d V-vectors,
 * the edit distance D and the final diagonal kEnd.
 *
 * trace[d] is an Int32Array of length 2d + 5; diagonal k sits at index k + d + 2, so the
 * two slots on each side are padding, always -1, and a neighbour that does not exist at
 * the previous distance reads as -1 with no bounds check. A stored value is the old lines
 * consumed on that diagonal after the search followed its equal lines, or -1 when the
 * diagonal holds no path.
 *
 * On diagonal k at distance d, the deletion candidate comes from diagonal k - 1 and the
 * insertion candidate from diagonal k + 1 of the previous distance. A deletion is taken
 * when it reaches at least as far into the old text as the insertion (the tie goes to the
 * deletion); a move past the end of either text is no candidate at all. After the move the
 * search follows every line equal in both texts as far as it goes.
 */
function search(A, B) {
  const N = A.length;
  const M = B.length;
  const trace = [];
  let x = 0;
  let y = 0;
  while (x < N && y < M && A[x] === B[y]) {
    x++;
    y++;
  }
  const v0 = new Int32Array(5);
  v0[0] = -1;
  v0[1] = -1;
  v0[2] = x;
  v0[3] = -1;
  v0[4] = -1;
  trace.push(v0);
  if (x >= N && y >= M) return { trace, D: 0, kEnd: 0 };
  for (let d = 1; d <= N + M; d++) {
    const v = new Int32Array(2 * d + 5);
    v[0] = -1;
    v[1] = -1;
    v[2 * d + 3] = -1;
    v[2 * d + 4] = -1;
    const prev = trace[d - 1];
    for (let k = -d; k <= d; k += 2) {
      const down = prev[k + d];
      const up = prev[k + d + 2];
      const canDel = down !== -1 && down < N;
      const canIns = up !== -1 && up - k - 1 < M;
      if (!canDel && !canIns) {
        v[k + d + 2] = -1;
        continue;
      }
      const byDel = canDel ? down : -2;
      const byIns = canIns ? up - 1 : -2;
      let xx = byDel >= byIns ? down + 1 : up;
      let yy = xx - k;
      while (xx < N && yy < M && A[xx] === B[yy]) {
        xx++;
        yy++;
      }
      v[k + d + 2] = xx;
      if (xx >= N && yy >= M) {
        trace.push(v);
        return { trace, D: d, kEnd: k };
      }
    }
    trace.push(v);
  }
  throw new Error('diff-speed: the search ended without reaching both ends');
}

/**
 * The edit script as runs of [kind, count] in order (0 kept, 1 deleted, 2 inserted),
 * walked back from the search's end through the stored V-vectors. Each step back takes
 * the same deletion-or-insertion decision the forward search took, then the kept run the
 * search followed after that move. Adjacent runs of one kind are joined.
 */
function backtrack(trace, D, kEnd, N, M) {
  const rev = [];
  let k = kEnd;
  let x = trace[D][kEnd + D + 2];
  for (let d = D; d >= 1; d--) {
    const prev = trace[d - 1];
    const down = prev[k + d];
    const up = prev[k + d + 2];
    const canDel = down !== -1 && down < N;
    const canIns = up !== -1 && up - k - 1 < M;
    const byDel = canDel ? down : -2;
    const byIns = canIns ? up - 1 : -2;
    let x0;
    let kind;
    if (byDel >= byIns) {
      x0 = down + 1;
      kind = 1;
      k = k - 1;
    } else {
      x0 = up;
      kind = 2;
      k = k + 1;
    }
    const keep = x - x0;
    if (keep > 0) rev.push([0, keep]);
    rev.push([kind, 1]);
    x = kind === 1 ? down : up;
  }
  const keep0 = trace[0][2];
  if (keep0 > 0) rev.push([0, keep0]);
  const ops = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const op = rev[i];
    const last = ops[ops.length - 1];
    if (last !== undefined && last[0] === op[0]) last[1] += op[1];
    else ops.push([op[0], op[1]]);
  }
  return ops;
}

/**
 * A line as the patch writes it: its op, the line, a newline, and "%" on a line of its
 * own when the line had none.
 */
function written(op, id, strs, hasNL) {
  return hasNL[id] === 1 ? op + strs[id] : op + strs[id] + '\n%\n';
}

/** makefun-diff 1.0.0's patch of oldText into newText, as one string. */
function patchOf(oldText, newText) {
  const table = new Map();
  const strs = [];
  const hasNL = [];
  const a = lineIds(oldText, table, strs, hasNL);
  const b = lineIds(newText, table, strs, hasNL);
  const n = a.length;
  const m = b.length;
  let pre = 0;
  const lim = n < m ? n : m;
  while (pre < lim && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < n - pre && suf < m - pre && a[n - 1 - suf] === b[m - 1 - suf]) suf++;
  const A = a.subarray(pre, n - suf);
  const B = b.subarray(pre, m - suf);
  const N = A.length;
  const M = B.length;
  const ops = [];
  if (pre > 0) ops.push([0, pre]);
  if (N > 0 || M > 0) {
    const found = search(A, B);
    const mid = backtrack(found.trace, found.D, found.kEnd, N, M);
    for (const op of mid) {
      const last = ops[ops.length - 1];
      if (last !== undefined && last[0] === op[0]) last[1] += op[1];
      else ops.push(op);
    }
  }
  if (suf > 0) {
    const last = ops[ops.length - 1];
    if (last !== undefined && last[0] === 0) last[1] += suf;
    else ops.push([0, suf]);
  }

  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const op of ops) {
    const kind = op[0];
    const count = op[1];
    if (kind === 0) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === 1) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at], strs, hasNL));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i], strs, hasNL));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i], strs, hasNL));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at], strs, hasNL));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed: the input is { old, new }, two strings');
  }
  return patchOf(input.old, input.new);
}
