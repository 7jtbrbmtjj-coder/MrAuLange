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
      width: crossCenterWidthIn(),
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
      length: spacerOuterDiameterIn(),
      width: spacerOuterDiameterIn()
    });
  }
  parts.sort((a, b) => Math.max(b.length, b.width) - Math.max(a.length, a.width));
  return { parts, jointCount: joints.length, spacerCount: totalSpacers, pinCount: joints.length * 2 };
}

const IN2_TO_CM2 = 6.4516;
function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}
// Net material area (in²) of every cut part: outline minus holes and slots. Ignores kerf.
function totalPartAreaIn2(parts) {
  const holeA = Math.PI * memberHoleRadiusIn() ** 2;
  const slotA = CROSS_PIN_SLOT_LENGTH * CROSS_PIN_SLOT_WIDTH - (4 - Math.PI) * CROSS_PIN_SLOT_R ** 2;
  let area = 0;
  for (const p of parts) {
    area += polygonArea(partOutlinePoints(p, false));
    if (p.kind === "member") area -= 2 * holeA;
    else if (p.kind === "spacer") area -= holeA;
    else if (p.kind === "cross") area -= 2 * slotA;
  }
  return area;
}
function estimateBridgeWeightGrams(parts) {
  return totalPartAreaIn2(parts) * IN2_TO_CM2 * (Number(state.settings.gramsPerCm2) || 0);
}

function packPartsOnBoards(parts, boardCount, spacing) {
  const SHEET_W = Math.max(1, Number(state.settings.sheetWidth) || DEFAULT_SHEET_WIDTH_IN);
  const SHEET_H = Math.max(1, Number(state.settings.sheetHeight) || DEFAULT_SHEET_HEIGHT_IN);
  const kerfOffset = Math.min(DISTANCE_SETTING_SPECS.kerfOffset.max, Math.max(0, Number(state.settings.kerfOffset) || 0));
  const EPS = 1e-6;
  const packParts = parts.map(part => {
    const rotations = part.kind === "spacer" ? [false] : [false, true];
    const packOrientations = rotations.map(rotated => ({
      rotated,
      ...packingGeometry(part, rotated, kerfOffset)
    }));
    return { ...part, kerfOffset, packOrientations };
  });
  const fits = p => p.packOrientations.some(({ w, h }) =>
    (w <= SHEET_W + EPS && h <= SHEET_H + EPS));
  const oversized = packParts.filter(p => !fits(p));
  const usable = packParts.filter(fits);
  const orders = [
    (a, b) => b.length - a.length || b.width - a.width,
    (a, b) => b.length * b.width - a.length * a.width,
    (a, b) => b.width - a.width || b.length - a.length
  ];
  let best = null;
  for (const order of orders) {
    const result = packOnce([...usable].sort(order), boardCount, spacing, SHEET_W, SHEET_H);
    const score = [
      result.unplaced.length,
      result.boards.filter(b => b.placed.length).length,
      result.unplaced.reduce((sum, p) => sum + p.length * p.width, 0)
    ];
    if (!best || isLower(score, best.score)) best = { ...result, score };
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
function placedOccupancyBoxes(item) {
  if (item.packBoxes) {
    return item.packBoxes.map(b => ({
      x: item.packX + b.x, y: item.packY + b.y, w: b.w, h: b.h
    }));
  }
  return localOccupancyBoxes(item, item.rotated).map(b => ({
    x: item.x + b.x, y: item.y + b.y, w: b.w, h: b.h
  }));
}
function boxesConflict(a, b, spacing) {
  const half = spacing / 2;
  return a.x - half < b.x + b.w + half - 1e-6 &&
         a.x + a.w + half > b.x - half + 1e-6 &&
         a.y - half < b.y + b.h + half - 1e-6 &&
         a.y + a.h + half > b.y - half + 1e-6;
}
function packOnce(parts, boardCount, spacing, SHEET_W, SHEET_H) {
  const EPS = 1e-6;
  const boards = Array.from({ length: boardCount }, (_, idx) => ({ index: idx + 1, placed: [] }));
  // Per-board working data, updated only when a part lands on that board.
  const states = boards.map(board => ({
    board,
    occupied: [],
    xSet: new Set([0]),
    ySet: new Set([0]),
    xs: [0],
    ys: [0],
    right: 0,
    bottom: 0
  }));
  const unplaced = [];
  const ascending = (a, b) => a - b;

  function addToState(s, item) {
    for (const b of placedOccupancyBoxes(item)) {
      s.occupied.push(b);
      s.xSet.add(Math.max(0, b.x + b.w + spacing));
      s.ySet.add(Math.max(0, b.y + b.h + spacing));
      s.xSet.add(Math.max(0, b.x - spacing));
      s.ySet.add(Math.max(0, b.y - spacing));
      s.right = Math.max(s.right, b.x + b.w);
      s.bottom = Math.max(s.bottom, b.y + b.h);
    }
    s.xs = [...s.xSet].sort(ascending);
    s.ys = [...s.ySet].sort(ascending);
  }

  for (const p of parts) {
    let best = null;
    const shapes = p.packOrientations.map(orientation => ({
      ...orientation,
      local: orientation.boxes
    }));
    for (const s of states) {
      const { occupied, xs, ys } = s;
      for (const { rotated, w, h, minX, minY, local } of shapes) {
        for (const x of xs) for (const y of ys) {
          if (x + w > SHEET_W + EPS || y + h > SHEET_H + EPS) continue;
          const clash = local.some(l => {
            const a = { x: x + l.x, y: y + l.y, w: l.w, h: l.h };
            return occupied.some(b => boxesConflict(a, b, spacing));
          });
          if (clash) continue;
          const score = [Math.max(y + h, s.bottom), Math.max(x + w, s.right), y, x];
          if (!best || isLower(score, best.score)) best = { state: s, x, y, w, h, minX, minY, rotated, local, score };
        }
      }
      if (best) break;
    }
    if (!best) { unplaced.push(p); continue; }
    const item = {
      ...p,
      x: best.x - best.minX,
      y: best.y - best.minY,
      w: best.rotated ? p.width : p.length,
      h: best.rotated ? p.length : p.width,
      packX: best.x,
      packY: best.y,
      packBoxes: best.local,
      rotated: best.rotated
    };
    best.state.board.placed.push(item);
    addToState(best.state, item);
  }
  return { boards, unplaced };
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
  const step = (crossCenterWidthIn() - crossTenonWidthIn()) / 2;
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
  const step = (crossCenterWidthIn() - crossTenonWidthIn()) / 2;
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
function polygonBounds(points) {
  return points.reduce((bounds, [x, y]) => ({
    minX: Math.min(bounds.minX, x),
    minY: Math.min(bounds.minY, y),
    maxX: Math.max(bounds.maxX, x),
    maxY: Math.max(bounds.maxY, y)
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
}
function offsetPolygon(points, distance) {
  if (Math.abs(distance) < 1e-12 || points.length < 3) return points;
  const area = points.reduce((sum, p, i) => {
    const next = points[(i + 1) % points.length];
    return sum + p[0] * next[1] - next[0] * p[1];
  }, 0) / 2;
  if (Math.abs(area) < 1e-10) return points;
  const direction = area > 0 ? 1 : -1;
  const result = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[(i + points.length - 1) % points.length];
    const curr = points[i];
    const next = points[(i + 1) % points.length];
    const pEdge = [curr[0] - prev[0], curr[1] - prev[1]];
    const nEdge = [next[0] - curr[0], next[1] - curr[1]];
    const pLength = Math.hypot(...pEdge), nLength = Math.hypot(...nEdge);
    if (pLength < 1e-10 || nLength < 1e-10) continue;
    const pNormal = [direction * pEdge[1] / pLength, -direction * pEdge[0] / pLength];
    const nNormal = [direction * nEdge[1] / nLength, -direction * nEdge[0] / nLength];
    const p = [curr[0] + pNormal[0] * distance, curr[1] + pNormal[1] * distance];
    const q = [curr[0] + nNormal[0] * distance, curr[1] + nNormal[1] * distance];
    const denominator = cross2(pEdge[0], pEdge[1], nEdge[0], nEdge[1]);
    if (Math.abs(denominator) < 1e-10) {
      result.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
      continue;
    }
    const t = cross2(q[0] - p[0], q[1] - p[1], nEdge[0], nEdge[1]) / denominator;
    result.push([p[0] + t * pEdge[0], p[1] + t * pEdge[1]]);
  }
  return result.length >= 3 ? result : points;
}
function partOutlinePoints(part, rotated) {
  const item = {
    ...part,
    x: 0,
    y: 0,
    w: rotated ? part.width : part.length,
    h: rotated ? part.length : part.width,
    rotated
  };
  if (part.kind === "member" || (part.kind === "test" && part.profile)) return memberPolygonPoints(item);
  if (part.kind === "cross") return crossPolygonPoints(item);
  if (part.kind === "pin") return pinPolygonPoints(item);
  if (part.kind === "spacer") return circlePolygonPoints(item.w / 2, item.h / 2, item.w / 2);
  if (part.kind === "test") return testRoundedRectPoints(item);
  return [[0, 0], [item.w, 0], [item.w, item.h], [0, item.h]];
}
function packingGeometry(part, rotated, kerfOffset) {
  const frameW = rotated ? part.width : part.length;
  const frameH = rotated ? part.length : part.width;
  const outline = offsetPolygon(partOutlinePoints(part, rotated), kerfOffset);
  const shapeBounds = polygonBounds(outline);
  const minX = Math.min(-kerfOffset, shapeBounds.minX);
  const minY = Math.min(-kerfOffset, shapeBounds.minY);
  const maxX = Math.max(frameW + kerfOffset, shapeBounds.maxX);
  const maxY = Math.max(frameH + kerfOffset, shapeBounds.maxY);
  const leftPad = -minX, topPad = -minY;
  const rightPad = maxX - frameW, bottomPad = maxY - frameH;
  const boxes = localOccupancyBoxes(part, rotated).map(box => ({
    x: box.x,
    y: box.y,
    w: box.w + leftPad + rightPad,
    h: box.h + topPad + bottomPad
  }));
  return { minX, minY, w: maxX - minX, h: maxY - minY, boxes };
}
function polygonPath(points) {
  if (points.length < 3) return "";
  return `M ${points.map(([x, y]) => `${x.toFixed(5)} ${y.toFixed(5)}`).join(" L ")} Z`;
}
function itemOutlinePoints(item) {
  if (item.kind === "test" && !item.profile) return testRoundedRectPoints(item);
  if (item.kind === "cross") return crossPolygonPoints(item);
  if (item.kind === "pin") return pinPolygonPoints(item);
  if (item.kind === "spacer") return circlePolygonPoints(item.x + item.w / 2, item.y + item.h / 2, item.w / 2);
  return memberPolygonPoints(item);
}
function itemOutlinePath(item, distance = 0) {
  if (distance > 0) return polygonPath(offsetPolygon(itemOutlinePoints(item), distance));
  if (item.kind === "member" && !item.profile) return buildCapsulePath(item.x, item.y, item.w, item.h);
  if (item.kind === "cross") return buildCrossSupportPath(item.x, item.y, item.w, item.h, item.tenonEachSide);
  if (item.kind === "pin") return buildTaperPinPath(item.x, item.y, item.w, item.h, item.rotated);
  return polygonPath(itemOutlinePoints(item));
}
function outerCutMarkup(item, kerfOffset, isForExport, sharedLineMode, fill, strokeW) {
  const nominalPath = itemOutlinePath(item);
  const cutPath = itemOutlinePath(item, kerfOffset);
  if (sharedLineMode) {
    return isForExport ? "" : `<path d="${nominalPath}" fill="${fill}" stroke="none" />`;
  }
  if (isForExport) return `<path d="${cutPath}" fill="none" stroke="#ff0000" stroke-width="${strokeW}" />`;
  if (kerfOffset > 0) {
    return `<path d="${nominalPath}" fill="${fill}" stroke="none" /><path d="${cutPath}" fill="none" stroke="#ff0000" stroke-width="${strokeW}" />`;
  }
  return `<path d="${nominalPath}" fill="${fill}" stroke="#ff0000" stroke-width="${strokeW}" />`;
}
function circularCutMarkup(cx, cy, radius, kerfOffset, isForExport, fill) {
  const cutRadius = radius - kerfOffset;
  const nominalFill = isForExport ? "" : `<circle cx="${cx.toFixed(5)}" cy="${cy.toFixed(5)}" r="${radius.toFixed(5)}" fill="${fill}" stroke="none" />`;
  if (cutRadius <= 0) return nominalFill;
  return `${nominalFill}<circle cx="${cx.toFixed(5)}" cy="${cy.toFixed(5)}" r="${cutRadius.toFixed(5)}" fill="none" stroke="#ff0000" stroke-width="${isForExport ? "0.008" : "0.025"}" />`;
}
function circularOuterMarkup(cx, cy, radius, kerfOffset, isForExport, sharedLineMode, fill, strokeW) {
  const nominalFill = isForExport ? "" : `<circle cx="${cx.toFixed(5)}" cy="${cy.toFixed(5)}" r="${radius.toFixed(5)}" fill="${fill}" stroke="none" />`;
  if (sharedLineMode) return nominalFill;
  const cutRadius = radius + kerfOffset;
  if (isForExport) return `<circle cx="${cx.toFixed(5)}" cy="${cy.toFixed(5)}" r="${cutRadius.toFixed(5)}" fill="none" stroke="#ff0000" stroke-width="${strokeW}" />`;
  if (kerfOffset > 0) return `${nominalFill}<circle cx="${cx.toFixed(5)}" cy="${cy.toFixed(5)}" r="${cutRadius.toFixed(5)}" fill="none" stroke="#ff0000" stroke-width="${strokeW}" />`;
  return `<circle cx="${cx.toFixed(5)}" cy="${cy.toFixed(5)}" r="${radius.toFixed(5)}" fill="${fill}" stroke="#ff0000" stroke-width="${strokeW}" />`;
}
function roundedRectCutMarkup(x, y, w, h, radius, kerfOffset, isForExport, fill) {
  const insetW = w - 2 * kerfOffset, insetH = h - 2 * kerfOffset;
  const nominalFill = isForExport ? "" : `<rect x="${x.toFixed(5)}" y="${y.toFixed(5)}" width="${w.toFixed(5)}" height="${h.toFixed(5)}" rx="${radius.toFixed(5)}" fill="${fill}" stroke="none" />`;
  if (insetW <= 0 || insetH <= 0) return nominalFill;
  return `${nominalFill}<rect x="${(x + kerfOffset).toFixed(5)}" y="${(y + kerfOffset).toFixed(5)}" width="${insetW.toFixed(5)}" height="${insetH.toFixed(5)}" rx="${Math.max(0, radius - kerfOffset).toFixed(5)}" fill="none" stroke="#ff0000" stroke-width="${isForExport ? "0.008" : "0.025"}" />`;
}
function testRoundedRectPoints(item) {
  if (item.testType === "compression") {
    return [
      [item.x, item.y],
      [item.x + item.w, item.y],
      [item.x + item.w, item.y + item.h],
      [item.x, item.y + item.h]
    ];
  }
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
function unionMemberBoundarySVG(board, strokeW) {
  const polygons = board.placed
    .filter(item => ["member", "test", "cross", "pin", "spacer"].includes(item.kind))
    .map(item => offsetPolygon(itemOutlinePoints(item), item.kerfOffset || 0));
  if (!polygons.length) return "";
  const edges = [];
  polygons.forEach((poly, polygonIndex) => {
    for (let i = 0; i < poly.length; i++) edges.push({ a: poly[i], b: poly[(i + 1) % poly.length], polygonIndex });
  });
  const pieces = [], snap = n => Math.round(n * 100000) / 100000;
  for (let ei = 0; ei < edges.length; ei++) {
    const edge = edges[ei], ts = [0, 1];
    for (let ej = 0; ej < edges.length; ej++) {
      if (ei === ej) continue;
      addSplitParameters(edge.a, edge.b, edges[ej].a, edges[ej].b, ts);
    }
    ts.sort((a, b) => a - b);
    const uniq = ts.filter((t, i) => !i || t - ts[i - 1] > 1e-8);
    for (let k = 0; k < uniq.length - 1; k++) {
      const t0 = uniq[k], t1 = uniq[k + 1];
      if (t1 - t0 < 1e-8) continue;
      const p = [edge.a[0] + (edge.b[0] - edge.a[0]) * t0, edge.a[1] + (edge.b[1] - edge.a[1]) * t0];
      const q = [edge.a[0] + (edge.b[0] - edge.a[0]) * t1, edge.a[1] + (edge.b[1] - edge.a[1]) * t1];
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const hidden = polygons.some((poly, pi) => pi !== edge.polygonIndex && pointInPolygon(mid, poly) === 1);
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
  if(item.testType==='kerf') return '';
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
  const borderW = "0.04";
  const sheetBorder = isForExport ? "" : `<rect x="0" y="0" width="${sheetW}" height="${sheetH}" fill="#ffffff" stroke="#000000" stroke-width="${borderW}" />`;
  const sharedLineMode = state.settings.layoutMode === "shared-line";
  const shapes = board.placed.map(item => {
    const kerfOffset = item.kerfOffset || 0;
    const cx = item.x + item.w / 2;
    const cy = item.y + item.h / 2;
    if (item.kind === "test") {
      const fill = "#ede9fe";
      const outline = outerCutMarkup(item, kerfOffset, isForExport, sharedLineMode, fill, strokeW);
      let holes = "";
      if (item.testType === "hole") {
        const hx = item.rotated ? cx : item.x + item.holeOffset;
        const hy = item.rotated ? item.y + item.holeOffset : cy;
        holes = circularCutMarkup(hx, hy, memberHoleRadiusIn(), kerfOffset, isForExport, "#fff");
      }
      return `${outline}${holes}${testLabelSvg(item, cx, cy)}`;
    }
    if (item.kind === "spacer") {
      return `${circularOuterMarkup(cx, cy, spacerOuterRadiusIn(), kerfOffset, isForExport, sharedLineMode, "#f1f5f9", strokeW)}
        ${circularCutMarkup(cx, cy, memberHoleRadiusIn(), kerfOffset, isForExport, "#ffffff")}`;
    }
    if (item.kind === "pin") {
      return outerCutMarkup(item, kerfOffset, isForExport, sharedLineMode, "#fef3c7", strokeW);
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
      const slots = !item.rotated
        ? [h1, h2].map(h => roundedRectCutMarkup(
          h.x - CROSS_PIN_SLOT_LENGTH / 2, h.y - CROSS_PIN_SLOT_WIDTH / 2,
          CROSS_PIN_SLOT_LENGTH, CROSS_PIN_SLOT_WIDTH, CROSS_PIN_SLOT_R,
          kerfOffset, isForExport, "#ffffff"
        )).join("")
        : [h1, h2].map(h => roundedRectCutMarkup(
          h.x - CROSS_PIN_SLOT_WIDTH / 2, h.y - CROSS_PIN_SLOT_LENGTH / 2,
          CROSS_PIN_SLOT_WIDTH, CROSS_PIN_SLOT_LENGTH, CROSS_PIN_SLOT_R,
          kerfOffset, isForExport, "#ffffff"
        )).join("");
      return `${outerCutMarkup(item, kerfOffset, isForExport, sharedLineMode, "#dcfce7", strokeW)}
        ${slots}${singleLineTextSvg(item.label, cx, cy, 0.09, item.rotated)}`;
    }
    const ext = item.endExtension;
    const hole1 = !item.rotated
      ? { x: item.x + ext, y: cy }
      : { x: cx, y: item.y + ext };
    const hole2 = !item.rotated
      ? { x: item.x + item.w - ext, y: cy }
      : { x: cx, y: item.y + item.h - ext };
    const fontSize = Math.min(0.20, Math.max(0.09, Math.min(item.w, item.h, item.bodyWidth) * 0.45));
    const outline = outerCutMarkup(item, kerfOffset, isForExport, sharedLineMode, "#e0f2fe", strokeW);
    return `${outline}
      ${circularCutMarkup(hole1.x, hole1.y, memberHoleRadiusIn(), kerfOffset, isForExport, "#ffffff")}
      ${circularCutMarkup(hole2.x, hole2.y, memberHoleRadiusIn(), kerfOffset, isForExport, "#ffffff")}
      ${singleLineTextSvg(item.label, cx, cy, Math.max(.07, fontSize * .75), item.rotated)}`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}in" height="${sheetH}in" viewBox="0 0 ${sheetW} ${sheetH}" class="board-preview-svg">
    ${sheetBorder}
    ${shapes}
    ${sharedLineMode ? unionMemberBoundarySVG(board, strokeW) : ""}
  </svg>`;
}

function setKerfCalibrationOutputOffset(boards) {
  const calibrationPart = boards.flatMap(board => board.placed).find(item => item.testType === "kerf");
  window.__kerfCalibrationCutOffset = calibrationPart?.kerfOffset ?? null;
  window.__kerfCalibrationSideIn = calibrationPart?.length ?? null;
}

function downloadBoardSVG(board) {
  setKerfCalibrationOutputOffset([board]);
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
  let modelRevision = 0;
  let cachedKey = "";
  let cachedParts = null;
  let cachedPacking = null;
  function invalidate() { modelRevision += 1; cachedKey = ""; cachedParts = null; cachedPacking = null; }
  function key() {
    const spacing = state.settings.layoutMode === "shared-line" ? 0 : state.settings.partSpacing;
    return [modelRevision, state.settings.boardCount, state.settings.sheetWidth, state.settings.sheetHeight, spacing, state.settings.layoutMode, state.settings.kerfOffset].join("|");
  }
  function get() {
    const cut = buildAllCutParts();
    const nextKey = JSON.stringify([key(), cut.isTestLayout, cut.parts]);
    if (nextKey !== cachedKey) {
      cachedParts = cut;
      cachedPacking = cachedParts.parts.length
        ? packPartsOnBoards(cachedParts.parts, state.settings.boardCount, state.settings.layoutMode === "shared-line" ? 0 : state.settings.partSpacing)
        : { boards: [], unplaced: [], oversized: [] };
      cachedKey = nextKey;
    }
    return { ...cachedParts, ...cachedPacking };
  }
  return Object.freeze({ get, invalidate });
})();

window.LayoutCache = LayoutCache;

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
  const kerfSubtitle = state.settings.kerfOffset > 0
    ? ` · ${formatKerfOffsetWithUnit(state.settings.kerfOffset)} kerf offset per side`
    : "";
  document.getElementById("cutLayoutSubtitle").textContent = `${formatDistanceWithUnit(state.settings.sheetWidth)} × ${formatDistanceWithUnit(state.settings.sheetHeight)} sheets · Members, Cross-Supports, ${formatDistanceWithUnit(spacerOuterDiameterIn())} Spacers & Tapered Pins${kerfSubtitle}`;
  document.getElementById("layoutModeInput").value = state.settings.layoutMode;
  const gramsInput = document.getElementById("gramsPerCm2Input");
  if (document.activeElement !== gramsInput) gramsInput.value = state.settings.gramsPerCm2 || "";
  setDistanceInput(document.getElementById("partSpacingInput"), state.settings.layoutMode === "shared-line" ? 0 : state.settings.partSpacing, DISTANCE_SETTING_SPECS.partSpacing);
  document.getElementById("partSpacingInput").disabled = state.settings.layoutMode === "shared-line";
  setDistanceInput(document.getElementById("sheetWidthInput"), state.settings.sheetWidth, DISTANCE_SETTING_SPECS.sheetWidth);
  setDistanceInput(document.getElementById("sheetHeightInput"), state.settings.sheetHeight, DISTANCE_SETTING_SPECS.sheetHeight);
  setKerfOffsetInput(document.getElementById("kerfOffsetInput"), state.settings.kerfOffset, DISTANCE_SETTING_SPECS.kerfOffset);
  const container = document.getElementById("boardsContainer");
  const { parts, jointCount, spacerCount, pinCount, boards, unplaced, oversized, isTestLayout } = LayoutCache.get();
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
    const pieceSummary = isTestLayout
      ? `${parts.length} test pieces`
      : `${parts.length} pieces (${state.members.length * 2} members w/ ${formatDistanceWithUnit(memberHoleDiameterIn())} holes, ${jointCount} cross-supports w/ ${formatDistanceWithUnit(crossCenterWidthIn())} centers, ${formatDistanceWithUnit(crossTenonWidthIn())} tenons, ${formatDistanceWithUnit(CROSS_PIN_SLOT_WIDTH)} × ${formatDistanceWithUnit(CROSS_PIN_SLOT_LENGTH)} pin slots, ${spacerCount} ${formatDistanceWithUnit(spacerOuterDiameterIn())} spacers, ${pinCount} tapered pins)`;
    alertHtml = `<div class="cut-alert ok">All <strong>${pieceSummary}</strong> fit onto <strong>${state.settings.boardCount}</strong> ${formatDistanceWithUnit(state.settings.sheetWidth)} × ${formatDistanceWithUnit(state.settings.sheetHeight)} board(s).</div>`;
  }
  if (!isTestLayout) {
    alertHtml += state.settings.gramsPerCm2 > 0
      ? `<div class="cut-alert ok">Estimated bridge weight: <strong>${estimateBridgeWeightGrams(parts).toFixed(1)} g</strong> (all ${parts.length} pieces, kerf not subtracted)</div>`
      : `<div class="cut-alert">Enter the material's g/cm² to see an estimated bridge weight.</div>`;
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
