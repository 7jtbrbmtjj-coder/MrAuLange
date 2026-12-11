function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function handleCanvasMouseDown(e) {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const world = screenToWorld(sx, sy);
  state.ui.cursorWorld = world;
  if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
    state.ui.isPanning = true;
    state.ui.panStartScreen = { x: sx, y: sy };
    state.ui.panStartWorldOffset = { x: state.ui.originX, y: state.ui.originY };
    return;
  }
  if (e.button !== 0) return;
  const hitLoad = state.ui.tool === "select" ? findLoadAtScreen(sx, sy) : null;
  const hitNode = hitLoad || findNodeAtScreen(sx, sy);
  const hitMember = !hitNode ? findMemberAtScreen(sx, sy) : null;
  if (state.ui.tool === "node") {
    if (hitNode) {
      state.ui.selectedNodeId = hitNode.id;
      state.ui.selectedMemberId = null;
      syncUI();
    } else {
      addNode(world.x, world.y);
    }
    draw();
    return;
  }
  if (state.ui.tool === "member") {
    if (hitNode) {
      if (!state.ui.memberStartNodeId) {
        state.ui.memberStartNodeId = hitNode.id;
      } else if (state.ui.memberStartNodeId !== hitNode.id) {
        addMember(state.ui.memberStartNodeId, hitNode.id);
        state.ui.memberStartNodeId = null;
      }
    } else {
      state.ui.memberStartNodeId = null;
    }
    draw();
    return;
  }
  if (state.ui.tool === "support") {
    if (hitNode) {
      assignNodeSupport(hitNode, state.settings.supportToolType);
      state.ui.selectedNodeId = hitNode.id;
      state.ui.selectedMemberId = null;
      solveAndUpdate();
    }
    return;
  }
  if (state.ui.tool === "load") {
    if (hitNode) {
      hitNode.fy = Number(state.settings.defaultLoadY) || -100;
      state.ui.selectedNodeId = hitNode.id;
      state.ui.selectedMemberId = null;
      solveAndUpdate();
    }
    return;
  }
  if (state.ui.tool === "delete") {
    if (hitNode) {
      if ((hitNode.fx || 0) !== 0 || (hitNode.fy || 0) !== 0) {
        hitNode.fx = 0;
        hitNode.fy = 0;
        state.ui.selectedNodeId = hitNode.id;
        state.ui.selectedMemberId = null;
        solveAndUpdate();
      } else if (hitNode.support && hitNode.support !== "none") {
        hitNode.support = "none";
        state.ui.selectedNodeId = hitNode.id;
        state.ui.selectedMemberId = null;
        solveAndUpdate();
      } else {
        deleteNode(hitNode.id);
      }
    } else if (hitMember) {
      deleteMember(hitMember.id);
    }
    draw();
    return;
  }
  if (hitNode) {
    state.ui.selectedNodeId = hitNode.id;
    state.ui.selectedMemberId = null;
    state.ui.draggingNodeId = hitNode.id;
    state.ui.dragStartScreen = { x: sx, y: sy };
    syncUI();
  } else if (hitMember) {
    state.ui.selectedMemberId = hitMember.id;
    state.ui.selectedNodeId = null;
    syncUI();
  } else {
    state.ui.selectedNodeId = null;
    state.ui.selectedMemberId = null;
    syncUI();
  }
  draw();
}
canvas.addEventListener("mousedown", handleCanvasMouseDown);

function handleCanvasMouseMove(e) {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  state.ui.cursorWorld = screenToWorld(sx, sy);
  if (state.ui.isPanning) {
    const ppi = pixelsPerInch();
    const dxIn = (sx - state.ui.panStartScreen.x) / ppi;
    const dyIn = (sy - state.ui.panStartScreen.y) / ppi;
    state.ui.originX = state.ui.panStartWorldOffset.x - dxIn;
    state.ui.originY = state.ui.panStartWorldOffset.y + dyIn;
    draw();
    return;
  }
  if (state.ui.draggingNodeId) {
    const start = state.ui.dragStartScreen;
    if (start && Math.hypot(sx - start.x, sy - start.y) < 4) return;
    state.ui.dragStartScreen = null;
    const node = getNodeById(state.ui.draggingNodeId);
    if (node) {
      const snapped = snapPoint(state.ui.cursorWorld);
      node.x = Number(snapped.x.toFixed(4));
      node.y = Number(snapped.y.toFixed(4));
      solveAndUpdate();
    }
    return;
  }
  draw();
}
canvas.addEventListener("mousemove", handleCanvasMouseMove);

function handleCanvasMouseUp() {
  state.ui.isPanning = false;
  state.ui.draggingNodeId = null;
}
window.addEventListener("mouseup", handleCanvasMouseUp);

let touchGesture = null;
function canvasPointFromTouch(touch) {
  const rect = canvas.getBoundingClientRect();
  return { x: touch.clientX - rect.left, y: touch.clientY - rect.top };
}
function mousePointEvent(point) {
  return { clientX: point.x + canvas.getBoundingClientRect().left, clientY: point.y + canvas.getBoundingClientRect().top, button: 0, altKey: false };
}
function startTouchPinch(touches) {
  const points = Array.from(touches).slice(0, 2).map(canvasPointFromTouch);
  const active = Array.from(touches).slice(0, 2);
  const center = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
  touchGesture = {
    type: "pinch",
    identifiers: active.map(touch => touch.identifier),
    startDistance: Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)),
    startZoom: state.ui.zoom,
    anchorWorld: screenToWorld(center.x, center.y)
  };
  handleCanvasMouseUp();
  state.ui.dragStartScreen = null;
}
function moveTouchPinch(touches) {
  const active = Array.from(touches).filter(touch => touchGesture.identifiers.includes(touch.identifier));
  if (active.length < 2) return;
  const points = active.map(canvasPointFromTouch);
  const center = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
  const distance = Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y));
  state.ui.zoom = Math.max(0.25, Math.min(5, touchGesture.startZoom * distance / touchGesture.startDistance));
  const ppi = pixelsPerInch();
  state.ui.originX = touchGesture.anchorWorld.x - center.x / ppi;
  state.ui.originY = touchGesture.anchorWorld.y + center.y / ppi;
  draw();
}
canvas.addEventListener("touchstart", e => {
  e.preventDefault();
  if (e.touches.length >= 2) {
    startTouchPinch(e.touches);
    return;
  }
  if (!touchGesture && e.touches.length === 1) {
    const touch = e.changedTouches[0] || e.touches[0];
    const point = canvasPointFromTouch(touch);
    touchGesture = { type: "pending", identifier: touch.identifier, startPoint: point, moved: false };
  }
}, { passive: false });
canvas.addEventListener("touchmove", e => {
  e.preventDefault();
  if (e.touches.length >= 2) {
    if (touchGesture?.type !== "pinch") startTouchPinch(e.touches);
    moveTouchPinch(e.touches);
    return;
  }
  if (!touchGesture || touchGesture.type === "pinch") return;
  const touch = Array.from(e.touches).find(item => item.identifier === touchGesture.identifier);
  if (!touch) return;
  const point = canvasPointFromTouch(touch);
  if (touchGesture.type === "pending" && Math.hypot(point.x - touchGesture.startPoint.x, point.y - touchGesture.startPoint.y) >= 4) {
    touchGesture.type = "single";
    touchGesture.moved = true;
    handleCanvasMouseDown(mousePointEvent(touchGesture.startPoint));
  }
  if (touchGesture.type === "single") handleCanvasMouseMove(mousePointEvent(point));
}, { passive: false });
canvas.addEventListener("touchend", e => {
  e.preventDefault();
  if (!touchGesture) return;
  if (touchGesture.type === "pinch") {
    if (e.touches.length === 0) touchGesture = null;
    return;
  }
  const ended = Array.from(e.changedTouches).find(touch => touch.identifier === touchGesture.identifier);
  if (!ended) return;
  const point = canvasPointFromTouch(ended);
  if (touchGesture.type === "pending") handleCanvasMouseDown(mousePointEvent(point));
  else if (state.ui.tool === "member" && touchGesture.moved) handleCanvasMouseDown(mousePointEvent(point));
  handleCanvasMouseUp();
  touchGesture = null;
}, { passive: false });
canvas.addEventListener("touchcancel", e => {
  e.preventDefault();
  handleCanvasMouseUp();
  touchGesture = null;
}, { passive: false });
canvas.addEventListener("contextmenu", e => e.preventDefault());
canvas.addEventListener("wheel", e => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const beforeWorld = screenToWorld(sx, sy);
  const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
  state.ui.zoom = Math.max(0.25, Math.min(5, state.ui.zoom * zoomFactor));
  const ppi = pixelsPerInch();
  state.ui.originX = beforeWorld.x - sx / ppi;
  state.ui.originY = beforeWorld.y + sy / ppi;
  draw();
}, { passive: false });

document.querySelectorAll("#toolButtons button[data-tool]").forEach(btn => {
  btn.addEventListener("click", () => {
    state.ui.tool = btn.dataset.tool;
    state.ui.memberStartNodeId = null;
    document.querySelectorAll("#toolButtons button[data-tool]").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("supportTypeField").hidden = state.ui.tool !== "support";
    draw();
  });
});

function applyUseTestData(enabled) {
  const previousHoleDiameter = memberHoleDiameterIn();
  state.settings.useTestData = Boolean(enabled);
  if (state.settings.useTestData) {
    state.settings.thickness = SHEET_THICKNESS;
  }
  adjustMemberEndsForHoleChange(previousHoleDiameter, memberHoleDiameterIn());
  document.getElementById("useTestDataToggle").checked = state.settings.useTestData;
  document.getElementById("modalUseTestDataToggle").checked = state.settings.useTestData;
  updateDistanceUnitLabels();
  refreshSettingInputs();
  solveAndUpdate();
}

document.getElementById("useTestDataToggle").addEventListener("change", e => applyUseTestData(e.target.checked));
document.getElementById("modalUseTestDataToggle").addEventListener("change", e => applyUseTestData(e.target.checked));

document.getElementById("supportToolType").addEventListener("change", e => {
  state.settings.supportToolType = e.target.value;
});
document.getElementById("loadMultSlider").addEventListener("input", e => {
  state.settings.loadMultiplier = Number(e.target.value);
  document.getElementById("loadMultVal").textContent = `${state.settings.loadMultiplier.toFixed(1)}x`;
  document.documentElement.style.setProperty("--print-sheet-width", state.settings.sheetWidth + "in");
  document.documentElement.style.setProperty("--print-sheet-height", state.settings.sheetHeight + "in");
  solveAndUpdate();
});
document.getElementById("snapToggle").addEventListener("change", e => {
  state.settings.snap = e.target.checked;
  draw();
});
document.getElementById("gridSizeSelect").addEventListener("change", e => {
  const size = fromDisplayDistance(e.target.value) || 0.5;
  state.settings.gridSize = Math.min(11, Math.max(0.05, size));
  setDistanceInput(e.target, state.settings.gridSize, DISTANCE_SETTING_SPECS.gridSize);
  draw();
});
document.getElementById("showForcesToggle").addEventListener("change", e => {
  state.settings.showForces = e.target.checked;
  draw();
});
document.getElementById("showReactionsToggle").addEventListener("change", e => {
  state.settings.showReactions = e.target.checked;
  draw();
});
document.getElementById("showDeflectionToggle").addEventListener("change", e => {
  state.settings.showDeflection = e.target.checked;
  draw();
});
function setSideGap(val) {
  const parsed = Number(val);
  const clamped = Math.min(12, Math.max(0.5, Number.isFinite(parsed) ? parsed : 2));
  state.settings.sideGap = clamped;
  setDistanceInput(document.getElementById("crossBridgeWidthInput"), clamped, DISTANCE_SETTING_SPECS.sideGap);
  const v3GapEl = document.getElementById("v3Gap");
  if (v3GapEl) setDistanceInput(v3GapEl, clamped, DISTANCE_SETTING_SPECS.sideGap);
  schedulePreview();
  scheduleAutosave();
  if (window.update3DDistanceDisplay) window.update3DDistanceDisplay();
}
document.getElementById("crossBridgeWidthInput").addEventListener("change", e => {
  setSideGap(fromDisplayDistance(e.target.value));
});
function refreshCrossMemberSettingsInputs() {
  setDistanceInput(document.getElementById("crossBridgeWidthInput"), state.settings.sideGap, DISTANCE_SETTING_SPECS.sideGap);
  setDistanceInput(document.getElementById("crossCenterWidthInput"), state.settings.crossCenterWidth, DISTANCE_SETTING_SPECS.crossCenterWidth);
  setDistanceInput(document.getElementById("crossTenonWidthInput"), state.settings.crossTenonWidth, {
    ...DISTANCE_SETTING_SPECS.crossTenonWidth,
    max: state.settings.crossCenterWidth
  });
  setDistanceInput(document.getElementById("tenonClearanceInput"), state.settings.tenonClearance, DISTANCE_SETTING_SPECS.tenonClearance);
  document.getElementById("crossHoleDiameterDisplay").textContent = formatDistanceWithUnit(memberHoleDiameterIn());
  const kerfInput = document.getElementById("kerfOffsetInput");
  if (kerfInput) setKerfOffsetInput(kerfInput, state.settings.kerfOffset, DISTANCE_SETTING_SPECS.kerfOffset);
}
function adjustMemberEndsForHoleChange(previousHoleDiameter, nextHoleDiameter) {
  if (Math.abs(nextHoleDiameter - previousHoleDiameter) < 1e-9) return;
  for (const member of state.members) {
    const previousOffset = (member.endDiameter - previousHoleDiameter) / 2;
    const preservedOffset = Math.max(MIN_HOLE_EDGE_OFFSET_IN, previousOffset);
    member.endDiameter = Math.max(
      minimumMemberEndDiameterIn(member.bodyWidth),
      nextHoleDiameter + 2 * preservedOffset
    );
  }
}
function applyCrossMemberSettings(changes) {
  const previousHoleDiameter = memberHoleDiameterIn();
  state.settings.crossCenterWidth = Math.min(
    MAX_CROSS_WIDTH_IN,
    Math.max(MIN_CROSS_CENTER_WIDTH_IN, changes.crossCenterWidth ?? state.settings.crossCenterWidth)
  );
  state.settings.crossTenonWidth = Math.min(
    state.settings.crossCenterWidth,
    Math.max(MIN_CROSS_TENON_WIDTH_IN, changes.crossTenonWidth ?? state.settings.crossTenonWidth)
  );
  state.settings.tenonClearance = Math.min(
    MAX_TENON_CLEARANCE_IN,
    Math.max(0, changes.tenonClearance ?? state.settings.tenonClearance)
  );
  adjustMemberEndsForHoleChange(previousHoleDiameter, memberHoleDiameterIn());
  updateDistanceUnitLabels();
  refreshSettingInputs();
  solveAndUpdate();
  if (document.getElementById("cutLayoutModal").classList.contains("open")) renderCutLayoutModal();
  if (document.getElementById("testDataModal").classList.contains("open")) renderTestDataModal();
  if (window.update3DDistanceDisplay) window.update3DDistanceDisplay();
}
document.getElementById("crossCenterWidthInput").addEventListener("change", e => {
  const width = fromDisplayDistance(e.target.value);
  if (Number.isFinite(width)) applyCrossMemberSettings({ crossCenterWidth: width });
});
document.getElementById("crossTenonWidthInput").addEventListener("change", e => {
  const width = fromDisplayDistance(e.target.value);
  if (Number.isFinite(width)) applyCrossMemberSettings({ crossTenonWidth: width });
});
document.getElementById("tenonClearanceInput").addEventListener("change", e => {
  const clearance = fromDisplayDistance(e.target.value);
  if (Number.isFinite(clearance)) applyCrossMemberSettings({ tenonClearance: clearance });
});
document.getElementById("matModulus").addEventListener("change", e => {
  state.settings.elasticModulus = Math.max(1000, Number(e.target.value) || 1500000);
  solveAndUpdate();
});
document.getElementById("defLoadN").addEventListener("change", e => {
  state.settings.defaultLoadY = Number(e.target.value) || 0;
});
document.getElementById("deflectScale").addEventListener("change", e => {
  state.settings.deflectScale = Math.max(1, Number(e.target.value) || 40);
  draw();
});
document.getElementById("resetViewBtn").addEventListener("click", () => {
  state.ui.zoom = 1;
  state.ui.originX = -4;
  state.ui.originY = 14;
  draw();
});

document.getElementById("clearAllBtn").addEventListener("click", () => {
  const msg = state.nodes.length || state.members.length
    ? `Clear the entire bridge? This removes ${state.nodes.length} node(s) and ${state.members.length} member(s).`
    : "Clear the entire bridge?";
  if (!confirm(msg)) return;
  state.nodes = [];
  state.members = [];
  state.nextNodeNum = 1;
  state.nextMemberNum = 1;
  state.ui.selectedNodeId = null;
  state.ui.selectedMemberId = null;
  state.ui.memberStartNodeId = null;
  solveAndUpdate();
});

document.getElementById("newFileBtn").addEventListener("click", () => {
  if (!confirm("Start a new blank file? The current bridge is cleared and the active save file is detached (until you Save).")) return;
  linkedHandle = null;
  setDesignFileName(null);
  memorySourceName = null;
  updateFileLinkUi();
  recentSnaps = [];
  checkpointSnaps = [];
  lastDesignJson = null;
  lastSavedAt = null;
  state.nodes = [];
  state.members = [];
  state.nextNodeNum = 1;
  state.nextMemberNum = 1;
  state.ui.selectedNodeId = null;
  state.ui.selectedMemberId = null;
  state.ui.memberStartNodeId = null;
  solveAndUpdate();
});

document.getElementById("defWidth").addEventListener("change", e => {
  state.settings.defaultWidth = Math.max(MIN_BODY_WIDTH, fromDisplayDistance(e.target.value) || 0.5);
  setDistanceInput(e.target, state.settings.defaultWidth, DISTANCE_SETTING_SPECS.defaultWidth);
});
document.getElementById("defTensile").addEventListener("change", e => {
  state.settings.defaultTensileN = Math.max(1, Number(e.target.value) || 500);
});
document.getElementById("defCompressive").addEventListener("change", e => {
  state.settings.defaultCompressiveN = Math.max(1, Number(e.target.value) || 300);
});

const settingsDropdown = document.getElementById("settingsDropdown");
const settingsTabs = [
  { button: document.getElementById("testingSettingsTab"), pane: document.getElementById("testingSettingsPane") },
  { button: document.getElementById("memberDefaultsTab"), pane: document.getElementById("memberDefaultsPane") },
  { button: document.getElementById("unitsTab"), pane: document.getElementById("unitsPane") }
];
settingsTabs.forEach(({ button }) => {
  button.addEventListener("click", () => {
    settingsTabs.forEach(({ button: tab, pane }) => {
      const selected = tab === button;
      tab.setAttribute("aria-selected", String(selected));
      pane.hidden = !selected;
    });
  });
  document.getElementById("metricUnitsBtn").addEventListener("click", () => setDistanceUnit("metric"));
  document.getElementById("imperialUnitsBtn").addEventListener("click", () => setDistanceUnit("imperial"));
});
document.addEventListener("click", e => {
  if (!settingsDropdown.contains(e.target)) settingsDropdown.open = false;
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && settingsDropdown.open) settingsDropdown.open = false;
});

const fileMenu = document.getElementById("fileMenu");
document.addEventListener("click", e => {
  if (!fileMenu.contains(e.target) || e.target.closest("button")) fileMenu.open = false;
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") fileMenu.open = false;
});

const crossMembersModal = document.getElementById("crossMembersModal");
document.getElementById("openCrossMembersBtn").addEventListener("click", () => {
  refreshCrossMemberSettingsInputs();
  crossMembersModal.classList.add("open");
});
document.getElementById("closeCrossMembersBtn").addEventListener("click", () => crossMembersModal.classList.remove("open"));
crossMembersModal.addEventListener("click", e => {
  if (e.target === crossMembersModal) crossMembersModal.classList.remove("open");
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && crossMembersModal.classList.contains("open")) crossMembersModal.classList.remove("open");
});

const cutModal = document.getElementById("cutLayoutModal");
document.getElementById("openCutLayoutBtn").addEventListener("click", () => {
  if (!window.__openingTestLayout) window.__testLayoutParts = null;
  window.__openingTestLayout = false;
  renderCutLayoutModal();
  cutModal.classList.add("open");
});
document.getElementById("closeCutLayoutBtn").addEventListener("click", () => {
  cutModal.classList.remove("open");
});

const testModal = document.getElementById("testDataModal");
const trialDialog = document.getElementById("trialDialog");
document.getElementById("openTestDataBtn").addEventListener("click", () => {
  renderTestDataModal();
  testModal.classList.add("open");
});
document.getElementById("closeTestDataBtn").addEventListener("click", () => {
  testModal.classList.remove("open");
  solveAndUpdate();
});
trialDialog.addEventListener("close", () => {
  renderTestDataModal();
  solveAndUpdate();
});

document.getElementById("addCompLenBtn").addEventListener("click", () => {
  const inp = document.getElementById("newCompLenInput");
  const v = fromDisplayDistance(inp.value);
  if (Number.isFinite(v) && v > 0 && !state.testData.compression.lengths.some(x => Math.abs(x - v) < 1e-6)) {
    state.testData.compression.lengths.push(v);
    state.testData.compression.lengths.sort((a, b) => a - b);
    markTestsDirty();
    renderTestDataModal();
  }
  inp.value = "";
});
document.getElementById("addCompWidBtn").addEventListener("click", () => {
  const inp = document.getElementById("newCompWidInput");
  const v = fromDisplayDistance(inp.value);
  if (Number.isFinite(v) && v > 0 && !state.testData.compression.widths.some(x => Math.abs(x - v) < 1e-6)) {
    state.testData.compression.widths.push(v);
    state.testData.compression.widths.sort((a, b) => a - b);
    markTestsDirty();
    renderTestDataModal();
  }
  inp.value = "";
});
document.getElementById("addHoleToEdgeDistanceBtn").addEventListener("click", () => {
  const inp = document.getElementById("newHoleToEdgeDistanceInput");
  const distance = fromDisplayDistance(inp.value);
  const centerOffset = centerOffsetFromHoleToEdgeDistance(distance);
  if (Number.isFinite(distance) && distance > 0 && !state.testData.hole.offsets.some(x => Math.abs(x - centerOffset) < 1e-6)) {
    state.testData.hole.offsets.push(centerOffset);
    state.testData.hole.offsets.sort((a, b) => a - b);
    markTestsDirty();
    renderTestDataModal();
  }
  inp.value = "";
});
document.getElementById("addTensWidthBtn").addEventListener("click", () => {
  const inp = document.getElementById("newTensWidthInput");
  const v = fromDisplayDistance(inp.value);
  if (Number.isFinite(v) && v > 0 && !state.testData.tension.widths.some(x => Math.abs(x - v) < 1e-6)) {
    state.testData.tension.widths.push(v);
    state.testData.tension.widths.sort((a, b) => a - b);
    markTestsDirty();
    renderTestDataModal();
  }
  inp.value = "";
});

document.getElementById("addTrialRowBtn").addEventListener("click", () => {
  if (!activeTrialCtx) return;
  const { kind, key } = activeTrialCtx;
  const bucket = kind === "comp"
    ? (state.testData.compression.trials[key] ??= [])
    : kind === "hole"
      ? (state.testData.hole.trials[key] ??= [])
      : (state.testData.tension.trials[key] ??= []);
  for (let i = bucket.length - 1; i >= 0; i--) {
    if (hasTheoreticalMdfEstimate([bucket[i]])) bucket.splice(i, 1);
  }
  const entry = kind === "hole" ? { loadN: 0, how: HOLE_HOWS[0], note: "" } : { loadN: 0, note: "" };
  bucket.push(entry);
  markTestsDirty();
  renderTrialRows();
});

document.getElementById("doneTrialDialogBtn").addEventListener("click", () => {
  trialDialog.close();
});

document.getElementById("exportTestCsvBtn").addEventListener("click", exportTestDataCSV);
const csvInput = document.getElementById("importTestCsvInput");
document.getElementById("importTestCsvBtn").addEventListener("click", () => csvInput.click());
csvInput.addEventListener("change", async () => {
  const file = csvInput.files[0];
  csvInput.value = "";
  if (!file) return;
  try {
    importTestDataCSV(await file.text());
  } catch (err) {
    alert(`Could not import CSV "${file.name}". ${err.message}`);
  }
});

document.getElementById("addBoardBtn").addEventListener("click", () => {
  state.settings.boardCount += 1;
  renderCutLayoutModal();
});
document.getElementById("removeBoardBtn").addEventListener("click", () => {
  if (state.settings.boardCount > 1) {
    state.settings.boardCount -= 1;
    renderCutLayoutModal();
  }
});
function setSheetSize() {
  const clamp = (v, defaultValue) => Math.min(96, Math.max(1, fromDisplayDistance(v) || defaultValue));
  state.settings.sheetWidth = clamp(document.getElementById("sheetWidthInput").value, DEFAULT_SHEET_WIDTH_IN);
  state.settings.sheetHeight = clamp(document.getElementById("sheetHeightInput").value, DEFAULT_SHEET_HEIGHT_IN);
  setDistanceInput(document.getElementById("sheetWidthInput"), state.settings.sheetWidth, DISTANCE_SETTING_SPECS.sheetWidth);
  setDistanceInput(document.getElementById("sheetHeightInput"), state.settings.sheetHeight, DISTANCE_SETTING_SPECS.sheetHeight);
  document.documentElement.style.setProperty("--print-sheet-width", state.settings.sheetWidth + "in");
  document.documentElement.style.setProperty("--print-sheet-height", state.settings.sheetHeight + "in");
  renderCutLayoutModal();
}
document.getElementById("sheetWidthInput").addEventListener("change", setSheetSize);
document.getElementById("sheetHeightInput").addEventListener("change", setSheetSize);
document.getElementById("partSpacingInput").addEventListener("change", e => {
  state.settings.partSpacing = Math.min(1, Math.max(0, fromDisplayDistance(e.target.value) || 0));
  setDistanceInput(e.target, state.settings.partSpacing, DISTANCE_SETTING_SPECS.partSpacing);
  renderCutLayoutModal();
});
document.getElementById("kerfOffsetInput").addEventListener("change", e => {
  state.settings.kerfOffset = Math.min(DISTANCE_SETTING_SPECS.kerfOffset.max, Math.max(0, fromDisplayDistance(e.target.value) || 0));
  setKerfOffsetInput(e.target, state.settings.kerfOffset, DISTANCE_SETTING_SPECS.kerfOffset);
  renderCutLayoutModal();
});
document.getElementById("gramsPerCm2Input").addEventListener("change", e => {
  state.settings.gramsPerCm2 = Math.max(0, Number(e.target.value) || 0);
  e.target.value = state.settings.gramsPerCm2 || "";
  renderBridgeWeightStatus();
  renderCutLayoutModal();
});
document.getElementById("layoutModeInput").addEventListener("change", e => {
  state.settings.layoutMode = e.target.value === "shared-line" ? "shared-line" : "no-overlap";
  const spacingInput = document.getElementById("partSpacingInput");
  setDistanceInput(spacingInput, state.settings.layoutMode === "shared-line" ? 0 : state.settings.partSpacing, DISTANCE_SETTING_SPECS.partSpacing);
  spacingInput.disabled = state.settings.layoutMode === "shared-line";
  renderCutLayoutModal();
});
document.getElementById("printSheetsBtn").addEventListener("click", () => {
  setKerfCalibrationOutputOffset(LayoutCache.get().boards);
  window.print();
});

const SETTING_INPUTS = {
  useTestData: "useTestDataToggle",
  supportToolType: "supportToolType",
  loadMultiplier: "loadMultSlider",
  snap: "snapToggle",
  gridSize: "gridSizeSelect",
  showForces: "showForcesToggle",
  showReactions: "showReactionsToggle",
  showDeflection: "showDeflectionToggle",
  sideGap: "crossBridgeWidthInput",
  crossCenterWidth: "crossCenterWidthInput",
  crossTenonWidth: "crossTenonWidthInput",
  tenonClearance: "tenonClearanceInput",
  elasticModulus: "matModulus",
  defaultLoadY: "defLoadN",
  deflectScale: "deflectScale",
  defaultWidth: "defWidth",
  defaultTensileN: "defTensile",
  defaultCompressiveN: "defCompressive",
  partSpacing: "partSpacingInput",
  kerfOffset: "kerfOffsetInput",
  gramsPerCm2: "gramsPerCm2Input",
  layoutMode: "layoutModeInput",
  sheetWidth: "sheetWidthInput",
  sheetHeight: "sheetHeightInput"
};
const DISTANCE_SETTING_SPECS = {
  sideGap: { min: 0.5, max: 12, step: 0.25 },
  crossCenterWidth: { min: MIN_CROSS_CENTER_WIDTH_IN, max: MAX_CROSS_WIDTH_IN, step: "any" },
  crossTenonWidth: { min: MIN_CROSS_TENON_WIDTH_IN, max: MAX_CROSS_WIDTH_IN, step: "any" },
  tenonClearance: { min: 0, max: MAX_TENON_CLEARANCE_IN, step: "any" },
  gridSize: { min: 0.05, max: 11, step: "any" },
  defaultWidth: { min: 0.125, max: 2, step: 0.125 },
  partSpacing: { min: 0, max: 1, step: 0.015625 },
  kerfOffset: { min: 0, max: Math.max(0, CROSS_PIN_SLOT_WIDTH / 2 - 1e-6), step: "any" },
  sheetWidth: { min: 1, max: 96, step: 0.25 },
  sheetHeight: { min: 1, max: 96, step: 0.25 }
};

function validateAndCloneTestData(raw, check, num) {
  if (raw === undefined) return createDefaultTestData();
  check(raw && typeof raw === "object" && !Array.isArray(raw), "Invalid testData object.");

  const comp = raw.compression ?? { lengths: [], widths: [], trials: {} };
  check(comp && typeof comp === "object" && Array.isArray(comp.lengths) && Array.isArray(comp.widths) && comp.trials && typeof comp.trials === "object", "Invalid compression test structure.");
  const lengths = comp.lengths.map(v => { check(num(v) > 0, "Compression length must be positive."); return v; });
  const widths = comp.widths.map(v => { check(num(v) > 0, "Compression width must be positive."); return v; });
  const compTrials = {};
  for (const [k, arr] of Object.entries(comp.trials)) {
    check(typeof k === "string" && Array.isArray(arr), "Invalid compression trial bucket.");
    compTrials[k] = arr.map(t => {
      check(t && typeof t === "object", "Invalid compression trial row.");
      const loadN = t.loadN === undefined ? 0 : num(t.loadN);
      check(loadN >= 0, "Trial load must be non-negative.");
      check(t.note === undefined || typeof t.note === "string", "Trial note must be text.");
      return { loadN, note: t.note ?? "" };
    });
  }

  const hole = raw.hole ?? { offsets: [], trials: {} };
  check(hole && typeof hole === "object" && Array.isArray(hole.offsets) && hole.trials && typeof hole.trials === "object", "Invalid hole tear-out test structure.");
  const offsets = hole.offsets.map(v => { check(num(v) > 0, "Hole center-to-edge offset must be positive."); return v; });
  const holeTrials = {};
  for (const [k, arr] of Object.entries(hole.trials)) {
    check(typeof k === "string" && Array.isArray(arr), "Invalid hole trial bucket.");
    holeTrials[k] = arr.map(t => {
      check(t && typeof t === "object", "Invalid hole trial row.");
      const loadN = t.loadN === undefined ? 0 : num(t.loadN);
      check(loadN >= 0, "Trial load must be non-negative.");
      check(t.how === undefined || HOLE_HOWS.includes(t.how), "Invalid hole break mode.");
      check(t.note === undefined || typeof t.note === "string", "Trial note must be text.");
      return { loadN, how: t.how ?? HOLE_HOWS[0], note: t.note ?? "" };
    });
  }

  const tens = raw.tension ?? { widths: [], trials: {} };
  check(tens && typeof tens === "object" && Array.isArray(tens.widths) && tens.trials && typeof tens.trials === "object", "Invalid tension test structure.");
  const tWidths = tens.widths.map(v => { check(num(v) > 0, "Tension strip width must be positive."); return v; });
  const tensTrials = {};
  for (const [k, arr] of Object.entries(tens.trials)) {
    check(typeof k === "string" && Array.isArray(arr), "Invalid tension trial bucket.");
    tensTrials[k] = arr.map(t => {
      check(t && typeof t === "object", "Invalid tension trial row.");
      const loadN = t.loadN === undefined ? 0 : num(t.loadN);
      check(loadN >= 0, "Trial load must be non-negative.");
      check(t.note === undefined || typeof t.note === "string", "Trial note must be text.");
      return { loadN, note: t.note ?? "" };
    });
  }

  return {
    compression: { lengths, widths, trials: compTrials },
    hole: { offsets, trials: holeTrials },
    tension: { widths: tWidths, trials: tensTrials }
  };
}
