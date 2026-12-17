function getMemberColor(m, isSelected) {
  if (!state.solver.valid || m.state === "zero") {
    return isSelected ? "#38bdf8" : "#94a3b8";
  }
  if (m.noData) {
    return m.state === "tension" ? "#2563eb" : "#16a34a";
  }
  const ratio = Math.max(0, Math.min(1, m.pctCap / 100));
  const sat = Math.round(25 + ratio * 75);
  if (m.state === "tension") {
    const light = Math.round(82 - ratio * 40);
    return `hsl(214, ${sat}%, ${light}%)`;
  } else {
    const light = Math.round(82 - ratio * 42);
    return `hsl(142, ${sat}%, ${light}%)`;
  }
}

function drawSupportSymbol(ctx, sx, sy, type) {
  ctx.save();
  ctx.strokeStyle = "#facc15";
  ctx.fillStyle = "rgba(250, 204, 21, 0.22)";
  ctx.lineWidth = 2;
  const size = 12;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx - size, sy + size * 1.4);
  ctx.lineTo(sx + size, sy + size * 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (type === "roller") {
    ctx.beginPath();
    ctx.moveTo(sx - size - 2, sy + size * 1.4 + 4);
    ctx.lineTo(sx + size + 2, sy + size * 1.4 + 4);
    ctx.stroke();
  }
  ctx.restore();
}
function drawArrow(ctx, x1, y1, x2, y2, color, label) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 2) return;
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 8;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  if (label) {
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillText(label, x2 + 6, y2 - 4);
  }
  ctx.restore();
}
function bridgeVisualBottomScreenY() {
  let bottom = -Infinity;
  const includeBottom = y => { bottom = Math.max(bottom, y); };

  for (const node of state.nodes) {
    const screen = worldToScreen(node.x, node.y);
    includeBottom(screen.y + 7);
    if (node.support === "pin" || node.support === "roller") {
      includeBottom(screen.y + 12 * 1.4 + (node.support === "roller" ? 4 : 0));
    }

    const loadX = (node.fx || 0) * state.settings.loadMultiplier;
    const loadY = (node.fy || 0) * state.settings.loadMultiplier;
    if (Math.hypot(loadX, loadY) > 1e-6) {
      const angle = Math.atan2(-loadY, loadX);
      includeBottom(screen.y + Math.sin(angle) * 36 + 8);
    }

    if (state.solver.valid && state.settings.showReactions && node.support !== "none") {
      if (Math.abs(node.rx) > 0.05) {
        const angle = node.rx > 0 ? 0 : Math.PI;
        includeBottom(screen.y + Math.sin(angle) * 28 + 8);
      }
      if (Math.abs(node.ry) > 0.05) {
        const angle = node.ry > 0 ? -Math.PI / 2 : Math.PI / 2;
        includeBottom(screen.y + Math.sin(angle) * 28 + 8);
      }
    }

    if (state.solver.valid && state.settings.showDeflection) {
      includeBottom(worldToScreen(
        node.x + (node.ux || 0) * state.settings.deflectScale,
        node.y + (node.uy || 0) * state.settings.deflectScale
      ).y + 2);
    }
  }

  for (const member of state.members) {
    const a = getNodeById(member.a);
    const b = getNodeById(member.b);
    if (!a || !b) continue;
    const lowestY = Math.min(a.y, b.y) - memberShape(member).end;
    includeBottom(worldToScreen(0, lowestY).y + 3);
  }
  if (state.ui.tool === "member" && state.ui.memberStartNodeId) {
    const cursor = snapPoint(state.ui.cursorWorld);
    includeBottom(worldToScreen(cursor.x, cursor.y).y + 3);
  }
  return bottom;
}

function supportSpanDimensionGeometry(height) {
  const supports = state.nodes
    .filter(node => node.support === "pin" || node.support === "roller")
    .sort((a, b) => a.x - b.x);
  if (supports.length < 2) return null;
  const left = supports[0];
  const right = supports[supports.length - 1];
  const span = right.x - left.x;
  if (span <= 1e-6) return null;

  const leftScreen = worldToScreen(left.x, left.y);
  const rightScreen = worldToScreen(right.x, right.y);
  const y = bridgeVisualBottomScreenY() + 44;
  if (!Number.isFinite(y) || y > height - 12) return null;
  return { left, right, leftScreen, rightScreen, span, y };
}

function drawSupportSpanExtensionLines(ctx, height) {
  const dimension = supportSpanDimensionGeometry(height);
  if (!dimension) return;
  const { left, right, leftScreen, rightScreen, y } = dimension;
  ctx.save();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  for (const [support, screen] of [[left, leftScreen], [right, rightScreen]]) {
    const supportBottom = screen.y + 12 * 1.4 + (support.support === "roller" ? 4 : 0);
    ctx.moveTo(screen.x, y);
    ctx.lineTo(screen.x, supportBottom - 2);
  }
  ctx.stroke();
  ctx.restore();
}

function drawSupportSpanDimension(ctx, height) {
  const dimension = supportSpanDimensionGeometry(height);
  if (!dimension) return;
  const { leftScreen, rightScreen, span, y } = dimension;
  const x1 = leftScreen.x;
  const x2 = rightScreen.x;
  ctx.save();
  ctx.strokeStyle = "#38bdf8";
  ctx.fillStyle = "#38bdf8";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.moveTo(x1, y - 5);
  ctx.lineTo(x1, y + 5);
  ctx.moveTo(x2, y - 5);
  ctx.lineTo(x2, y + 5);
  ctx.moveTo(x1 + 7, y - 4);
  ctx.lineTo(x1, y);
  ctx.lineTo(x1 + 7, y + 4);
  ctx.moveTo(x2 - 7, y - 4);
  ctx.lineTo(x2, y);
  ctx.lineTo(x2 - 7, y + 4);
  ctx.stroke();

  const label = formatDistanceWithUnit(span);
  ctx.font = "600 12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  const labelWidth = ctx.measureText(label).width + 12;
  const labelX = (x1 + x2) / 2;
  const labelY = y - 5;
  ctx.fillStyle = "rgba(15, 23, 42, 0.94)";
  ctx.fillRect(labelX - labelWidth / 2, labelY - 17, labelWidth, 20);
  ctx.strokeStyle = "#38bdf8";
  ctx.strokeRect(labelX - labelWidth / 2, labelY - 17, labelWidth, 20);
  ctx.fillStyle = "#e0f2fe";
  ctx.fillText(label, labelX, labelY - 2);
  ctx.restore();
}
function draw() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = rect.width;
  const h = rect.height;
  const ppi = pixelsPerInch();
  ctx.clearRect(0, 0, w, h);
  const step = state.settings.gridSize;
  const topLeft = screenToWorld(0, 0);
  const bottomRight = screenToWorld(w, h);
  const startX = Math.floor(topLeft.x / step) * step;
  const endX = Math.ceil(bottomRight.x / step) * step;
  const startY = Math.floor(bottomRight.y / step) * step;
  const endY = Math.ceil(topLeft.y / step) * step;
  for (let x = startX; x <= endX + 1e-9; x += step) {
    const sx = worldToScreen(x, 0).x;
    const isMajor = Math.abs(Math.round(x) - x) < 1e-6;
    const isZero = Math.abs(x) < 1e-6;
    ctx.strokeStyle = isZero ? "#475569" : isMajor ? "#1e293b" : "#151f32";
    ctx.lineWidth = isZero ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
    ctx.stroke();
  }
  for (let y = startY; y <= endY + 1e-9; y += step) {
    const sy = worldToScreen(0, y).y;
    const isMajor = Math.abs(Math.round(y) - y) < 1e-6;
    const isZero = Math.abs(y) < 1e-6;
    ctx.strokeStyle = isZero ? "#475569" : isMajor ? "#1e293b" : "#151f32";
    ctx.lineWidth = isZero ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }
  drawSupportSpanExtensionLines(ctx, h);
  if (state.ui.tool === "member" && state.ui.memberStartNodeId) {
    const startNode = getNodeById(state.ui.memberStartNodeId);
    if (startNode) {
      const sa = worldToScreen(startNode.x, startNode.y);
      const snappedCursor = snapPoint(state.ui.cursorWorld);
      const sb = worldToScreen(snappedCursor.x, snappedCursor.y);
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sa.x, sa.y);
      ctx.lineTo(sb.x, sb.y);
      ctx.stroke();
      ctx.restore();
    }
  }
  if (state.solver.valid && state.settings.showDeflection) {
    const dScale = state.settings.deflectScale;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "rgba(226, 232, 240, 0.45)";
    ctx.lineWidth = 2;
    for (const m of state.members) {
      const a = getNodeById(m.a);
      const b = getNodeById(m.b);
      if (!a || !b) continue;
      const sa = worldToScreen(a.x + a.ux * dScale, a.y + a.uy * dScale);
      const sb = worldToScreen(b.x + b.ux * dScale, b.y + b.uy * dScale);
      ctx.beginPath();
      ctx.moveTo(sa.x, sa.y);
      ctx.lineTo(sb.x, sb.y);
      ctx.stroke();
    }
    ctx.restore();
  }
  const memberLabels = [];
  for (const m of state.members) {
    const a = getNodeById(m.a);
    const b = getNodeById(m.b);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = Math.hypot(dx, dy);
    const sa = worldToScreen(a.x, a.y);
    const sb = worldToScreen(b.x, b.y);
    const isSelected = state.ui.selectedMemberId === m.id;
    const lineW = 2 * memberShape(m).end * ppi;
    const outline = memberOutline(memberProfile(m, L).points);
    const ux = L ? dx / L : 1, uy = L ? dy / L : 0;
    ctx.save();
    ctx.beginPath();
    outline.forEach(([x, y], k) => {
      const p = worldToScreen(a.x + ux * x - uy * y, a.y + uy * x + ux * y);
      k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.fillStyle = getMemberColor(m, isSelected);
    ctx.fill();
    if (m.failed || isSelected || m.noData) {
      ctx.strokeStyle = m.failed ? "#ef4444" : m.noData ? "#facc15" : "#38bdf8";
      ctx.lineWidth = m.failed || isSelected ? 6 : 4;
      ctx.stroke();
    }
    ctx.restore();
    const mx = (sa.x + sb.x) / 2;
    const my = (sa.y + sb.y) / 2;
    let label = `${m.id} (${formatDistanceWithUnit(L)})`;
    if (state.solver.valid && state.settings.showForces) {
      if (m.noData) {
        label += ` | ${m.forceN.toFixed(1)} N [No data]`;
      } else {
        label += ` | ${m.forceN.toFixed(1)} N (${m.pctCap.toFixed(0)}%)`;
      }
      if (m.failed) label += " [FAIL]";
    }
    memberLabels.push(() => {
      let angle = Math.atan2(sb.y - sa.y, sb.x - sa.x);
      if (angle >= Math.PI / 2) angle -= Math.PI;
      else if (angle < -Math.PI / 2) angle += Math.PI;
      const fitLen = Math.max(0, L * ppi - 24);
      ctx.save();
      ctx.font = "11px system-ui, sans-serif";
      const fontPx = Math.min(13, 11 * fitLen / Math.max(1, ctx.measureText(label).width));
      ctx.font = `${fontPx}px system-ui, sans-serif`;
      ctx.fillStyle = m.failed ? "#fca5a5" : m.noData ? "#facc15" : "#e2e8f0";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.translate(mx, my);
      ctx.rotate(angle);
      ctx.fillText(label, 0, -(lineW / 2 + (m.failed ? 6 : 3)));
      ctx.restore();
    });
  }
  memberLabels.forEach(drawLabel => drawLabel());
  const mult = state.settings.loadMultiplier;
  for (const n of state.nodes) {
    const sp = worldToScreen(n.x, n.y);
    if (n.support === "pin" || n.support === "roller") {
      drawSupportSymbol(ctx, sp.x, sp.y, n.support);
    }
    const lx = (n.fx || 0) * mult;
    const ly = (n.fy || 0) * mult;
    if (Math.hypot(lx, ly) > 1e-6) {
      const arrowLen = 36;
      const ang = Math.atan2(-ly, lx);
      drawArrow(
        ctx,
        sp.x,
        sp.y,
        sp.x + Math.cos(ang) * arrowLen,
        sp.y + Math.sin(ang) * arrowLen,
        "#fbbf24",
        `${Math.hypot(lx, ly).toFixed(1)} N`
      );
    }
    if (state.solver.valid && state.settings.showReactions && n.support !== "none") {
      if (Math.abs(n.rx) > 0.05) {
        const ang = n.rx > 0 ? 0 : Math.PI;
        drawArrow(
          ctx,
          sp.x,
          sp.y,
          sp.x + Math.cos(ang) * 28,
          sp.y + Math.sin(ang) * 28,
          "#34d399",
          `Rx:${n.rx.toFixed(1)}N`
        );
      }
      if (Math.abs(n.ry) > 0.05) {
        const ang = n.ry > 0 ? -Math.PI / 2 : Math.PI / 2;
        drawArrow(
          ctx,
          sp.x,
          sp.y,
          sp.x + Math.cos(ang) * 28,
          sp.y + Math.sin(ang) * 28,
          "#34d399",
          `Ry:${n.ry.toFixed(1)}N`
        );
      }
    }
    const isSelected = state.ui.selectedNodeId === n.id;
    const isStart = state.ui.memberStartNodeId === n.id;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, isSelected || isStart ? 7 : 5.5, 0, Math.PI * 2);
    ctx.fillStyle = isStart ? "#facc15" : isSelected ? "#38bdf8" : "#f8fafc";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#0f172a";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = "#0f172a";
    ctx.fill();
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(n.id, sp.x + 9, sp.y - 8);
  }
  drawSupportSpanDimension(ctx, h);
  const cw = snapPoint(state.ui.cursorWorld);
  document.getElementById("hudText").textContent =
    `Coords: (${formatDistanceWithUnit(cw.x)}, ${formatDistanceWithUnit(cw.y)}) | Zoom: ${Math.round(state.ui.zoom * 100)}% | Tool: ${state.ui.tool.toUpperCase()}`;
}

function renderSolverStatus() {
  const statusEl = document.getElementById("solverStatus");
  statusEl.textContent = state.solver.message;
  renderBridgeWeightStatus();
  if (!state.solver.valid) {
    statusEl.className = "status-banner status-warn";
  } else if (state.solver.failedMembers.length > 0) {
    statusEl.className = "status-banner status-fail";
  } else if (state.solver.noDataMembers.length > 0) {
    statusEl.className = "status-banner status-warn";
  } else {
    statusEl.className = "status-banner status-ok";
  }
}

function renderBridgeWeightStatus() {
  const weightEl = document.getElementById("bridgeWeightStatus");
  if (!weightEl) return;
  const { parts, isTestLayout } = buildAllCutParts();
  if (isTestLayout || parts.length === 0) {
    weightEl.hidden = true;
    return;
  }
  const gramsPerCm2 = Number(state.settings.gramsPerCm2);
  weightEl.textContent = gramsPerCm2 > 0
    ? `Estimated weight: ${estimateBridgeWeightGrams(parts).toFixed(1)} g (kerf not subtracted)`
    : "Estimated weight: enter material g/cm² in Cut Layout.";
  weightEl.hidden = false;
}

function renderForceTable() {
  const tbody = document.getElementById("forceTableBody");
  if (state.members.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="hint" style="text-align:center;">No members yet</td></tr>`;
  } else if (!state.solver.valid) {
    tbody.innerHTML = state.members.map(m => `
      <tr>
        <td>${m.id}</td>
        <td>—</td>
        <td>—</td>
        <td>—</td>
        <td class="zero-text">Unsolved</td>
        <td>—</td>
      </tr>
    `).join("");
  } else {
    tbody.innerHTML = state.members.map(m => {
      const typeWord = m.state === "tension" ? "Tension" : m.state === "compression" ? "Compression" : "Zero";
      const cls = m.state === "tension" ? "tension-text" : m.state === "compression" ? "comp-text" : "zero-text";
      const holeText = state.settings.useTestData && m.state === "tension"
        ? m.holeCapacityN != null
          ? `${Math.round(2 * m.holeCapacityN)} N (${m.holeCapacityStatus})`
          : "No data"
        : "—";
      const memberCapacityText = m.state === "tension"
        ? state.settings.useTestData
          ? m.bodyTensionCapacityN != null
            ? `${Math.round(2 * m.bodyTensionCapacityN)} N (${m.bodyTensionCapacityStatus})`
            : "No data"
          : m.canHoldSingleN != null
            ? `${Math.round(2 * m.canHoldSingleN)} N (manual)`
            : "—"
        : m.state === "compression"
          ? m.canHoldSingleN != null
            ? `${Math.round(2 * m.canHoldSingleN)} N`
            : state.settings.useTestData ? "No data" : "—"
          : "—";
      if (m.noData) {
        const pctCls = m.failed ? "fail-text" : "nodata-text";
        return `
          <tr>
            <td><strong>${m.id}</strong></td>
            <td class="${cls}">${Math.abs(m.forceN).toFixed(1)} <small>${typeWord}</small></td>
            <td>${holeText}</td>
            <td>${memberCapacityText}</td>
            <td class="${pctCls}">${m.pctCap > 0 ? `${m.pctCap.toFixed(0)}%${m.failed ? "!" : ""}` : "—"}</td>
            <td class="nodata-text">${m.weakPoint}</td>
          </tr>
        `;
      }
      const pctCls = m.failed ? "fail-text" : "";
      return `
        <tr>
          <td><strong>${m.id}</strong></td>
          <td class="${cls}">${Math.abs(m.forceN).toFixed(1)} <small>${typeWord}</small></td>
          <td>${holeText}</td>
          <td>${memberCapacityText}</td>
          <td><span class="${pctCls}">${m.pctCap.toFixed(0)}%${m.failed ? "!" : ""}</span></td>
          <td>${m.weakPoint || "—"}</td>
        </tr>
      `;
    }).join("");
  }
}

function updateSelectedMemberForceSummary(m) {
  const summary = document.getElementById("selectedMemberForceSummary");
  if (!summary) return;
  const forceTableRow = [...document.getElementById("forceTableBody").rows]
    .find(row => row.cells[0].textContent.trim() === m.id);
  const forceTableHeaders = [...forceTableRow.closest("table").querySelectorAll("thead th")];
  summary.innerHTML = `
    <strong class="member-force-title">Member Forces &amp; Capacity</strong>
    ${forceTableHeaders.slice(1).map((header, index) => {
      const cell = forceTableRow.cells[index + 1];
      return `
        <div class="member-force-cell${index === forceTableHeaders.length - 2 ? " wide" : ""}">
          <span>${header.textContent.trim()}</span>
          <div class="member-force-value ${cell.className}">${cell.innerHTML}</div>
        </div>
      `;
    }).join("")}
  `;
}

function syncUI() {
  document.getElementById("useTestDataToggle").checked = state.settings.useTestData;
  document.getElementById("modalUseTestDataToggle").checked = state.settings.useTestData;
  renderSolverStatus();
  renderForceTable();
  const panel = document.getElementById("selectionPanel");
  if (state.ui.selectedNodeId) {
    const node = getNodeById(state.ui.selectedNodeId);
    if (node) {
      panel.innerHTML = `
        <div class="field-row"><span>Node ID</span><strong>${node.id}</strong></div>
        <div class="field-row">
          <span>X (<span data-distance-unit-label>${distanceUnitLabel()}</span>)</span>
          <input type="number" id="propNodeX" step="${formatDistanceInput(0.1)}" value="${formatDistanceInput(node.x)}" />
        </div>
        <div class="field-row">
          <span>Y (<span data-distance-unit-label>${distanceUnitLabel()}</span>)</span>
          <input type="number" id="propNodeY" step="${formatDistanceInput(0.1)}" value="${formatDistanceInput(node.y)}" />
        </div>
        <div class="field-row">
          <span>Support (1 Pin + 1 Roller)</span>
          <select id="propNodeSupport">
            <option value="none" ${node.support === "none" ? "selected" : ""}>Free</option>
            <option value="pin" ${node.support === "pin" ? "selected" : ""}>Pin (X &amp; Y)</option>
            <option value="roller" ${node.support === "roller" ? "selected" : ""}>Roller (Y only)</option>
          </select>
        </div>
        <div class="field-row">
          <span>Load Fx (N)</span>
          <input type="number" id="propNodeFx" step="10" value="${node.fx || 0}" />
        </div>
        <div class="field-row">
          <span>Load Fy (N)</span>
          <input type="number" id="propNodeFy" step="10" value="${node.fy || 0}" />
        </div>
        ${state.solver.valid ? `
          <div class="field-row">
            <span>Reactions</span>
            <strong>Rx: ${node.rx.toFixed(1)} N, Ry: ${node.ry.toFixed(1)} N</strong>
          </div>
        ` : ""}
        <div class="btn-row">
          <button id="deleteSelectedNodeBtn" class="danger">Delete Node</button>
        </div>
      `;
      document.getElementById("propNodeX").addEventListener("change", e => {
        node.x = fromDisplayDistance(e.target.value) || 0;
        solveAndUpdate();
      });
      document.getElementById("propNodeY").addEventListener("change", e => {
        node.y = fromDisplayDistance(e.target.value) || 0;
        solveAndUpdate();
      });
      document.getElementById("propNodeSupport").addEventListener("change", e => {
        assignNodeSupport(node, e.target.value);
        solveAndUpdate();
      });
      document.getElementById("propNodeFx").addEventListener("change", e => {
        node.fx = Number(e.target.value) || 0;
        solveAndUpdate();
      });
      document.getElementById("propNodeFy").addEventListener("change", e => {
        node.fy = Number(e.target.value) || 0;
        solveAndUpdate();
      });
      document.getElementById("deleteSelectedNodeBtn").addEventListener("click", () => {
        deleteNode(node.id);
      });
      return;
    }
  }
  if (state.ui.selectedMemberId) {
    const m = getMemberById(state.ui.selectedMemberId);
    if (m) {
      const pinLen = memberLength(m);
      const shape = memberShape(m);
      const totalCutLen = pinLen + 2 * shape.end;
      const slider = (id, label, min, max, value, disabled) => `
        <div class="field-row"><span>${label} (<span data-distance-unit-label>${distanceUnitLabel()}</span>)</span><input type="number" id="${id}Val" min="${formatDistanceInput(min)}" max="${formatDistanceInput(max)}" step="${formatDistanceInput(0.005)}" value="${formatDistanceInput(value)}" ${disabled ? "disabled" : ""} /></div>
        <input type="range" id="${id}" min="${formatDistanceInput(min)}" max="${formatDistanceInput(max)}" step="${formatDistanceInput(0.005)}" value="${formatDistanceInput(value)}" style="width:100%" ${disabled ? "disabled" : ""} />`;
      panel.innerHTML = `
        <div class="field-row"><span>Member ID</span><strong>${m.id} (${m.a} → ${m.b})</strong></div>
        <div class="field-row">
          <span>Hole-to-Hole Length</span>
          <strong>${formatDistanceWithUnit(pinLen)}</strong>
        </div>
        <div class="field-row">
          <span>Total Cut Length</span>
          <strong id="propCutLen">${formatDistanceWithUnit(totalCutLen)}</strong>
        </div>
        <div class="member-force-summary" id="selectedMemberForceSummary" aria-label="Member forces and capacity"></div>
        ${slider("propBodyWidth", "Body Width", Math.min(MIN_BODY_WIDTH, shape.body), Math.max(MAX_BODY_WIDTH, shape.body), shape.body)}
        ${slider("propEndDiameter", "End Diameter", minimumMemberEndDiameterIn(shape.body), Math.max(MAX_END_DIAMETER, shape.endDiameter, minimumMemberEndDiameterIn(shape.body)), shape.endDiameter)}
        <div class="field-row"><span>Hole-to-Edge Distance (derived, <span data-distance-unit-label>${distanceUnitLabel()}</span>)</span><strong id="propHoleToEdgeDistanceLabel">${formatDistanceWithUnit((shape.endDiameter - memberHoleDiameterIn()) / 2)}</strong></div>
        ${slider("propFillet", "Fillet Radius", 0, 1, shape.fillet, shape.end <= shape.body / 2 + 1e-6)}
        <p class="hint" id="propShapeNote"></p>
        <div class="btn-row"><button id="resetShapeBtn">Reset Shape</button></div>
        <div class="btn-row">
          <button id="deleteSelectedMemberBtn" class="danger">Delete Member</button>
        </div>
      `;
      updateSelectedMemberForceSummary(m);
      
      const bodySlider = document.getElementById("propBodyWidth");
      const bodyValue = document.getElementById("propBodyWidthVal");
      const endDiameterSlider = document.getElementById("propEndDiameter");
      const endDiameterValue = document.getElementById("propEndDiameterVal");
      const holeToEdgeDistanceLabel = document.getElementById("propHoleToEdgeDistanceLabel");
      const filletSlider = document.getElementById("propFillet");
      const filletValue = document.getElementById("propFilletVal");
      const shapeNote = () => {
        const now = memberShape(m), prof = memberProfile(m, memberLength(m));
        const notes = [];
        if (!prof.necked) notes.push("The ends meet in the middle, so there is no narrow body.");
        else             if (prof.filletUsed < now.fillet - 1e-6) notes.push(`Fillet limited to ${formatDistanceWithUnit(prof.filletUsed)} by member length.`);
        if (state.settings.useTestData && m.weakPoint) notes.push(`Weak point: ${m.weakPoint}.`);
        document.getElementById("propShapeNote").textContent = notes.join(" ");
      };
      const syncShapeControls = () => {
        const live = memberShape(m);
        const holeToEdgeDistance = (live.endDiameter - memberHoleDiameterIn()) / 2;
        const bodyMin = Math.min(MIN_BODY_WIDTH, live.body);
        const bodyMax = Math.max(MAX_BODY_WIDTH, live.body);
        const diameterMax = Math.max(MAX_END_DIAMETER, live.endDiameter, minimumMemberEndDiameterIn(live.body));
        const bodyMinDisplay = formatDistanceInput(bodyMin), bodyMaxDisplay = formatDistanceInput(bodyMax);
        bodySlider.min = bodyValue.min = bodyMinDisplay;
        bodySlider.max = bodyValue.max = bodyMaxDisplay;
        bodySlider.value = bodyValue.value = formatDistanceInput(live.body);
        endDiameterSlider.min = endDiameterValue.min = formatDistanceInput(minimumMemberEndDiameterIn(live.body));
        endDiameterSlider.max = endDiameterValue.max = formatDistanceInput(diameterMax);
        endDiameterSlider.value = endDiameterValue.value = formatDistanceInput(live.endDiameter);
        filletSlider.min = filletValue.min = formatDistanceInput(0);
        filletSlider.max = filletValue.max = formatDistanceInput(1);
        filletSlider.value = filletValue.value = formatDistanceInput(live.fillet);
        holeToEdgeDistanceLabel.textContent = formatDistanceWithUnit(holeToEdgeDistance);
        document.getElementById("propCutLen").textContent = formatDistanceWithUnit(memberLength(m) + live.endDiameter);
        filletSlider.disabled = filletValue.disabled = live.end <= live.body / 2 + 1e-6;
        shapeNote();
      };
      const setBodyWidth = value => {
        if (!Number.isFinite(value)) return false;
        const min = Math.min(MIN_BODY_WIDTH, m.bodyWidth);
        const max = Math.max(MAX_BODY_WIDTH, m.bodyWidth);
        m.bodyWidth = Math.min(max, Math.max(min, value));
        if (m.endDiameter < minimumMemberEndDiameterIn(m.bodyWidth)) m.endDiameter = minimumMemberEndDiameterIn(m.bodyWidth);
        syncShapeControls();
        return true;
      };
      const setEndDiameter = value => {
        if (!Number.isFinite(value)) return false;
        const max = Math.max(MAX_END_DIAMETER, m.endDiameter, minimumMemberEndDiameterIn(m.bodyWidth));
        m.endDiameter = Math.min(max, Math.max(minimumMemberEndDiameterIn(m.bodyWidth), value));
        syncShapeControls();
        return true;
      };
      const updateShapeLive = () => {
        solveTruss();
        renderSolverStatus();
        renderForceTable();
        updateSelectedMemberForceSummary(m);
        draw();
        schedulePreview();
      };
      bodySlider.addEventListener("input", () => {
        if (setBodyWidth(fromDisplayDistance(bodySlider.value))) updateShapeLive();
      });
      bodySlider.addEventListener("change", solveAndUpdate);
      bodyValue.addEventListener("change", e => {
        setBodyWidth(fromDisplayDistance(e.target.value));
        solveAndUpdate();
      });
      endDiameterSlider.addEventListener("input", () => {
        if (setEndDiameter(fromDisplayDistance(endDiameterSlider.value))) updateShapeLive();
      });
      endDiameterSlider.addEventListener("change", solveAndUpdate);
      endDiameterValue.addEventListener("change", e => {
        setEndDiameter(fromDisplayDistance(e.target.value));
        solveAndUpdate();
      });
      filletSlider.addEventListener("input", () => {
        m.filletR = fromDisplayDistance(filletSlider.value);
        filletValue.value = formatDistanceInput(m.filletR);
        syncShapeControls();
        updateShapeLive();
      });
      filletSlider.addEventListener("change", solveAndUpdate);
      filletValue.addEventListener("change", e => {
        const typed = fromDisplayDistance(e.target.value);
        if (Number.isFinite(typed)) m.filletR = Math.min(1, Math.max(0, typed));
        solveAndUpdate();
      });
      syncShapeControls();
      document.getElementById("resetShapeBtn").addEventListener("click", () => {
        m.bodyWidth = 0.5;
        m.endDiameter = defaultMemberEndDiameterIn(m.bodyWidth);
        delete m.filletR;
        solveAndUpdate();
      });
      document.getElementById("deleteSelectedMemberBtn").addEventListener("click", () => {
        deleteMember(m.id);
      });
      return;
    }
  }
  panel.innerHTML = `<p class="hint">Click a node or member to edit its properties.</p>`;
}

function solveAndUpdate() {
  solveTruss();
  syncUI();
  draw();
  schedulePreview();
  scheduleAutosave();
}

let activeTrialCtx = null;

