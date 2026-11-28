// Fast drop-in for makefun-diff 1.0.0.
//
// It returns the same answer as makefun-diff 1.0.0's diffPatch on every input,
// faster: the middle lines are interned to small integers once, then Myers's
// greedy search runs on flat Int32Arrays with a stored trace, and the edit
// script is rebuilt by walking that trace backwards. No object per search step,
// no linked list of path pieces.
//
// The rule it follows:
// - a text is cut after every "\n"; a last line with no "\n" is a line too, and
//   the empty text has no lines. Two lines are equal only as the same code units.
// - the common prefix of lines is kept, then the common suffix of what is left.
// - between them Myers's greedy search: for d edits, on each diagonal the path
//   reaching furthest into the old text, a deletion winning a tie with an
//   insertion, never past either text's end, every run of equal lines followed
//   as far as it goes; the first path to both ends is the script.
// - the patch header and hunks follow the same layout: 3 kept lines of context
//   around each change run, runs at most 6 kept lines apart sharing a hunk,
//   deletions before insertions inside a run.

/** The op of a kept, a deleted and an inserted line. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function splitLines(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const lines = new Array(parts.length);
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') {
    lines[last] = parts[last];
  } else {
    lines.length = last;
  }
  return lines;
}

/** The line ids of one slice of lines, sharing one table so equal lines share an id. */
function internLines(lines, from, count, table) {
  const ids = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const line = lines[from + i];
    let id = table.get(line);
    if (id === undefined) {
      id = table.size;
      table.set(line, id);
    }
    ids[i] = id;
  }
  return ids;
}

/**
 * Myers's greedy search over the middle lines, as [kind, count] runs in order.
 * oldIds and newIds hold the middle lines' ids; n and m are their counts.
 * Every d's furthest-x array is kept in a trace, then walked backwards to
 * rebuild the one path the forward search took first to both ends.
 */
function myersRuns(oldIds, newIds, n, m) {
  if (n === 0 && m === 0) return [];
  // trace[d] is the furthest old-lines-consumed count on each diagonal of d edits:
  // index i holds diagonal k = -d + 2i, and -2 means no path reached that diagonal.
  const trace = [];
  // d = 0: the run of equal lines from the very start.
  let x = 0;
  while (x < n && x < m && oldIds[x] === newIds[x]) x++;
  const first = new Int32Array(1);
  first[0] = x;
  trace.push(first);
  if (x === n && x === m) return [];
  let depth = -1;
  const maxDepth = n + m;
  search: for (let d = 1; d <= maxDepth; d++) {
    const prev = trace[d - 1];
    const cur = new Int32Array(d + 1);
    cur.fill(-2);
    for (let i = 0; i <= d; i++) {
      const k = -d + 2 * i;
      // The deletion candidate comes from diagonal k - 1, the insertion from k + 1.
      const del = i - 1 >= 0 ? prev[i - 1] : -2;
      const ins = i <= d - 1 ? prev[i] : -2;
      const delOk = del !== -2 && del < n;
      const insOk = ins !== -2 && ins - (k + 1) < m;
      let at;
      if (delOk && (!insOk || del + 1 >= ins)) at = del + 1;
      else if (insOk) at = ins;
      else continue;
      // Follow every run of equal lines as far as it goes.
      let along = at - k;
      while (at < n && along < m && oldIds[at] === newIds[along]) {
        at++;
        along++;
      }
      cur[i] = at;
      if (at === n && along === m) {
        depth = d;
        trace.push(cur);
        break search;
      }
    }
    trace.push(cur);
  }
  if (depth < 0) throw new Error('diff: the search ended without reaching both ends');
  return rebuildRuns(trace, depth, n, m);
}

/**
 * The edit script, rebuilt by walking the trace backwards from both ends.
 * At each depth the step the forward search took is the one its own rule picks:
 * a deletion when it reaches at least as far into the old text as the insertion,
 * else the insertion; the snake between that step's landing point and the current
 * point is kept lines. Runs are collected in reverse, then turned round and
 * neighbours of one kind joined.
 */
function rebuildRuns(trace, depth, n, m) {
  const rev = [];
  let x = n;
  let y = m;
  for (let d = depth; d >= 1; d--) {
    const k = x - y;
    const i = (k + d) / 2;
    const prev = trace[d - 1];
    const del = i - 1 >= 0 ? prev[i - 1] : -2;
    const ins = i <= d - 1 ? prev[i] : -2;
    const delOk = del !== -2 && del < n;
    const insOk = ins !== -2 && ins - (k + 1) < m;
    let landX;
    let landY;
    let fromX;
    let fromY;
    let kind;
    if (delOk && (!insOk || del + 1 >= ins)) {
      // A deletion: one old line past the k - 1 point, same new count.
      landX = del + 1;
      landY = landX - k;
      fromX = del;
      fromY = del - (k - 1);
      kind = DELETE;
    } else {
      // An insertion: one new line past the k + 1 point, same old count.
      landX = ins;
      landY = landX - k;
      fromX = ins;
      fromY = ins - (k + 1);
      kind = INSERT;
    }
    const kept = x - landX;
    if (kept > 0) rev.push([KEEP, kept]);
    rev.push([kind, 1]);
    x = fromX;
    y = fromY;
  }
  // The d = 0 run of equal lines from the very start.
  if (x > 0) rev.push([KEEP, x]);
  rev.reverse();
  const runs = [];
  for (const run of rev) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === run[0]) last[1] += run[1];
    else runs.push(run);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/**
 * The patch of the two texts' lines: the header, then each hunk with its
 * "@ os ol ns nl" line and one line per line it covers. Change runs at most
 * 6 kept lines apart share a hunk; each hunk shows up to 3 kept lines before
 * and after its runs.
 */
function buildPatch(a, b, n, m, prefix, suffix, midRuns) {
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (const run of midRuns) runs.push(run);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input: its patch of { old, new }, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff: the input is { old, new }, two strings');
  }
  const a = splitLines(input.old);
  const b = splitLines(input.new);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const midRuns = [];
  const midN = n - prefix - suffix;
  const midM = m - prefix - suffix;
  if (midN > 0 || midM > 0) {
    const table = new Map();
    const oldIds = internLines(a, prefix, midN, table);
    const newIds = internLines(b, prefix, midM, table);
    midRuns.push(...myersRuns(oldIds, newIds, midN, midM));
  }
  return buildPatch(a, b, n, m, prefix, suffix, midRuns);
}
