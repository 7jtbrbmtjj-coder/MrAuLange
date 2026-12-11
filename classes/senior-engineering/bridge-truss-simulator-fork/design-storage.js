async function saveDesign(saveAs) {
  captureHistory();
  if (linkedHandle && !saveAs) {
    try {
      if (await linkedHandle.queryPermission({ mode: "readwrite" }) !== "granted")
        await linkedHandle.requestPermission({ mode: "readwrite" });
      if (await linkedHandle.queryPermission({ mode: "readwrite" }) === "granted") {
        const w = await linkedHandle.createWritable();
        await w.write(historyPayload(true));
        await w.close();
        state.dirtyTests = false;
        setDesignFileName(linkedHandle.name);
        saveMemoryAutosave();
        return;
      }
    } catch (e) {}
  }
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: designFileName || memorySourceName || "bridge-design.json", types: filePickerTypes() });
      const w = await handle.createWritable();
      await w.write(historyPayload(true));
      await w.close();
      state.dirtyTests = false;
      await linkHandle(handle, false);
      setDesignFileName(handle.name);
      saveMemoryAutosave();
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  if (!canAutosaveToFile() && !warnedNoFsApi) {
    warnedNoFsApi = true;
    alert("This browser (e.g. Brave, which disables File System Access by default) can't write into an existing file. Each Save downloads a new copy, and your work is kept in this browser's memory and restored when you reopen the page. For true autosave-to-file, enable brave://flags/#file-system-access-api or use Chrome/Edge.");
  }
  const url = URL.createObjectURL(new Blob([historyPayload(true)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "bridge-design.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  setDesignFileName("bridge-design.json");
  state.dirtyTests = false;
  saveMemoryAutosave();
}

function refreshSettingInputs() {
  for (const [key, id] of Object.entries(SETTING_INPUTS)) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = Boolean(state.settings[key]);
    else if (DISTANCE_SETTING_SPECS[key]) {
      if (key === "kerfOffset") setKerfOffsetInput(el, state.settings[key], DISTANCE_SETTING_SPECS[key]);
      else setDistanceInput(el, state.settings[key], DISTANCE_SETTING_SPECS[key]);
    } else if (key === "gramsPerCm2") el.value = state.settings[key] || "";
    else el.value = state.settings[key];
  }
  refreshCrossMemberSettingsInputs();
  const v3GapEl = document.getElementById("v3Gap");
  if (v3GapEl) setDistanceInput(v3GapEl, state.settings.sideGap, DISTANCE_SETTING_SPECS.sideGap);
  updateDistanceUnitLabels();
  document.getElementById("loadMultVal").textContent = `${state.settings.loadMultiplier.toFixed(1)}x`;
  document.documentElement.style.setProperty("--print-sheet-width", state.settings.sheetWidth + "in");
  document.documentElement.style.setProperty("--print-sheet-height", state.settings.sheetHeight + "in");
}

function loadDesign(text) {
  const data = JSON.parse(text);
  const check = (ok, msg = "This is not a valid bridge design file.") => { if (!ok) throw new Error(msg); };
  check(data && data.format === "truss-design" && Array.isArray(data.nodes) && Array.isArray(data.members));
  const num = (v, msg = "Invalid number in design file.") => { check(Number.isFinite(v), msg); return v; };

  const nodeIds = new Set();
  const nodes = data.nodes.map(n => {
    check(n && /^N\d+$/.test(n.id) && !nodeIds.has(n.id) && ["pin", "roller", "none"].includes(n.support));
    nodeIds.add(n.id);
    return { ...n, x: num(n.x), y: num(n.y), fx: num(n.fx), fy: num(n.fy) };
  });
  const memberIds = new Set();
  const members = data.members.map(m => {
    check(m && /^M\d+$/.test(m.id) && !memberIds.has(m.id) && nodeIds.has(m.a) && nodeIds.has(m.b) && m.a !== m.b);
    memberIds.add(m.id);
    const legacyWidth = num(m.width ?? m.bodyWidth);
    const bodyWidth = m.endDiameter === undefined
      ? Math.min(num(m.bodyWidth ?? legacyWidth), 2 * legacyWidth)
      : num(m.bodyWidth ?? m.width);
    check(bodyWidth > 0 && num(m.tensileN) > 0 && num(m.compressiveN) > 0);
    const legacyEndOffset = m.endOffset === undefined ? legacyWidth / 2 : num(m.endOffset);
    check(legacyEndOffset > 0);
    const endDiameter = m.endDiameter === undefined
      ? Math.max(MIN_END_DIAMETER, 2 * Math.max(legacyEndOffset, bodyWidth / 2))
      : num(m.endDiameter);
    check(endDiameter >= Math.max(MIN_END_DIAMETER, bodyWidth), `End Diameter cannot be smaller than Body Width or ${formatDistanceWithUnit(MIN_END_DIAMETER)}.`);
    if (m.filletR !== undefined) check(num(m.filletR) >= 0);
    const member = { ...m, bodyWidth, endDiameter };
    delete member.width;
    delete member.endOffset;
    return { ...member, forceN: 0, pctCap: 0, state: "zero", failed: false, noData: false, canHoldSingleN: null, weakPoint: "" };
  });

  const validatedTestData = validateAndCloneTestData(data.testData, check, num);

  const saved = { ...(data.settings || {}) };
  if (saved.partSpacing == null && saved.kerfGap != null) saved.partSpacing = saved.kerfGap;
  if (saved.layoutMode == null && saved.sharedLineCutting != null) saved.layoutMode = saved.sharedLineCutting ? "shared-line" : "no-overlap";
  delete saved.kerfGap;
  delete saved.sharedLineCutting;
  for (const key of ["labStrength", "holeDiameter", "shearStrength"]) delete saved[key];

  const nextSettings = { ...state.settings };
  if (saved.crossCenterWidth === undefined) nextSettings.crossCenterWidth = DEFAULT_CROSS_CENTER_W;
  if (saved.crossTenonWidth === undefined) nextSettings.crossTenonWidth = DEFAULT_CROSS_TENON_W;
  if (saved.tenonClearance === undefined) nextSettings.tenonClearance = DEFAULT_TENON_CLEARANCE_IN;
  for (const key of Object.keys(nextSettings)) {
    const v = saved[key];
    if (typeof v !== typeof nextSettings[key]) continue;
    if (typeof v === "number" && !Number.isFinite(v)) continue;
    if (key === "supportToolType" && !["pin", "roller", "none"].includes(v)) continue;
    nextSettings[key] = v;
  }
  nextSettings.defaultWidth = Math.max(MIN_BODY_WIDTH, Number(nextSettings.defaultWidth) || 0.5);
  nextSettings.crossCenterWidth = Math.min(MAX_CROSS_WIDTH_IN, Math.max(MIN_CROSS_CENTER_WIDTH_IN, Number(nextSettings.crossCenterWidth) || DEFAULT_CROSS_CENTER_W));
  nextSettings.crossTenonWidth = Math.min(nextSettings.crossCenterWidth, Math.max(MIN_CROSS_TENON_WIDTH_IN, Number(nextSettings.crossTenonWidth) || DEFAULT_CROSS_TENON_W));
  nextSettings.tenonClearance = Math.min(MAX_TENON_CLEARANCE_IN, Math.max(0, Number(nextSettings.tenonClearance) || 0));
  nextSettings.gridSize = Math.min(11, Math.max(0.05, nextSettings.gridSize));
  nextSettings.boardCount = Math.max(1, Math.round(nextSettings.boardCount));
  nextSettings.partSpacing = Math.min(1, Math.max(0, Number(nextSettings.partSpacing) || 0));
  nextSettings.kerfOffset = Math.max(0, Number(nextSettings.kerfOffset) || 0);
  nextSettings.gramsPerCm2 = Math.max(0, Number(nextSettings.gramsPerCm2) || 0);
  if (!["no-overlap", "shared-line"].includes(nextSettings.layoutMode)) nextSettings.layoutMode = "no-overlap";
  nextSettings.sheetWidth = Math.min(96, Math.max(1, Number(nextSettings.sheetWidth) || DEFAULT_SHEET_WIDTH_IN));
  nextSettings.sheetHeight = Math.min(96, Math.max(1, Number(nextSettings.sheetHeight) || DEFAULT_SHEET_HEIGHT_IN));
  if (nextSettings.useTestData) nextSettings.thickness = SHEET_THICKNESS;

  const nextNum = ids => Math.max(0, ...[...ids].map(id => Number(id.slice(1)))) + 1;
  state.settings = nextSettings;
  state.settings.kerfOffset = Math.min(
    DISTANCE_SETTING_SPECS.kerfOffset.max,
    state.settings.kerfOffset
  );
  state.testData = validatedTestData;
  state.nodes = nodes;
  state.members = members;
  state.nextNodeNum = nextNum(nodeIds);
  state.nextMemberNum = nextNum(memberIds);
  state.ui.selectedNodeId = null;
  state.ui.selectedMemberId = null;
  state.ui.memberStartNodeId = null;
  absorbHistory(data.history);
  lastDesignJson = designContent();
  lastSavedAt = data.savedAt || new Date().toISOString();
  state.dirtyTests = false;
  refreshSettingInputs();
  solveAndUpdate();
}

window.addEventListener("beforeunload", e => {
  if (autosaveTimer) { clearTimeout(autosaveTimer); saveAutosave(); }
  if (!state.dirtyTests) return;
  e.preventDefault();
  e.returnValue = "";
});

document.getElementById("saveDesignBtn").addEventListener("click", () => saveDesign(false));
document.getElementById("saveAsDesignBtn").addEventListener("click", () => saveDesign(true));
const loadInput = document.getElementById("loadDesignInput");
document.getElementById("loadDesignBtn").addEventListener("click", async () => {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: filePickerTypes() });
      await linkHandle(handle, true);
    } catch (e) {}
    return;
  }
  loadInput.click();
});
window.addEventListener("dragover", e => e.preventDefault());
window.addEventListener("drop", async e => {
  e.preventDefault();
  const item = [...(e.dataTransfer ? e.dataTransfer.items : [])].find(it => it.kind === "file");
  if (!item) return;
  try {
    if (item.getAsFileSystemHandle) {
      const handle = await item.getAsFileSystemHandle();
      if (handle && await linkHandle(handle, true)) return;
    }
  } catch (err) {}
  const file = item.getAsFile();
  if (!file) return;
  try {
    loadDesign(await file.text());
    setDesignFileName(file.name);
  } catch (err) {
    alert(`Could not load "${file.name}". ${err.message}`);
  }
});
loadInput.addEventListener("change", async () => {
  const file = loadInput.files[0];
  loadInput.value = "";
  if (!file) return;
  try {
    loadDesign(await file.text());
    setDesignFileName(file.name);
  } catch (err) {
    alert(`Could not load "${file.name}". ${err.message}`);
  }
});

const historyModal = document.getElementById("historyModal");
function fmtHistTime(iso) {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString() : "unknown time";
}
function histSummary(s) {
  const td = s.testData || {};
  const count = cat => { const t = td[cat] && td[cat].trials; return t ? Object.values(t).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0) : 0; };
  const trials = count("compression") + count("hole") + count("tension");
  return `${s.nodes.length} node(s) · ${s.members.length} member(s) · ${trials} test trial(s)`;
}
function histRow(s) {
  const row = document.createElement("div");
  row.className = "hist-row";
  const meta = document.createElement("div");
  const when = document.createElement("div");
  when.textContent = fmtHistTime(s.savedAt);
  const sub = document.createElement("div");
  sub.className = "hist-meta";
  sub.textContent = histSummary(s);
  meta.appendChild(when);
  meta.appendChild(sub);
  const btn = document.createElement("button");
  btn.textContent = "Restore";
  btn.addEventListener("click", () => {
    captureHistory(true);
    try {
      loadDesign(JSON.stringify({ ...s, history: historyObject() }));
      historyModal.classList.remove("open");
    } catch (err) {
      alert(`Could not restore this snapshot. ${err.message}`);
    }
  });
  row.appendChild(meta);
  row.appendChild(btn);
  return row;
}
function renderHistory() {
  const list = document.getElementById("historyList");
  list.innerHTML = "";
  const title = txt => { const h = document.createElement("div"); h.className = "hist-sub"; h.textContent = txt; return h; };
  const empty = txt => { const p = document.createElement("div"); p.className = "hist-empty"; p.textContent = txt; return p; };
  if (!recentSnaps.length && !checkpointSnaps.length) {
    list.appendChild(empty("No history yet. A snapshot is kept here every time your design changes, plus a durable checkpoint every 10 minutes of work."));
    return;
  }
  list.appendChild(title(`Checkpoints — every 10 minutes of work (keeping ${HISTORY_CHECKPOINT_CAP})`));
  if (!checkpointSnaps.length) {
    list.appendChild(empty("None yet — the first appears with your first edit, then one every 10 minutes of work."));
  } else checkpointSnaps.forEach(s => list.appendChild(histRow(s)));
  list.appendChild(title(`Recent snapshots — every change (keeping ${HISTORY_RECENT_CAP})`));
  recentSnaps.forEach(s => list.appendChild(histRow(s)));
}
document.getElementById("historyBtn").addEventListener("click", () => {
  renderHistory();
  historyModal.classList.add("open");
});
document.getElementById("historyCloseBtn").addEventListener("click", () => historyModal.classList.remove("open"));
historyModal.addEventListener("click", e => { if (e.target === historyModal) historyModal.classList.remove("open"); });

function createDefaultBridge() {
  const h = Math.sqrt(27);
  const points = [
    [0, 0, "pin"],
    [3, h, "none"],
    [6, 0, "none"],
    [9, h, "none"],
    [12, 0, "roller"]
  ];
  state.nodes = points.map(([x, y, support], i) => ({
    id: `N${i + 1}`, x, y, support,
    fx: 0, fy: i === 2 ? state.settings.defaultLoadY : 0,
    rx: 0, ry: 0, ux: 0, uy: 0
  }));
  const connections = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 2], [2, 4], [1, 3]];
  const defaultBodyWidth = Math.max(MIN_BODY_WIDTH, Number(state.settings.defaultWidth) || 0.5);
  state.members = connections.map(([a, b], i) => ({
    id: `M${i + 1}`,
    a: state.nodes[a].id,
    b: state.nodes[b].id,
    bodyWidth: defaultBodyWidth,
    endDiameter: defaultMemberEndDiameterIn(defaultBodyWidth),
    tensileN: Number(state.settings.defaultTensileN) || 500,
    compressiveN: Number(state.settings.defaultCompressiveN) || 300,
    forceN: 0, state: "zero", pctCap: 0, failed: false,
    noData: false, canHoldSingleN: null, weakPoint: ""
  }));
  state.nextNodeNum = state.nodes.length + 1;
  state.nextMemberNum = state.members.length + 1;
  state.ui.selectedNodeId = null;
  state.ui.selectedMemberId = null;
  state.ui.memberStartNodeId = null;
}

window.addEventListener("resize", resizeCanvas);
if (!restoreAutosave()) {
  createDefaultBridge();
  lastDesignJson = designContent();
  lastSavedAt = new Date().toISOString();
}
updateFileNameBadge();
updateFileLinkUi();
refreshSettingInputs();
updateDistanceUnitLabels();
document.documentElement.style.setProperty("--print-sheet-width", state.settings.sheetWidth + "in");
document.documentElement.style.setProperty("--print-sheet-height", state.settings.sheetHeight + "in");
resizeCanvas();
solveAndUpdate();
