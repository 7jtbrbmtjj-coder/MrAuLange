function buildAllCutParts() {
  if (Array.isArray(window.__testLayoutParts)) return { parts: window.__testLayoutParts, jointCount: 0, spacerCount: 0, pinCount: 0, isTestLayout: true };
  const parts = [];
  for (const m of state.members) {
    const shape = memberShape(m);
    const extEachEnd = shape.end;
    const pinLen = memberLength(m);
    const totalLen = Number((pinLen + 2 * extEachEnd).toFixed(4));
    const wid = Number((2 * shape.end).toFixed(4));
    if (pinLen <= 0 || wid <= 0) continue;
    const basePart = {
      kind: "member",
      pinLength: Number(pinLen.toFixed(4)),
      length: totalLen,
      width: wid,
      endExtension: extEachEnd,
      bodyWidth: shape.body,
      profile: shape.custom ? memberProfile(m, pinLen).points : null
    };
    parts.push({ ...basePart, label: `${m.id}-L` });
    parts.push({ ...basePart, label: `${m.id}-R` });
  }
  const { joints } = computeJointAssembly();
  let totalSpacers = 0;
  for (const j of joints) {
    parts.push({
      kind: "cross",
      label: `X-${j.n.id}`,
      length: Number(j.totalLength.toFixed(4)),
      width: CROSS_CENTER_W,
      shoulderSpan: Number(j.shoulderSpan.toFixed(4)),
      tenonEachSide: Number(j.tenonEachSide.toFixed(4))
    });
    for (let p = 1; p <= 2; p++) {
      parts.push({
        kind: "pin",
        label: `P-${j.n.id}-${p}`,
        length: TAPER_PIN_LEN,
        width: TAPER_PIN_WIDE
      });
    }
    totalSpacers += j.spacerCount;
  }
  for (let s = 1; s <= totalSpacers; s++) {
    parts.push({
      kind: "spacer",
      label: `S${s}`,
      length: SPACER_OUTER_DIAM,
      width: SPACER_OUTER_DIAM
    });
  }
  parts.sort((a, b) => Math.max(b.length, b.width) - Math.max(a.length, a.width));
  return { parts, jointCount: joints.length, spacerCount: totalSpacers, pinCount: joints.length * 2 };
}

function packPartsOnBoards(parts, boardCount, spacing) {
  const SHEET_W = Math.max(1, Number(state.settings.sheetWidth) || DEFAULT_SHEET_WIDTH_IN);
  const SHEET_H = Math.max(1, Number(state.settings.sheetHeight) || DEFAULT_SHEET_HEIGHT_IN);
  const EPS = 1e-6;
  const fits = p =>
    (p.length <= SHEET_W + EPS && p.width <= SHEET_H + EPS) ||
    (p.width <= SHEET_W + EPS && p.length <= SHEET_H + EPS);
  const oversized = parts.filter(p => !fits(p));
  const usable = parts.filter(fits);
  const templates = buildPackTemplates(usable);
  const area = usable.reduce((sum, p) =>
    sum + templates.get(p)[0].boxes.reduce((subtotal, box) => subtotal + box.w * box.h, 0), 0);
  const minBoards = Math.ceil(area / (SHEET_W * SHEET_H) - EPS);
  const orders = [
    (a, b) => b.length - a.length || b.width - a.width,
    (a, b) => b.length * b.width - a.length * a.width,
    (a, b) => b.width - a.width || b.length - a.length
  ];
  let best = null;
  for (const order of orders) {
    const result = packOnce([...usable].sort(order), templates, boardCount, spacing, SHEET_W, SHEET_H);
    const used = result.boards.filter(board => board.placed.length).length;
    const score = [
      result.unplaced.length,
      used,
      result.unplaced.reduce((sum, p) => sum + p.length * p.width, 0)
    ];
    if (!best || isLower(score, best.score)) best = { ...result, score };
    if (!oversized.length && !result.unplaced.length && used <= minBoards) break;
  }
  return { boards: best.boards, unplaced: best.unplaced, oversized };
}
function isLower(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) > 1e-6) return a[i] < b[i];
  }
  return false;
}
function localOccupancyBoxes(part, rotated) {
  const L = part.length, W = part.width;
  let boxes;
  if (part.kind === "member" && part.bodyWidth < W - 1e-6) {
    const neck = part.profile?.find(([u, h]) => u > 0 && h <= part.bodyWidth / 2 + 1e-6);
    const reach = !part.profile ? 0 : neck ? part.endExtension + neck[0] : L / 2;
    const endLen = Math.min(Math.max(part.endExtension * 2, reach), L / 2);
    const bodyW = Math.min(part.bodyWidth, W);
    boxes = [
      { x: 0, y: 0, w: endLen, h: W },
      { x: endLen, y: (W - bodyW) / 2, w: Math.max(0, L - 2 * endLen), h: bodyW },
      { x: Math.max(endLen, L - endLen), y: 0, w: Math.min(endLen, L), h: W }
    ].filter(b => b.w > 1e-6 && b.h > 1e-6);
  } else {
    boxes = [{ x: 0, y: 0, w: L, h: W }];
  }
  if (!rotated) return boxes;
  return boxes.map(b => ({ x: W - (b.y + b.h), y: b.x, w: b.h, h: b.w }));
}
function buildPackTemplates(parts) {
  const byShape = new Map(), byPart = new Map();
  for (const part of parts) {
    const key = JSON.stringify([part.kind, part.length, part.width, part.bodyWidth, part.endExtension, part.profile]);
    let orientations = byShape.get(key);
    if (!orientations) {
      const rotations = part.kind === "spacer" || part.length === part.width ? [false] : [false, true];
      orientations = rotations.map(rotated => ({
        rotated,
        w: rotated ? part.width : part.length,
        h: rotated ? part.length : part.width,
        boxes: localOccupancyBoxes(part, rotated)
      }));
      byShape.set(key, orientations);
    }
    byPart.set(part, orientations);
  }
  return byPart;
}
function boxesConflict(a, b, spacing) {
  const half = spacing / 2;
  return a.x - half < b.x + b.w + half - 1e-6 &&
         a.x + a.w + half > b.x - half + 1e-6 &&
         a.y - half < b.y + b.h + half - 1e-6 &&
         a.y + a.h + half > b.y - half + 1e-6;
}
function packOnce(parts, templates, boardCount, spacing, SHEET_W, SHEET_H) {
  const EPS = 1e-6;
  const boards = Array.from({ length: boardCount }, (_, idx) => ({ index: idx + 1, placed: [] }));
  const spaces = boards.map(createBoardSpace);
  const unplaced = [];
  for (const p of parts) {
    let best = null;
    for (const space of spaces) {
      for (const { rotated, w, h, boxes } of templates.get(p)) {
        for (const x of space.xs) {
          if (x + w > SHEET_W + EPS) break;
          for (const y of space.ys) {
            if (y + h > SHEET_H + EPS) break;
            const score = [Math.max(y + h, space.bottom), Math.max(x + w, space.right), y, x];
            if (best && !isLower(score, best.score)) continue;
            if (overlapsAny(boxes, x, y, space.occupied, spacing)) continue;
            best = { space, x, y, w, h, rotated, boxes, score };
          }
        }
      }
      if (best) break;
    }
    if (!best) { unplaced.push(p); continue; }
    best.space.board.placed.push({ ...p, x: best.x, y: best.y, w: best.w, h: best.h, rotated: best.rotated });
    occupy(best.space, best.boxes, best.x, best.y, spacing);
  }
  return { boards, unplaced };
}
function createBoardSpace(board) {
  return { board, occupied: [], right: 0, bottom: 0, xs: [0], ys: [0] };
}
function occupy(space, boxes, x, y, spacing) {
  const xs = new Set(space.xs), ys = new Set(space.ys);
  for (const local of boxes) {
    const box = { x: x + local.x, y: y + local.y, w: local.w, h: local.h };
    space.occupied.push(box);
    space.right = Math.max(space.right, box.x + box.w);
    space.bottom = Math.max(space.bottom, box.y + box.h);
    xs.add(Math.max(0, box.x + box.w + spacing)).add(Math.max(0, box.x - spacing));
    ys.add(Math.max(0, box.y + box.h + spacing)).add(Math.max(0, box.y - spacing));
  }
  space.xs = [...xs].sort((a, b) => a - b);
  space.ys = [...ys].sort((a, b) => a - b);
}
function overlapsAny(boxes, x, y, occupied, spacing) {
  for (const local of boxes) {
    const candidate = { x: x + local.x, y: y + local.y, w: local.w, h: local.h };
    for (const existing of occupied) {
      if (boxesConflict(candidate, existing, spacing)) return true;
    }
  }
  return false;
}

function buildCapsulePath(x, y, w, h) {
  const r = Math.min(w, h) / 2;
  if (w >= h) {
    const xLeftCenter = x + r, xRightCenter = x + w - r, yTop = y, yBot = y + h;
    return [
      `M ${xLeftCenter.toFixed(4)} ${yTop.toFixed(4)}`,
      `L ${xRightCenter.toFixed(4)} ${yTop.toFixed(4)}`,
      `A ${r.toFixed(4)} ${r.toFixed(4)} 0 0 1 ${xRightCenter.toFixed(4)} ${yBot.toFixed(4)}`,
      `L ${xLeftCenter.toFixed(4)} ${yBot.toFixed(4)}`,
      `A ${r.toFixed(4)} ${r.toFixed(4)} 0 0 1 ${xLeftCenter.toFixed(4)} ${yTop.toFixed(4)}`,
      `Z`
    ].join(" ");
  } else {
    const xLeft = x, xRight = x + w, yTopCenter = y + r, yBotCenter = y + h - r;
    return [
      `M ${xRight.toFixed(4)} ${yTopCenter.toFixed(4)}`,
      `L ${xRight.toFixed(4)} ${yBotCenter.toFixed(4)}`,
      `A ${r.toFixed(4)} ${r.toFixed(4)} 0 0 1 ${xLeft.toFixed(4)} ${yBotCenter.toFixed(4)}`,
      `L ${xLeft.toFixed(4)} ${yTopCenter.toFixed(4)}`,
      `A ${r.toFixed(4)} ${r.toFixed(4)} 0 0 1 ${xRight.toFixed(4)} ${yTopCenter.toFixed(4)}`,
      `Z`
    ].join(" ");
  }
}
function buildCrossSupportPath(x, y, w, h, tenonLen) {
  const step = (CROSS_CENTER_W - CROSS_TENON_W) / 2;
  if (!(h > w)) {
    const x0 = x, x1 = x + tenonLen, x2 = x + w - tenonLen, x3 = x + w;
    const yOuterTop = y, yTenonTop = y + step, yTenonBot = y + h - step, yOuterBot = y + h;
    return [
      `M ${x0.toFixed(4)} ${yTenonTop.toFixed(4)}`,
      `L ${x1.toFixed(4)} ${yTenonTop.toFixed(4)}`,
      `L ${x1.toFixed(4)} ${yOuterTop.toFixed(4)}`,
      `L ${x2.toFixed(4)} ${yOuterTop.toFixed(4)}`,
      `L ${x2.toFixed(4)} ${yTenonTop.toFixed(4)}`,
      `L ${x3.toFixed(4)} ${yTenonTop.toFixed(4)}`,
      `L ${x3.toFixed(4)} ${yTenonBot.toFixed(4)}`,
      `L ${x2.toFixed(4)} ${yTenonBot.toFixed(4)}`,
      `L ${x2.toFixed(4)} ${yOuterBot.toFixed(4)}`,
      `L ${x1.toFixed(4)} ${yOuterBot.toFixed(4)}`,
      `L ${x1.toFixed(4)} ${yTenonBot.toFixed(4)}`,
      `L ${x0.toFixed(4)} ${yTenonBot.toFixed(4)}`,
      `Z`
    ].join(" ");
  } else {
    const y0 = y, y1 = y + tenonLen, y2 = y + h - tenonLen, y3 = y + h;
    const xOuterLeft = x, xTenonLeft = x + step, xTenonRight = x + w - step, xOuterRight = x + w;
    return [
      `M ${xTenonLeft.toFixed(4)} ${y0.toFixed(4)}`,
      `L ${xTenonRight.toFixed(4)} ${y0.toFixed(4)}`,
      `L ${xTenonRight.toFixed(4)} ${y1.toFixed(4)}`,
      `L ${xOuterRight.toFixed(4)} ${y1.toFixed(4)}`,
      `L ${xOuterRight.toFixed(4)} ${y2.toFixed(4)}`,
      `L ${xTenonRight.toFixed(4)} ${y2.toFixed(4)}`,
      `L ${xTenonRight.toFixed(4)} ${y3.toFixed(4)}`,
      `L ${xTenonLeft.toFixed(4)} ${y3.toFixed(4)}`,
      `L ${xTenonLeft.toFixed(4)} ${y2.toFixed(4)}`,
      `L ${xOuterLeft.toFixed(4)} ${y2.toFixed(4)}`,
      `L ${xOuterLeft.toFixed(4)} ${y1.toFixed(4)}`,
      `L ${xTenonLeft.toFixed(4)} ${y1.toFixed(4)}`,
      `Z`
    ].join(" ");
  }
}
function buildTaperPinPath(x, y, w, h, rotated) {
  const halfDelta = (TAPER_PIN_WIDE - TAPER_PIN_TIP) / 2;
  if (!rotated) {
    return [
      `M ${x.toFixed(4)} ${y.toFixed(4)}`,
      `L ${(x + w).toFixed(4)} ${(y + halfDelta).toFixed(4)}`,
      `L ${(x + w).toFixed(4)} ${(y + h - halfDelta).toFixed(4)}`,
      `L ${x.toFixed(4)} ${(y + h).toFixed(4)}`,
      `Z`
    ].join(" ");
  } else {
    return [
      `M ${(x + halfDelta).toFixed(4)} ${y.toFixed(4)}`,
      `L ${(x + w - halfDelta).toFixed(4)} ${y.toFixed(4)}`,
      `L ${(x + w).toFixed(4)} ${(y + h).toFixed(4)}`,
      `L ${x.toFixed(4)} ${(y + h).toFixed(4)}`,
      `Z`
    ].join(" ");
  }
}
function memberOutlinePoints(item) {
  const cx = item.x + item.w / 2, cy = item.y + item.h / 2, ext = item.endExtension;
  if (!item.profile) return null;
  return memberOutline(item.profile).map(([u, v]) => {
    const along = u + ext;
    return item.rotated ? [cx - v, item.y + along] : [item.x + along, cy + v];
  });
}
function memberPolygonPoints(item) {
  const custom = memberOutlinePoints(item);
  if (custom) return custom;
  const pts = [], steps = 48;
  const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
  if (!item.rotated) {
    const r = item.h / 2, left = item.x + r, right = item.x + item.w - r;
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI / 2 + Math.PI * i / steps;
      pts.push([right + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI / 2 + Math.PI * i / steps;
      pts.push([left + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  } else {
    const r = item.w / 2, top = item.y + r, bottom = item.y + item.h - r;
    for (let i = 0; i <= steps; i++) {
      const a = 0 + Math.PI * i / steps;
      pts.push([cx + r * Math.cos(a), bottom + r * Math.sin(a)]);
    }
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI + Math.PI * i / steps;
      pts.push([cx + r * Math.cos(a), top + r * Math.sin(a)]);
    }
  }
  return pts;
}
function cross2(ax, ay, bx, by) { return ax * by - ay * bx; }
function pointOnSegment(p, a, b, eps = 1e-7) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return Math.abs(cross2(p[0] - a[0], p[1] - a[1], dx, dy)) <= eps * Math.max(1, Math.hypot(dx, dy)) &&
    p[0] >= Math.min(a[0], b[0]) - eps && p[0] <= Math.max(a[0], b[0]) + eps &&
    p[1] >= Math.min(a[1], b[1]) - eps && p[1] <= Math.max(a[1], b[1]) + eps;
}
function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    if (pointOnSegment(p, a, b)) return -1;
    if ((a[1] > p[1]) !== (b[1] > p[1]) &&
        p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside ? 1 : 0;
}
function addSplitParameters(a, b, c, d, values) {
  const rx = b[0] - a[0], ry = b[1] - a[1];
  const sx = d[0] - c[0], sy = d[1] - c[1];
  const den = cross2(rx, ry, sx, sy), qx = c[0] - a[0], qy = c[1] - a[1];
  const eps = 1e-9;
  if (Math.abs(den) > eps) {
    const t = cross2(qx, qy, sx, sy) / den;
    const u = cross2(qx, qy, rx, ry) / den;
    if (t > eps && t < 1 - eps && u > -eps && u < 1 + eps) values.push(t);
    return;
  }
  if (Math.abs(cross2(qx, qy, rx, ry)) > eps) return;
  const rr = rx * rx + ry * ry;
  if (rr < eps) return;
  for (const p of [c, d]) {
    const t = ((p[0] - a[0]) * rx + (p[1] - a[1]) * ry) / rr;
    if (t > eps && t < 1 - eps) values.push(t);
  }
}
function crossPolygonPoints(item) {
  const step = (CROSS_CENTER_W - CROSS_TENON_W) / 2;
  if (!(item.h > item.w)) {
    const x0 = item.x, x1 = item.x + item.tenonEachSide, x2 = item.x + item.w - item.tenonEachSide, x3 = item.x + item.w;
    const yT0 = item.y, yT1 = item.y + step, yB1 = item.y + item.h - step, yB0 = item.y + item.h;
    return [[x0,yT1],[x1,yT1],[x1,yT0],[x2,yT0],[x2,yT1],[x3,yT1],[x3,yB1],[x2,yB1],[x2,yB0],[x1,yB0],[x1,yB1],[x0,yB1]];
  }
  const y0 = item.y, y1 = item.y + item.tenonEachSide, y2 = item.y + item.h - item.tenonEachSide, y3 = item.y + item.h;
  const xL1 = item.x + step, xR1 = item.x + item.w - step;
  return [[xL1,y0],[xR1,y0],[xR1,y1],[item.x+item.w,y1],[item.x+item.w,y2],[xR1,y2],[xR1,y3],[xL1,y3],[xL1,y2],[item.x,y2],[item.x,y1],[xL1,y1]];
}
function pinPolygonPoints(item) {
  const halfDelta = (TAPER_PIN_WIDE - TAPER_PIN_TIP) / 2;
  if (!item.rotated) return [[item.x,item.y],[item.x+item.w,item.y+halfDelta],[item.x+item.w,item.y+item.h-halfDelta],[item.x,item.y+item.h]];
  return [[item.x+halfDelta,item.y],[item.x+item.w-halfDelta,item.y],[item.x+item.w,item.y+item.h],[item.x,item.y+item.h]];
}
function circlePolygonPoints(cx, cy, r, n = 32) {
  const pts = [];
  for (let k = 0; k < n; k++) {
    const a = 2 * Math.PI * k / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}
function testRoundedRectPoints(item) {
  const r = Math.min(.12, item.h / 4), n = 6, pts = [];
  const corners = [
    [item.x + item.w - r, item.y + r, -Math.PI / 2],
    [item.x + item.w - r, item.y + item.h - r, 0],
    [item.x + r, item.y + item.h - r, Math.PI / 2],
    [item.x + r, item.y + r, Math.PI]
  ];
  for (const [ccx, ccy, a0] of corners) {
    for (let k = 0; k <= n; k++) {
      const a = a0 + (Math.PI / 2) * k / n;
      pts.push([ccx + r * Math.cos(a), ccy + r * Math.sin(a)]);
    }
  }
  return pts;
}
function boundsOf(points, pad = 1e-5) {
  const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
  return {
    x0: Math.min(...xs) - pad,
    x1: Math.max(...xs) + pad,
    y0: Math.min(...ys) - pad,
    y1: Math.max(...ys) + pad
  };
}
function boundsTouch(a, b) {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
}
function unionMemberBoundarySVG(board, strokeW) {
  const polygons = board.placed
    .filter(item => ["member", "test", "cross", "pin", "spacer"].includes(item.kind))
    .map(item => {
      if (item.kind === "test" && !item.profile) return testRoundedRectPoints(item);
      if (item.kind === "cross") return crossPolygonPoints(item);
      if (item.kind === "pin") return pinPolygonPoints(item);
      if (item.kind === "spacer") return circlePolygonPoints(item.x + item.w / 2, item.y + item.h / 2, SPACER_OUTER_R);
      return memberPolygonPoints(item);
    });
  if (!polygons.length) return "";
    const polyBounds = polygons.map(poly => boundsOf(poly));
    const polyEdges = polygons.map((poly, polygonIndex) => poly.map((a, i) => {
      const b = poly[(i + 1) % poly.length];
      return { a, b, polygonIndex, bounds: boundsOf([a, b]) };
    }));
    const edges = polyEdges.flat();
  const pieces = [], snap = n => Math.round(n * 100000) / 100000;
  for (let ei = 0; ei < edges.length; ei++) {
    const edge = edges[ei], ts = [0, 1];
      polyEdges.forEach((otherEdges, polygonIndex) => {
        if (!boundsTouch(edge.bounds, polyBounds[polygonIndex])) return;
        for (const other of otherEdges) {
          if (other === edge || !boundsTouch(edge.bounds, other.bounds)) continue;
          addSplitParameters(edge.a, edge.b, other.a, other.b, ts);
        }
      });
    ts.sort((a, b) => a - b);
    const uniq = ts.filter((t, i) => !i || t - ts[i - 1] > 1e-8);
    for (let k = 0; k < uniq.length - 1; k++) {
      const t0 = uniq[k], t1 = uniq[k + 1];
      if (t1 - t0 < 1e-8) continue;
      const p = [edge.a[0] + (edge.b[0] - edge.a[0]) * t0, edge.a[1] + (edge.b[1] - edge.a[1]) * t0];
      const q = [edge.a[0] + (edge.b[0] - edge.a[0]) * t1, edge.a[1] + (edge.b[1] - edge.a[1]) * t1];
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const hidden = polygons.some((poly, pi) => pi !== edge.polygonIndex &&
        boundsTouch(edge.bounds, polyBounds[pi]) && pointInPolygon(mid, poly) === 1);
      if (!hidden) pieces.push([p, q]);
    }
  }
  const unique = new Map();
  for (const [a, b] of pieces) {
    const pa = `${snap(a[0])},${snap(a[1])}`, pb = `${snap(b[0])},${snap(b[1])}`;
    const key = pa < pb ? `${pa}|${pb}` : `${pb}|${pa}`;
    if (!unique.has(key)) unique.set(key, [a, b]);
  }
  return [...unique.values()].map(([a, b]) =>
    `<line x1="${a[0].toFixed(5)}" y1="${a[1].toFixed(5)}" x2="${b[0].toFixed(5)}" y2="${b[1].toFixed(5)}" stroke="#ff0000" stroke-width="${strokeW}" />`
  ).join("");
}

function singleLineTextSvg(text, x, y, height, rotated = false) {
  const glyphs={
    A:['M0 1L.5 0L1 1','M.2 .6L.8 .6'],B:['M0 0L0 1L.65 1Q1 1 .75 .5Q1 0 .65 0Z'],C:['M1 .1Q.1 0 .1 .5Q.1 1 1 .9'],D:['M0 0L0 1Q1 1 1 .5Q1 0 0 0'],E:['M1 0L0 0L0 1L1 1','M0 .5L.75 .5'],F:['M1 0L0 0L0 1','M0 .5L.75 .5'],G:['M1 .15Q.1 0 .1 .5Q.1 1 1 .85L1 .55L.6 .55'],H:['M0 0L0 1','M1 0L1 1','M0 .5L1 .5'],I:['M.5 0L.5 1','M.15 0L.85 0','M.15 1L.85 1'],L:['M0 0L0 1L1 1'],M:['M0 1L0 0L.5 .55L1 0L1 1'],N:['M0 1L0 0L1 1L1 0'],O:['M.5 0Q0 0 0 .5Q0 1 .5 1Q1 1 1 .5Q1 0 .5 0'],P:['M0 1L0 0L.65 0Q1 0 1 .35Q1 .7 .65 .7L0 .7'],R:['M0 1L0 0L.65 0Q1 0 1 .35Q1 .7 .65 .7L0 .7L1 1'],S:['M1 .1Q0 0 0 .3Q0 .5 .5 .5Q1 .5 1 .7Q1 1 0 .9'],T:['M0 0L1 0','M.5 0L.5 1'],U:['M0 0L0 .7Q0 1 .5 1Q1 1 1 .7L1 0'],X:['M0 0L1 1','M1 0L0 1'],
    '0':['M.5 0Q0 0 0 .5Q0 1 .5 1Q1 1 1 .5Q1 0 .5 0'], '1':['M.25 .2L.5 0L.5 1','M.2 1L.8 1'], '2':['M0 .25Q0 0 .5 0Q1 0 1 .3L0 1L1 1'], '3':['M0 .1Q1-.1 1 .25Q1 .5 .5 .5Q1 .5 1 .75Q1 1 0 .9'], '4':['M.8 1L.8 0L0 .7L1 .7'], '5':['M1 0L0 0L0 .5Q1 .35 1 .75Q1 1 0 .9'], '6':['M1 .1Q0 0 0 .55Q0 1 .5 1Q1 1 1 .7Q1 .4 0 .55'], '7':['M0 0L1 0L.35 1'], '8':['M.5 .5Q0 .5 0 .25Q0 0 .5 0Q1 0 1 .25Q1 .5 .5 .5Q0 .5 0 .75Q0 1 .5 1Q1 1 1 .75Q1 .5 .5 .5'], '9':['M0 .9Q1 1 1 .45Q1 0 .5 0Q0 0 0 .3Q0 .6 1 .45'], '.':['M.5 .92L.5 1'], '-':['M.15 .5L.85 .5'], ' ':[]
  };
  const scale=height, advance=1.1*scale, chars=String(text).toUpperCase().slice(0,24), total=Math.max(0,(chars.length-1)*advance+scale);
  let d=[]; chars.split('').forEach((ch,i)=>{(glyphs[ch]||glyphs[' ']).forEach(seg=>d.push(seg.replace(/(-?\d*\.?\d+)/g,(m)=>m)));});
  let paths=''; chars.split('').forEach((ch,i)=>{(glyphs[ch]||[]).forEach(seg=>paths+=`<path d="${seg}" transform="translate(${(i*advance).toFixed(4)} 0) scale(${scale.toFixed(4)} ${scale.toFixed(4)})"/>`)});
  const transform=rotated?`translate(${x.toFixed(4)} ${y.toFixed(4)}) rotate(-90) translate(${(-total/2).toFixed(4)} ${(-height/2).toFixed(4)})`:`translate(${(x-total/2).toFixed(4)} ${(y-height/2).toFixed(4)})`;
  return `<g transform="${transform}" fill="none" stroke="#000000" stroke-width="${Math.max(.005,Math.min(.016,scale*.095)).toFixed(4)}" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`;
}

function testLabelSvg(item,cx,cy){
  const place=along=>item.rotated?[cx,item.y+along]:[item.x+along,cy];
  const per=text=>(Math.min(24,text.length)-1)*1.1+1;
  const draw=(text,along,avail,cap)=>{const h=Math.max(.05,Math.min(cap,avail/per(text)));const [tx,ty]=place(along);return singleLineTextSvg(text,tx,ty,h,item.rotated);};
  if(item.testType==='tension'&&item.profile){
    return draw(item.label,.5,.92,.15);
  }
  if(item.testType==='hole'){
    const dimensions=TEST_SPECIMEN_DIMENSIONS.hole;
    const off=Math.max(dimensions.defaultCenterOffsetIn,Number(item.holeOffset)||dimensions.defaultCenterOffsetIn);
    let h=Math.max(.05,Math.min(.14,(dimensions.lengthIn-.05-(off+.18))/per(item.label)));
    const total=per(item.label)*h;
    let center=Math.max((off+dimensions.lengthIn)/2,off+.18+total/2);
    center=Math.min(center,Math.max((off+dimensions.lengthIn)/2,dimensions.lengthIn-.02-total/2));
    const [tx,ty]=place(center);
    return singleLineTextSvg(item.label,tx,ty,h,item.rotated);
  }
  return draw(item.label,item.w/2,item.w*.9,Math.min(.16,Math.max(.09,Math.min(item.w,item.h)*.28)));
}
function buildBoardSVGString(board, isForExport = false) {
  const sheetW = Math.max(1, Number(state.settings.sheetWidth) || DEFAULT_SHEET_WIDTH_IN);
  const sheetH = Math.max(1, Number(state.settings.sheetHeight) || DEFAULT_SHEET_HEIGHT_IN);
  const strokeW = isForExport ? "0.008" : "0.025";
  const borderW = isForExport ? "0.01" : "0.04";
  const sharedLineExport = isForExport && state.settings.layoutMode === "shared-line";
  const shapes = board.placed.map(item => {
    const cx = item.x + item.w / 2;
    const cy = item.y + item.h / 2;
    if (item.kind === "test") {
      const fill=isForExport?'none':'#ede9fe';
      const testOutlinePoints=memberOutlinePoints(item);
      const outline=testOutlinePoints
        ? `<path d="M ${testOutlinePoints.map(([px,py])=>`${px.toFixed(4)} ${py.toFixed(4)}`).join(' L ')} Z" fill="${fill}" stroke="#ff0000" stroke-width="${strokeW}" />`
        : `<rect x="${item.x.toFixed(4)}" y="${item.y.toFixed(4)}" width="${item.w.toFixed(4)}" height="${item.h.toFixed(4)}" rx="${Math.min(.12,item.h/4).toFixed(4)}" fill="${fill}" stroke="#ff0000" stroke-width="${strokeW}"/>`;
      let holes='';
      if(item.testType==='hole'){
        const hx=item.rotated?cx:item.x+item.holeOffset, hy=item.rotated?item.y+item.holeOffset:cy;
        holes=`<circle cx="${hx.toFixed(4)}" cy="${hy.toFixed(4)}" r="${MEMBER_HOLE_RADIUS_IN}" fill="${isForExport?'none':'#fff'}" stroke="#ff0000" stroke-width="${strokeW}"/>`;
      }
      return `${sharedLineExport?'':outline}${holes}${testLabelSvg(item,cx,cy)}`;
    }
    if (item.kind === "spacer") {
      return `
        ${sharedLineExport ? "" : `<circle cx="${cx.toFixed(4)}" cy="${cy.toFixed(4)}" r="${SPACER_OUTER_R.toFixed(4)}"
                fill="${isForExport ? "none" : "#f1f5f9"}" stroke="#ff0000" stroke-width="${strokeW}" />`}
        <circle cx="${cx.toFixed(4)}" cy="${cy.toFixed(4)}" r="${MEMBER_HOLE_RADIUS_IN.toFixed(4)}"
                fill="${isForExport ? "none" : "#ffffff"}" stroke="#ff0000" stroke-width="${strokeW}" />
      `;
    }
    if (item.kind === "pin") {
      return `
        ${sharedLineExport ? "" : `<path d="${buildTaperPinPath(item.x, item.y, item.w, item.h, item.rotated)}"
              fill="${isForExport ? "none" : "#fef3c7"}" stroke="#ff0000" stroke-width="${strokeW}" />`}
      `;
    }
    if (item.kind === "cross") {
      let h1, h2;
      if (!item.rotated) {
        h1 = { x: item.x + CROSS_PIN_INSET, y: cy };
        h2 = { x: item.x + item.w - CROSS_PIN_INSET, y: cy };
      } else {
        h1 = { x: cx, y: item.y + CROSS_PIN_INSET };
        h2 = { x: cx, y: item.y + item.h - CROSS_PIN_INSET };
      }
      return `
        ${sharedLineExport ? "" : `<path d="${buildCrossSupportPath(item.x, item.y, item.w, item.h, item.tenonEachSide)}"
              fill="${isForExport ? "none" : "#dcfce7"}" stroke="#ff0000" stroke-width="${strokeW}" />`}
        ${!item.rotated ? `
          <rect x="${(h1.x - CROSS_PIN_SLOT_LENGTH / 2).toFixed(4)}" y="${(h1.y - CROSS_PIN_SLOT_WIDTH / 2).toFixed(4)}"
                width="${CROSS_PIN_SLOT_LENGTH.toFixed(4)}" height="${CROSS_PIN_SLOT_WIDTH.toFixed(4)}" rx="${CROSS_PIN_SLOT_R.toFixed(4)}"
                fill="${isForExport ? "none" : "#ffffff"}" stroke="#ff0000" stroke-width="${strokeW}" />
          <rect x="${(h2.x - CROSS_PIN_SLOT_LENGTH / 2).toFixed(4)}" y="${(h2.y - CROSS_PIN_SLOT_WIDTH / 2).toFixed(4)}"
                width="${CROSS_PIN_SLOT_LENGTH.toFixed(4)}" height="${CROSS_PIN_SLOT_WIDTH.toFixed(4)}" rx="${CROSS_PIN_SLOT_R.toFixed(4)}"
                fill="${isForExport ? "none" : "#ffffff"}" stroke="#ff0000" stroke-width="${strokeW}" />
        ` : `
          <rect x="${(h1.x - CROSS_PIN_SLOT_WIDTH / 2).toFixed(4)}" y="${(h1.y - CROSS_PIN_SLOT_LENGTH / 2).toFixed(4)}"
                width="${CROSS_PIN_SLOT_WIDTH.toFixed(4)}" height="${CROSS_PIN_SLOT_LENGTH.toFixed(4)}" rx="${CROSS_PIN_SLOT_R.toFixed(4)}"
                fill="${isForExport ? "none" : "#ffffff"}" stroke="#ff0000" stroke-width="${strokeW}" />
          <rect x="${(h2.x - CROSS_PIN_SLOT_WIDTH / 2).toFixed(4)}" y="${(h2.y - CROSS_PIN_SLOT_LENGTH / 2).toFixed(4)}"
                width="${CROSS_PIN_SLOT_WIDTH.toFixed(4)}" height="${CROSS_PIN_SLOT_LENGTH.toFixed(4)}" rx="${CROSS_PIN_SLOT_R.toFixed(4)}"
                fill="${isForExport ? "none" : "#ffffff"}" stroke="#ff0000" stroke-width="${strokeW}" />
        `}
        ${singleLineTextSvg(item.label, cx, cy, 0.09, item.rotated)}
      `;
    }
    const ext = item.endExtension;
    let hole1, hole2;
    if (!item.rotated) {
      hole1 = { x: item.x + ext, y: cy };
      hole2 = { x: item.x + item.w - ext, y: cy };
    } else {
      hole1 = { x: cx, y: item.y + ext };
      hole2 = { x: cx, y: item.y + item.h - ext };
    }
    const fontSize = Math.min(0.20, Math.max(0.09, Math.min(item.w, item.h, item.bodyWidth) * 0.45));
    let outlineD = buildCapsulePath(item.x, item.y, item.w, item.h);
    if (item.profile) {
      outlineD = "M " + memberOutline(item.profile).map(([u, v]) => {
        const along = u + ext;
        const x = item.rotated ? cx - v : item.x + along;
        const y = item.rotated ? item.y + along : cy + v;
        return `${x.toFixed(4)} ${y.toFixed(4)}`;
      }).join(" L ") + " Z";
    }
    return `
      ${sharedLineExport ? "" : `<path d="${outlineD}" fill="${isForExport ? "none" : "#e0f2fe"}" stroke="#ff0000" stroke-width="${strokeW}" />`}
      <circle cx="${hole1.x.toFixed(4)}" cy="${hole1.y.toFixed(4)}" r="${MEMBER_HOLE_RADIUS_IN.toFixed(4)}"
              fill="${isForExport ? "none" : "#ffffff"}" stroke="#ff0000" stroke-width="${strokeW}" />
      <circle cx="${hole2.x.toFixed(4)}" cy="${hole2.y.toFixed(4)}" r="${MEMBER_HOLE_RADIUS_IN.toFixed(4)}"
              fill="${isForExport ? "none" : "#ffffff"}" stroke="#ff0000" stroke-width="${strokeW}" />
      ${singleLineTextSvg(item.label, cx, cy, Math.max(.07, fontSize * .75), item.rotated)}
    `;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}in" height="${sheetH}in" viewBox="0 0 ${sheetW} ${sheetH}" class="board-preview-svg">
    <rect x="0" y="0" width="${sheetW}" height="${sheetH}" fill="${isForExport ? "none" : "#ffffff"}" stroke="#000000" stroke-width="${borderW}" />
    ${shapes}
    ${sharedLineExport ? unionMemberBoundarySVG(board, strokeW) : ""}
  </svg>`;
}

function downloadBoardSVG(board) {
  const svgText = buildBoardSVGString(board, true);
  const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `truss-board-${board.index}-${state.settings.sheetWidth}x${state.settings.sheetHeight}in.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const LayoutCache = (() => {
  let cachedKey = "";
  let cachedPacking = null;
  function get() {
    const cut = buildAllCutParts();
    const { boardCount, sheetWidth, sheetHeight, layoutMode, partSpacing } = state.settings;
    const spacing = layoutMode === "shared-line" ? 0 : partSpacing;
    const key = JSON.stringify([boardCount, sheetWidth, sheetHeight, spacing, layoutMode, cut.parts]);
    if (key !== cachedKey) {
      cachedPacking = cut.parts.length
        ? packPartsOnBoards(cut.parts, boardCount, spacing)
        : { boards: [], unplaced: [], oversized: [] };
      cachedKey = key;
    }
    return { ...cut, ...cachedPacking };
  }
  return Object.freeze({ get });
})();

let previewTimer = null;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, 300);
}
function renderPreview() {
  const box = document.getElementById("previewBoards");
  const note = document.getElementById("previewNote");
  if (box.closest(".collapsed")) return;
  const { parts, boards, unplaced, oversized } = LayoutCache.get();
  if (!parts.length) {
    box.innerHTML = "";
    note.textContent = "Add members to see the cut layout.";
    return;
  }
  const problems = [];
  if (oversized.length) problems.push(`${oversized.length} piece(s) too large for a ${state.settings.sheetWidth}" × ${state.settings.sheetHeight}" board.`);
  if (unplaced.length) problems.push(`${unplaced.length} piece(s) do not fit. Click the preview to add a board.`);
  note.textContent = problems.join(" ") || `All ${parts.length} pieces fit on ${boards.length} board(s).`;
  box.innerHTML = boards.map(b => buildBoardSVGString(b, false)).join("");
}
document.getElementById("previewBoards").addEventListener("click", () => document.getElementById("openCutLayoutBtn").click());

let layoutZoom = 1;
function applyLayoutZoom() {
  const container = document.getElementById("boardsContainer");
  const label = document.getElementById("zoomLevelLabel");
  layoutZoom = Math.max(0.25, Math.min(4, layoutZoom));
  if (label) label.textContent = `${Math.round(layoutZoom * 100)}%`;
  if (!container) return;
  container.classList.toggle("zoom-active", Math.abs(layoutZoom - 1) > 0.001);
  container.querySelectorAll(".board-preview-svg").forEach(svg => {
    svg.style.width = `${340 * layoutZoom}px`;
    svg.style.height = `${340 * layoutZoom}px`;
  });
}
function setLayoutZoom(value) { layoutZoom = value; applyLayoutZoom(); }
function fitLayoutZoom() {
  const container = document.getElementById("boardsContainer");
  if (!container) return;
  const available = Math.max(170, container.clientWidth - 44);
  setLayoutZoom(Math.min(1, available / 340));
}
document.getElementById("zoomOutBtn").addEventListener("click", () => setLayoutZoom(layoutZoom / 1.25));
document.getElementById("zoomInBtn").addEventListener("click", () => setLayoutZoom(layoutZoom * 1.25));
document.getElementById("zoomResetBtn").addEventListener("click", () => setLayoutZoom(1));
document.getElementById("zoomFitBtn").addEventListener("click", fitLayoutZoom);
document.getElementById("boardsContainer").addEventListener("wheel", e => {
  if (!(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  setLayoutZoom(layoutZoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12));
}, { passive: false });

const COLLAPSE_KEY = "trussCollapsedSections";
let collapsedSections = [];
try { collapsedSections = JSON.parse(localStorage.getItem(COLLAPSE_KEY)) || []; } catch (e) {}
document.querySelectorAll(".inspector .section-title").forEach(title => {
  const section = title.parentElement, name = title.textContent.trim();
  title.tabIndex = 0;
  title.setAttribute("role", "button");
  const show = closed => {
    section.classList.toggle("collapsed", closed);
    title.setAttribute("aria-expanded", String(!closed));
  };
  show(Array.isArray(collapsedSections) && collapsedSections.includes(name));
  const toggle = () => {
    show(!section.classList.contains("collapsed"));
    const closed = [...document.querySelectorAll(".inspector .collapsed .section-title")].map(t => t.textContent.trim());
    try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(closed)); } catch (e) {}
    schedulePreview();
  };
  title.addEventListener("click", toggle);
  title.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    toggle();
  });
});

function renderCutLayoutModal() {
  schedulePreview();
  document.getElementById("boardCountLabel").textContent = state.settings.boardCount;
  document.getElementById("cutLayoutSubtitle").textContent = `${formatDistanceWithUnit(state.settings.sheetWidth)} × ${formatDistanceWithUnit(state.settings.sheetHeight)} sheets · Members, Cross-Supports, ${formatDistanceWithUnit(SPACER_OUTER_DIAM)} Spacers & Tapered Pins`;
  document.getElementById("layoutModeInput").value = state.settings.layoutMode;
  setDistanceInput(document.getElementById("partSpacingInput"), state.settings.layoutMode === "shared-line" ? 0 : state.settings.partSpacing, DISTANCE_SETTING_SPECS.partSpacing);
  document.getElementById("partSpacingInput").disabled = state.settings.layoutMode === "shared-line";
  setDistanceInput(document.getElementById("sheetWidthInput"), state.settings.sheetWidth, DISTANCE_SETTING_SPECS.sheetWidth);
  setDistanceInput(document.getElementById("sheetHeightInput"), state.settings.sheetHeight, DISTANCE_SETTING_SPECS.sheetHeight);
  const container = document.getElementById("boardsContainer");
  const { parts, jointCount, spacerCount, pinCount, boards, unplaced, oversized } = LayoutCache.get();
  if (parts.length === 0) {
    container.innerHTML = `<div class="cut-alert">Add members to your truss first to generate the cut layout.</div>`;
    return;
  }
  let alertHtml = "";
  if (oversized.length > 0) {
    const names = oversized.map(p => `${p.label} (${formatDistanceWithUnit(p.length)} total)`).join(", ");
    alertHtml += `<div class="cut-alert">Oversized piece(s) exceed the ${formatDistanceWithUnit(state.settings.sheetWidth)} × ${formatDistanceWithUnit(state.settings.sheetHeight)} board limit: <strong>${names}</strong>. Shorten members or increase the sheet size.</div>`;
  }
  if (unplaced.length > 0) {
    alertHtml += `<div class="cut-alert"><strong>${unplaced.length} piece(s)</strong> did not fit on ${state.settings.boardCount} board(s). Click <strong>+ Add Board</strong>, increase the sheet size, or adjust the layout.</div>`;
  }
  if (oversized.length === 0 && unplaced.length === 0) {
    alertHtml = `<div class="cut-alert ok">All <strong>${parts.length} pieces</strong> (${state.members.length * 2} members w/ ${formatDistanceWithUnit(MEMBER_HOLE_DIAM_IN)} holes, ${jointCount} cross-supports w/ ${formatDistanceWithUnit(CROSS_PIN_SLOT_WIDTH)} × ${formatDistanceWithUnit(CROSS_PIN_SLOT_LENGTH)} pin slots, ${spacerCount} ${formatDistanceWithUnit(SPACER_OUTER_DIAM)} spacers, ${pinCount} tapered pins) fit onto <strong>${state.settings.boardCount}</strong> ${formatDistanceWithUnit(state.settings.sheetWidth)} × ${formatDistanceWithUnit(state.settings.sheetHeight)} board(s).</div>`;
  }
  const boardsHtml = boards.map(b => `
    <div class="board-card">
      <div class="board-card-header">
        <strong>Board #${b.index} (${formatDistanceWithUnit(state.settings.sheetWidth)} × ${formatDistanceWithUnit(state.settings.sheetHeight)}) — ${b.placed.length} pieces</strong>
        <button data-export-board="${b.index}">Export SVG</button>
      </div>
      ${buildBoardSVGString(b, false)}
    </div>
  `).join("");
  container.innerHTML = alertHtml + boardsHtml;
  applyLayoutZoom();
  container.querySelectorAll("button[data-export-board]").forEach(btn => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.exportBoard) - 1;
      if (boards[idx]) downloadBoardSVG(boards[idx]);
    });
  });
}

