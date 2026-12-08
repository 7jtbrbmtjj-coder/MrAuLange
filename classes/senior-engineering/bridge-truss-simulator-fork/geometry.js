function pixelsPerInch() {
  return state.ui.baseScale * state.ui.zoom;
}
function screenToWorld(sx, sy) {
  const ppi = pixelsPerInch();
  return {
    x: state.ui.originX + sx / ppi,
    y: state.ui.originY - sy / ppi
  };
}
function worldToScreen(wx, wy) {
  const ppi = pixelsPerInch();
  return {
    x: (wx - state.ui.originX) * ppi,
    y: (state.ui.originY - wy) * ppi
  };
}
function snapValue(val) {
  if (!state.settings.snap) return val;
  const g = state.settings.gridSize;
  return Math.round(val / g) * g;
}
function snapPoint(pt) {
  return { x: snapValue(pt.x), y: snapValue(pt.y) };
}
function getNodeById(id) {
  return state.nodes.find(n => n.id === id) || null;
}
function getMemberById(id) {
  return state.members.find(m => m.id === id) || null;
}
function memberLength(m) {
  const a = getNodeById(m.a);
  const b = getNodeById(m.b);
  if (!a || !b) return 0;
  return Math.hypot(b.x - a.x, b.y - a.y);
}

const MIN_BODY_WIDTH = 0.125, MAX_BODY_WIDTH = 4, MIN_END_DIAMETER = 0.5, MAX_END_DIAMETER = 3;
function memberShape(m) {
  const body = m.bodyWidth;
  const endDiameter = Math.max(m.endDiameter, body, MIN_END_DIAMETER);
  const end = endDiameter / 2;
  const fillet = m.filletR ?? 0;
  return { end, endDiameter, body, fillet, custom: Math.abs(endDiameter - body) > 1e-6 };
}
function memberProfile(m, L) {
  const { end, body, fillet } = memberShape(m);
  const hb = body / 2, half = L / 2, N = 32;
  const step = end - hb;
  const meet = Math.sqrt(Math.max(0, end * end - hb * hb));
  const necked = step > 1e-6 && meet < half;
  const r = necked ? Math.min(fillet, (half * half - meet * meet) / (2 * step)) : 0;
  const cx = Math.sqrt(Math.max(0, (end + r) ** 2 - (hb + r) ** 2));
  const phi = Math.atan2(hb + r, cx);
  const angles = Array.from({ length: N + 1 }, (_, k) => Math.PI - (Math.PI - phi) * k / N);
  if (phi < Math.PI / 2) angles.push(Math.PI / 2);
  angles.sort((a, b) => b - a);
  let left = angles.map(t => [end * Math.cos(t), end * Math.sin(t)]);
  if (r > 0) {
    for (let k = 1; k <= N; k++) {
      const t = phi + (Math.PI / 2 - phi) * k / N;
      left.push([cx - r * Math.cos(t), hb + r - r * Math.sin(t)]);
    }
  }
  if (left[left.length - 1][0] > half) {
    left = left.filter(p => p[0] < half);
    left.push([half, Math.sqrt(Math.max(0, end * end - half * half))]);
  }
  const right = left.map(([x, h]) => [L - x, h]).reverse();
  return { points: [...left, ...right], necked, filletUsed: r };
}
function memberOutline(profile) {
  return [...profile, ...profile.map(([x, h]) => [x, -h]).reverse()];
}
function pointSegDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy);
}
function segSegDist(a, b, c, d) {
  const side = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
}
function computeJointAssembly() {
  const items = state.members
    .map(m => ({ m, a: getNodeById(m.a), b: getNodeById(m.b) }))
    .filter(i => i.a && i.b)
    .sort((p, q) => memberLength(q.m) - memberLength(p.m));
  const done = [];
  for (const i of items) {
    const used = new Set(done
      .filter(j => segSegDist(i.a, i.b, j.a, j.b) < memberShape(i.m).end + memberShape(j.m).end - 1e-6)
      .map(j => j.layer));
    i.layer = 0;
    while (used.has(i.layer)) i.layer++;
    done.push(i);
  }
  const t = state.settings.useTestData ? SHEET_THICKNESS : Math.max(0.01, Number(state.settings.thickness) || SHEET_THICKNESS);
  const gap = Math.max(0.5, Number(state.settings.sideGap) || 2);
  const joints = state.nodes
    .map(n => {
      const layers = items.filter(i => i.m.a === n.id || i.m.b === n.id).map(i => i.layer);
      if (!layers.length) return null;
      const top = Math.max(...layers);
      const shoulderSpan = gap;
      const tenonEachSide = (top + 1) * t + CROSS_END_EXTENSION;
      const totalLength = shoulderSpan + 2 * tenonEachSide;
      const spacerCount = 2 * (top + 1 - new Set(layers).size);
      return { n, layers, top, shoulderSpan, tenonEachSide, totalLength, spacerCount };
    })
    .filter(Boolean);
  const clashes = [];
  for (const { n } of joints) {
    for (const i of items) {
      if (i.m.a !== n.id && i.m.b !== n.id && pointSegDist(n, i.a, i.b) < memberShape(i.m).end + MEMBER_HOLE_RADIUS_IN) {
        clashes.push(`${i.m.id} is in the way of the cross-support at ${n.id}`);
      }
    }
  }
  return { items, joints, clashes };
}
function assignNodeSupport(targetNode, newSupport) {
  if (!targetNode) return;
  if (newSupport === "none") {
    targetNode.support = "none";
    return;
  }
  if (newSupport === "pin") {
    const existingPin = state.nodes.find(n => n.id !== targetNode.id && n.support === "pin");
    const existingRoller = state.nodes.find(n => n.id !== targetNode.id && n.support === "roller");
    if (existingPin) {
      existingPin.support = existingRoller ? "none" : "roller";
    }
    targetNode.support = "pin";
    return;
  }
  if (newSupport === "roller") {
    const existingRoller = state.nodes.find(n => n.id !== targetNode.id && n.support === "roller");
    if (existingRoller) {
      existingRoller.support = "none";
    }
    targetNode.support = "roller";
  }
}
function findNodeAtScreen(sx, sy, radiusPx = 11) {
  for (let i = state.nodes.length - 1; i >= 0; i--) {
    const n = state.nodes[i];
    const sp = worldToScreen(n.x, n.y);
    if (Math.hypot(sp.x - sx, sp.y - sy) <= radiusPx) return n;
  }
  return null;
}
function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
function findLoadAtScreen(sx, sy, tolPx = 10) {
  const mult = state.settings.loadMultiplier;
  for (let i = state.nodes.length - 1; i >= 0; i--) {
    const n = state.nodes[i];
    const fx = (n.fx || 0) * mult;
    const fy = (n.fy || 0) * mult;
    if (Math.hypot(fx, fy) < 1e-6) continue;
    const start = worldToScreen(n.x, n.y);
    const angle = Math.atan2(-fy, fx);
    const endX = start.x + Math.cos(angle) * 36;
    const endY = start.y + Math.sin(angle) * 36;
    if (distToSegment(sx, sy, start.x, start.y, endX, endY) <= tolPx) return n;
  }
  return null;
}
function findMemberAtScreen(sx, sy, tolPx = 8) {
  for (let i = state.members.length - 1; i >= 0; i--) {
    const m = state.members[i];
    const a = getNodeById(m.a);
    const b = getNodeById(m.b);
    if (!a || !b) continue;
    const sa = worldToScreen(a.x, a.y);
    const sb = worldToScreen(b.x, b.y);
    if (distToSegment(sx, sy, sa.x, sa.y, sb.x, sb.y) <= tolPx) return m;
  }
  return null;
}
function addNode(x, y) {
  const pt = snapPoint({ x, y });
  const node = {
    id: "N" + state.nextNodeNum++,
    x: Number(pt.x.toFixed(4)),
    y: Number(pt.y.toFixed(4)),
    support: "none",
    fx: 0,
    fy: 0,
    rx: 0,
    ry: 0,
    ux: 0,
    uy: 0
  };
  state.nodes.push(node);
  state.ui.selectedNodeId = node.id;
  state.ui.selectedMemberId = null;
  solveAndUpdate();
  return node;
}
function addMember(nodeAId, nodeBId) {
  if (!nodeAId || !nodeBId || nodeAId === nodeBId) return null;
  const duplicate = state.members.some(
    m => (m.a === nodeAId && m.b === nodeBId) || (m.a === nodeBId && m.b === nodeAId)
  );
  if (duplicate) return null;
  const member = {
    id: "M" + state.nextMemberNum++,
    a: nodeAId,
    b: nodeBId,
    bodyWidth: Math.max(MIN_BODY_WIDTH, Number(state.settings.defaultWidth) || 0.5),
    endDiameter: Math.max(MIN_END_DIAMETER, Number(state.settings.defaultWidth) || 0.5),
    tensileN: Number(state.settings.defaultTensileN) || 500,
    compressiveN: Number(state.settings.defaultCompressiveN) || 300,
    forceN: 0,
    state: "zero",
    pctCap: 0,
    failed: false,
    noData: false,
    canHoldSingleN: null,
    holeCapacityN: null,
    holeCapacityStatus: null,
    bodyTensionCapacityN: null,
    bodyTensionCapacityStatus: null,
    weakPoint: ""
  };
  state.members.push(member);
  state.ui.selectedMemberId = member.id;
  state.ui.selectedNodeId = null;
  solveAndUpdate();
  return member;
}
function deleteNode(nodeId) {
  state.nodes = state.nodes.filter(n => n.id !== nodeId);
  state.members = state.members.filter(m => m.a !== nodeId && m.b !== nodeId);
  if (state.ui.selectedNodeId === nodeId) state.ui.selectedNodeId = null;
  if (state.ui.memberStartNodeId === nodeId) state.ui.memberStartNodeId = null;
  solveAndUpdate();
}
function deleteMember(memberId) {
  state.members = state.members.filter(m => m.id !== memberId);
  if (state.ui.selectedMemberId === memberId) state.ui.selectedMemberId = null;
  solveAndUpdate();
}

