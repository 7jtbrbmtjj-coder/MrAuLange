const canvas = document.getElementById("trussCanvas");
const ctx = canvas.getContext("2d");
const SHEET_THICKNESS = 0.125;
const MATCH_TOL_IN = 0.01;
const DEFAULT_MEMBER_HOLE_DIAM_IN = 0.30;
const DEFAULT_CROSS_CENTER_W = 0.5;
const DEFAULT_CROSS_TENON_W = 0.25;
const DEFAULT_TENON_CLEARANCE_IN = DEFAULT_MEMBER_HOLE_DIAM_IN - Math.hypot(DEFAULT_CROSS_TENON_W, SHEET_THICKNESS);
const MIN_HOLE_EDGE_OFFSET_IN = 0.001;
const MIN_CROSS_CENTER_WIDTH_IN = 0.125;
const MIN_CROSS_TENON_WIDTH_IN = 0.0625;
const MAX_CROSS_WIDTH_IN = 4;
const MAX_TENON_CLEARANCE_IN = 1;
const CROSS_PIN_SLOT_WIDTH = 0.125;
const CROSS_PIN_SLOT_LENGTH = 0.2;
const CROSS_PIN_SLOT_R = CROSS_PIN_SLOT_WIDTH / 2;
const CROSS_END_EXTENSION = 0.35;
const CROSS_PIN_INSET = 0.3;
const DEFAULT_SPACER_OUTER_DIAM = 0.5;
const SPACER_WALL_THICKNESS_IN = (DEFAULT_SPACER_OUTER_DIAM - DEFAULT_MEMBER_HOLE_DIAM_IN) / 2;
const TAPER_PIN_LEN = 0.9;
const TAPER_PIN_WIDE = 0.22;
const TAPER_PIN_TIP = 0.03;
const DEFAULT_SHEET_WIDTH_IN = 12;
const DEFAULT_SHEET_HEIGHT_IN = 12;
const TEST_SPECIMEN_DIMENSIONS = {
  compression: {
    defaultLengthsIn: [3, 6, 9],
    defaultWidthsIn: [0.25, 0.5, 0.75]
  },
  tension: {
    lengthIn: 4,
    endWidthIn: 0.5,
    minimumGaugeWidthIn: 0.125,
    shoulderStartIn: 1,
    gaugeStartIn: 1.5,
    gaugeEndIn: 2.5,
    shoulderEndIn: 3,
    shoulderSegments: 16,
    defaultWidthsIn: [0.125, 0.25]
  },
  hole: {
    lengthIn: 3,
    bodyWidthIn: 0.5,
    profileSegments: 24,
    defaultCenterOffsetIn: 0.25,
    defaultCenterOffsetsIn: [0.25, 0.375, 0.5]
  }
};
const HOLE_HOWS = ["Split beside hole", "Tore out end", "Tab broke", "Other"];
function buildTensionSpecimenProfile(widthIn) {
  const dimensions = TEST_SPECIMEN_DIMENSIONS.tension;
  const width = Math.max(dimensions.minimumGaugeWidthIn, Number(widthIn) || dimensions.endWidthIn);
  const halfWidth = width / 2;
  if (width >= dimensions.endWidthIn) return [[0, halfWidth], [dimensions.lengthIn, halfWidth]];

  const endHalfWidth = dimensions.endWidthIn / 2;
  const profile = [[0, endHalfWidth], [dimensions.shoulderStartIn, endHalfWidth]];
  const addShoulder = (x0, y0, x1, y1) => {
    const controlX = (x0 + x1) / 2;
    for (let i = 1; i <= dimensions.shoulderSegments; i++) {
      const t = i / dimensions.shoulderSegments;
      const mt = 1 - t;
      profile.push([
        mt ** 3 * x0 + 3 * mt ** 2 * t * controlX + 3 * mt * t ** 2 * controlX + t ** 3 * x1,
        mt ** 3 * y0 + 3 * mt ** 2 * t * y0 + 3 * mt * t ** 2 * y1 + t ** 3 * y1
      ]);
    }
  };
  addShoulder(dimensions.shoulderStartIn, endHalfWidth, dimensions.gaugeStartIn, halfWidth);
  profile.push([dimensions.gaugeEndIn, halfWidth]);
  addShoulder(dimensions.gaugeEndIn, halfWidth, dimensions.shoulderEndIn, endHalfWidth);
  profile.push([dimensions.lengthIn, endHalfWidth]);
  return profile;
}
function holeToEdgeDistanceFromCenterOffset(centerOffsetIn) {
  return centerOffsetIn - memberHoleRadiusIn();
}
function centerOffsetFromHoleToEdgeDistance(distanceIn) {
  return distanceIn + memberHoleRadiusIn();
}
const INCHES_TO_MILLIMETERS = 25.4;
const DISTANCE_UNIT_KEY = "trussDistanceUnits";
let distanceUnit = "metric";
try {
  if (localStorage.getItem(DISTANCE_UNIT_KEY) === "imperial") distanceUnit = "imperial";
} catch (e) {}

function distanceScale(unit = distanceUnit) {
  return unit === "metric" ? INCHES_TO_MILLIMETERS : 1;
}
function toDisplayDistance(inches, unit = distanceUnit) {
  return inches * distanceScale(unit);
}
function fromDisplayDistance(value, unit = distanceUnit) {
  return Number(value) / distanceScale(unit);
}
function distanceUnitLabel(unit = distanceUnit) {
  return unit === "metric" ? "mm" : "in";
}
function kerfCalibrationSideIn(unit = distanceUnit) {
  return unit === "imperial" ? 0.5 : 10 / INCHES_TO_MILLIMETERS;
}
function kerfCalibrationDimensionLabel(unit = distanceUnit) {
  return unit === "imperial" ? '1/2" × 1/2"' : "10 mm × 10 mm";
}
function distanceDigits(unit = distanceUnit) {
  return unit === "metric" ? 1 : 3;
}
function formatDistance(inches, digits = distanceDigits()) {
  const factor = 10 ** digits;
  const scaled = toDisplayDistance(inches) * factor;
  const rounded = Math.sign(scaled) * Math.round(Math.abs(scaled) + Number.EPSILON * Math.max(1, Math.abs(scaled)));
  return (rounded / factor).toFixed(digits);
}
function formatDistanceWithUnit(inches, digits = distanceDigits()) {
  return `${formatDistance(inches, digits)} ${distanceUnitLabel()}`;
}
function formatDistanceInput(inches) {
  return formatDistance(inches, 3);
}
function kerfOffsetDigits() {
  return distanceUnit === "metric" ? 2 : 4;
}
function formatKerfOffset(inches) {
  return formatDistance(inches, kerfOffsetDigits());
}
function formatKerfOffsetWithUnit(inches) {
  return `${formatKerfOffset(inches)} ${distanceUnitLabel()}`;
}
function setDistanceInput(input, inches, { min, max, step } = {}) {
  input.value = formatDistanceInput(inches);
  if (min !== undefined) input.min = formatDistanceInput(min);
  if (max !== undefined) input.max = formatDistanceInput(max);
  if (step !== undefined && step !== "any") input.step = formatDistanceInput(step);
}
function setKerfOffsetInput(input, inches, { min, max, step } = {}) {
  input.value = formatKerfOffset(inches);
  if (min !== undefined) input.min = formatKerfOffset(min);
  if (max !== undefined) input.max = formatKerfOffset(max);
  if (step !== undefined) input.step = step === "any" ? "any" : formatKerfOffset(step);
}
function setDistanceInputConstraints(input, { min, max, step } = {}) {
  if (min !== undefined) input.min = formatDistanceInput(min);
  if (max !== undefined) input.max = formatDistanceInput(max);
  if (step !== undefined && step !== "any") input.step = formatDistanceInput(step);
}
function updateDistanceUnitLabels() {
  document.querySelectorAll("[data-distance-unit-label]").forEach(el => {
    el.textContent = distanceUnitLabel();
  });
  document.getElementById("metricUnitsBtn").setAttribute("aria-pressed", String(distanceUnit === "metric"));
  document.getElementById("imperialUnitsBtn").setAttribute("aria-pressed", String(distanceUnit === "imperial"));
  document.getElementById("distanceDataUnitDescription").textContent = distanceUnit === "metric" ? "millimetres" : "inches";
  document.getElementById("tensionWidthUnitDescription").textContent = distanceUnit === "metric" ? "millimetres" : "inches";
  document.getElementById("sheetThicknessLabel").textContent = formatDistanceWithUnit(SHEET_THICKNESS);
  document.getElementById("holeTestDiameterLabel").textContent = formatDistanceWithUnit(memberHoleDiameterIn());
  document.getElementById("testDataThicknessLabel").textContent = formatDistanceWithUnit(SHEET_THICKNESS);
  const v3ThicknessLabel = document.getElementById("v3ThicknessLabel");
  if (v3ThicknessLabel) v3ThicknessLabel.textContent = formatDistanceWithUnit(SHEET_THICKNESS);
  document.getElementById("newCompLenInput").placeholder = `new length (${distanceUnitLabel()})`;
  document.getElementById("newCompWidInput").placeholder = `new width (${distanceUnitLabel()})`;
  document.getElementById("newHoleToEdgeDistanceInput").placeholder = `hole-to-edge distance (${distanceUnitLabel()})`;
  document.getElementById("newTensWidthInput").placeholder = `new strip width (${distanceUnitLabel()})`;
  setDistanceInputConstraints(document.getElementById("newCompLenInput"), { min: 0.01 });
  setDistanceInputConstraints(document.getElementById("newCompWidInput"), { min: 0.01 });
  setDistanceInputConstraints(document.getElementById("newHoleToEdgeDistanceInput"), { min: 0.001 });
  setDistanceInputConstraints(document.getElementById("newTensWidthInput"), { min: 0.01 });
}

function setDistanceUnit(unit) {
  if (unit !== "metric" && unit !== "imperial") return;
  if (distanceUnit === unit) return;
  distanceUnit = unit;
  try { localStorage.setItem(DISTANCE_UNIT_KEY, unit); } catch (e) {}
  updateDistanceUnitLabels();
  refreshSettingInputs();
  solveAndUpdate();
  if (document.getElementById("testDataModal").classList.contains("open")) renderTestDataModal();
  if (document.getElementById("cutLayoutModal").classList.contains("open")) renderCutLayoutModal();
  const trialDialog = document.getElementById("trialDialog");
  if (trialDialog.open && activeTrialCtx) {
    const { kind, key } = activeTrialCtx;
    if (kind === "comp") {
      const [length, width] = key.split("|").map(Number);
      activeTrialCtx.label = `Compression: ${formatDistanceWithUnit(length)} × ${formatDistanceWithUnit(width)}`;
    } else if (kind === "hole") {
      const distance = holeToEdgeDistanceFromCenterOffset(Number(key));
      activeTrialCtx.label = distance > 0
        ? `Hole tear-out: ${formatDistanceWithUnit(distance)} hole-to-edge distance`
        : "Hole tear-out: stored offset is too small for the current hole diameter";
    } else {
      activeTrialCtx.label = `Tension: ${formatDistanceWithUnit(Number(key))} strip width`;
    }
    renderTrialRows();
  }
  if (window.update3DDistanceDisplay) window.update3DDistanceDisplay();
}

function createDefaultTestData() {
  return {
    compression: {
      lengths: [...TEST_SPECIMEN_DIMENSIONS.compression.defaultLengthsIn],
      widths: [...TEST_SPECIMEN_DIMENSIONS.compression.defaultWidthsIn],
      trials: {}
    },
    hole: {
      offsets: [...TEST_SPECIMEN_DIMENSIONS.hole.defaultCenterOffsetsIn],
      trials: {}
    },
    tension: {
      widths: [...TEST_SPECIMEN_DIMENSIONS.tension.defaultWidthsIn],
      trials: {}
    }
  };
}

const state = {
  nodes: [],
  members: [],
  nextNodeNum: 1,
  nextMemberNum: 1,
  dirtyTests: false,
  testData: createDefaultTestData(),
  solver: {
    valid: false,
    failedMembers: [],
    noDataMembers: [],
    message: "Add nodes, members, supports (1 Pin + 1 Roller), and loads to solve."
  },
  settings: {
    useTestData: false,
    snap: true,
    gridSize: 0.5,
    supportToolType: "pin",
    loadMultiplier: 1.0,
    thickness: SHEET_THICKNESS,
    sideGap: 2.0,
    crossCenterWidth: DEFAULT_CROSS_CENTER_W,
    crossTenonWidth: DEFAULT_CROSS_TENON_W,
    tenonClearance: DEFAULT_TENON_CLEARANCE_IN,
    elasticModulus: 1500000,
    defaultLoadY: -100,
    deflectScale: 40,
    defaultWidth: 0.5,
    defaultTensileN: 500,
    defaultCompressiveN: 300,
    showForces: true,
    showReactions: true,
    showDeflection: true,
    boardCount: 1,
    sheetWidth: DEFAULT_SHEET_WIDTH_IN,
    sheetHeight: DEFAULT_SHEET_HEIGHT_IN,
    partSpacing: 0.0625,
    kerfOffset: 0,
    gramsPerCm2: 0,
    layoutMode: "no-overlap"
  },
  ui: {
    tool: "select",
    selectedNodeId: null,
    selectedMemberId: null,
    memberStartNodeId: null,
    draggingNodeId: null,
    isPanning: false,
    panStartScreen: { x: 0, y: 0 },
    panStartWorldOffset: { x: 0, y: 0 },
    baseScale: 40,
    zoom: 1,
    originX: -4,
    originY: 14,
    cursorWorld: { x: 0, y: 0 }
  }
};

function activeSheetThicknessIn() {
  return state.settings.useTestData
    ? SHEET_THICKNESS
    : Math.max(0.01, Number(state.settings.thickness) || SHEET_THICKNESS);
}
function crossCenterWidthIn() {
  return Number(state.settings.crossCenterWidth) || DEFAULT_CROSS_CENTER_W;
}
function crossTenonWidthIn() {
  return Number(state.settings.crossTenonWidth) || DEFAULT_CROSS_TENON_W;
}
function tenonClearanceIn() {
  return Math.max(0, Number(state.settings.tenonClearance) || 0);
}
function memberHoleDiameterIn() {
  return Math.hypot(crossTenonWidthIn(), activeSheetThicknessIn()) + tenonClearanceIn();
}
function memberHoleRadiusIn() {
  return memberHoleDiameterIn() / 2;
}
function spacerOuterDiameterIn() {
  return Math.max(DEFAULT_SPACER_OUTER_DIAM, memberHoleDiameterIn() + 2 * SPACER_WALL_THICKNESS_IN);
}
function spacerOuterRadiusIn() {
  return spacerOuterDiameterIn() / 2;
}
function minimumMemberEndDiameterIn(bodyWidth) {
  return Math.max(
    MIN_END_DIAMETER,
    bodyWidth,
    memberHoleDiameterIn() + 2 * MIN_HOLE_EDGE_OFFSET_IN
  );
}
function defaultMemberEndDiameterIn(bodyWidth) {
  const defaultEndDiameter = Math.max(MIN_END_DIAMETER, bodyWidth);
  const holeEdgeOffset = Math.max(MIN_HOLE_EDGE_OFFSET_IN, (defaultEndDiameter - DEFAULT_MEMBER_HOLE_DIAM_IN) / 2);
  return Math.max(minimumMemberEndDiameterIn(bodyWidth), memberHoleDiameterIn() + 2 * holeEdgeOffset);
}
updateDistanceUnitLabels();

function markTestsDirty() {
  state.dirtyTests = true;
  scheduleAutosave();
}

const AUTOSAVE_KEY = "trussAutosave";
let autosaveTimer = null;
function scheduleAutosave() {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(saveAutosave, 800);
}
const HISTORY_RECENT_CAP = 20;
const HISTORY_CHECKPOINT_CAP = 20;
const HISTORY_CHECKPOINT_MS = 10 * 60 * 1000;
let recentSnaps = [];
let checkpointSnaps = [];
let lastDesignJson = null;
let lastSavedAt = null;

function designData() {
  return {
    format: "truss-design",
    version: 3,
    nodes: state.nodes,
    members: state.members,
    settings: state.settings,
    testData: state.testData
  };
}

function designPayload(pretty) {
  const data = designData();
  data.savedAt = new Date().toISOString();
  if (designFileName || memorySourceName) data.sourceName = designFileName || memorySourceName;
  return JSON.stringify(data, null, pretty ? 2 : 0);
}

function designContent() {
  const data = designData();
  data.nodes = data.nodes.map(n => ({ id: n.id, x: n.x, y: n.y, support: n.support, fx: n.fx, fy: n.fy }));
  data.members = data.members.map(m => {
    const out = { id: m.id, a: m.a, b: m.b, bodyWidth: m.bodyWidth, endDiameter: m.endDiameter, tensileN: m.tensileN, compressiveN: m.compressiveN };
    if (m.filletR !== undefined) out.filletR = m.filletR;
    return out;
  });
  return JSON.stringify(data);
}

function historyObject() {
  return { recent: recentSnaps, checkpoints: checkpointSnaps };
}

function historyPayload(pretty) {
  const data = designData();
  data.savedAt = new Date().toISOString();
  if (designFileName || memorySourceName) data.sourceName = designFileName || memorySourceName;
  data.history = historyObject();
  return JSON.stringify(data, null, pretty ? 2 : 0);
}

function captureHistory(force) {
  const now = new Date().toISOString();
  const cur = designContent();
  if (force || cur !== lastDesignJson) {
    if (lastDesignJson !== null) {
      try {
        const snap = JSON.parse(lastDesignJson);
        snap.savedAt = lastSavedAt || now;
        recentSnaps.unshift(snap);
        if (recentSnaps.length > HISTORY_RECENT_CAP) recentSnaps.length = HISTORY_RECENT_CAP;
        const newestCp = checkpointSnaps[0];
        if (force || !newestCp || Date.parse(snap.savedAt) - Date.parse(newestCp.savedAt) >= HISTORY_CHECKPOINT_MS) {
          checkpointSnaps.unshift(snap);
          if (checkpointSnaps.length > HISTORY_CHECKPOINT_CAP) checkpointSnaps.length = HISTORY_CHECKPOINT_CAP;
        }
      } catch (e) {}
    }
    lastDesignJson = cur;
  }
  lastSavedAt = now;
}

function absorbHistory(history) {
  const clean = arr => Array.isArray(arr)
    ? arr.filter(s => s && Array.isArray(s.nodes) && Array.isArray(s.members))
        .map(s => ({
          savedAt: typeof s.savedAt === "string" ? s.savedAt : new Date(0).toISOString(),
          format: "truss-design",
          version: 3,
          nodes: s.nodes,
          members: s.members,
          settings: s.settings,
          testData: s.testData
        }))
    : [];
  recentSnaps = clean(history && history.recent).slice(0, HISTORY_RECENT_CAP);
  checkpointSnaps = clean(history && history.checkpoints).slice(0, HISTORY_CHECKPOINT_CAP);
}

function saveMemoryAutosave() {
  if (designFileName) memorySourceName = designFileName;
  captureHistory();
  let payload = historyPayload(false);
  for (;;) {
    try { localStorage.setItem(AUTOSAVE_KEY, payload); break; }
    catch (e) {
      if (recentSnaps.length > 4) recentSnaps.length = Math.floor(recentSnaps.length / 2);
      else if (checkpointSnaps.length > 4) checkpointSnaps.length = Math.floor(checkpointSnaps.length / 2);
      else {
        try { localStorage.setItem(AUTOSAVE_KEY, designPayload(false)); } catch (e2) {}
        break;
      }
      payload = historyPayload(false);
    }
  }
}
function saveAutosave() {
  autosaveTimer = null;
  saveMemoryAutosave();
  writeLinkedFile();
}
function stripTheoreticalMdfTrials(testData) {
  let removed = false;
  for (const kind of ["compression", "hole", "tension"]) {
    const trials = testData?.[kind]?.trials;
    if (!trials || typeof trials !== "object") continue;
    for (const [key, list] of Object.entries(trials)) {
      if (!Array.isArray(list)) continue;
      const measured = list.filter(trial => !isTheoreticalMdfTrial(trial));
      if (measured.length !== list.length) {
        trials[key] = measured;
        removed = true;
      }
    }
  }
  return removed;
}
function hasMeasuredTestTrial(testData) {
  return ["compression", "hole", "tension"].some(kind =>
    Object.values(testData?.[kind]?.trials || {}).some(list =>
      Array.isArray(list) && list.some(trial =>
        trial && !isTheoreticalMdfTrial(trial) && Number(trial.loadN) > 0
      )
    )
  );
}
function removeTheoreticalTestDefaults(data) {
  const removedCurrent = stripTheoreticalMdfTrials(data.testData);
  let removedHistory = false;
  for (const snapshots of [data.history?.recent, data.history?.checkpoints]) {
    if (!Array.isArray(snapshots)) continue;
    for (const snapshot of snapshots) {
      removedHistory = stripTheoreticalMdfTrials(snapshot?.testData) || removedHistory;
    }
  }
  if (removedCurrent && data.settings?.useTestData && !hasMeasuredTestTrial(data.testData)) {
    data.settings.useTestData = false;
  }
  return removedCurrent || removedHistory;
}
function restoreAutosave() {
  let raw = null;
  try { raw = localStorage.getItem(AUTOSAVE_KEY); } catch (e) {}
  if (!raw) return false;
  try {
    const data = JSON.parse(raw);
    const migrated = removeTheoreticalTestDefaults(data);
    loadDesign(JSON.stringify(data));
    memorySourceName = data.sourceName || null;
    if (migrated) saveMemoryAutosave();
    return true;
  } catch (e) {
    try {
      const data = JSON.parse(raw);
      delete data.testData;
      loadDesign(JSON.stringify(data));
      return true;
    } catch (e2) {
      try { localStorage.removeItem(AUTOSAVE_KEY); } catch (e3) {}
      return false;
    }
  }
}

let linkedHandle = null;
let fileWriteBusy = false;
let fileWritePending = false;

function filePickerTypes() {
  return [{ description: "Bridge design", accept: { "application/json": [".json"] } }];
}

async function writeLinkedFile() {
  if (!linkedHandle) return;
  if (fileWriteBusy) { fileWritePending = true; return; }
  fileWriteBusy = true;
  try {
    if (await linkedHandle.queryPermission({ mode: "readwrite" }) === "granted") {
      const w = await linkedHandle.createWritable();
      await w.write(historyPayload(true));
      await w.close();
    }
  } catch (e) {
  } finally {
    fileWriteBusy = false;
    if (fileWritePending) { fileWritePending = false; writeLinkedFile(); }
  }
}

async function linkHandle(handle, loadContent) {
  try {
    if (await handle.queryPermission({ mode: "readwrite" }) !== "granted")
      await handle.requestPermission({ mode: "readwrite" });
    if (await handle.queryPermission({ mode: "readwrite" }) !== "granted") return false;
    if (loadContent) {
      try {
        loadDesign(await (await handle.getFile()).text());
      } catch (err) {
        alert(`Could not load "${handle.name}". ${err.message}`);
        return false;
      }
    }
    linkedHandle = handle;
    setDesignFileName(handle.name);
    updateFileLinkUi();
    return true;
  } catch (e) {
    return false;
  }
}

function canAutosaveToFile() {
  return typeof window.showSaveFilePicker === "function";
}
let warnedNoFsApi = false;
function updateFileLinkUi() {
  const chip = document.getElementById("fileLinkStatus");
  if (!chip) return;
  if (linkedHandle) {
    chip.textContent = `Autosaving to ${linkedHandle.name}`;
    chip.hidden = false;
  } else if (!canAutosaveToFile()) {
    chip.textContent = "Autosave-to-file unavailable in this browser — Save downloads a copy; work is kept in this browser";
    chip.hidden = false;
  } else {
    chip.hidden = true;
  }
}

let designFileName = null;
let memorySourceName = null;
function setDesignFileName(name) {
  designFileName = name || null;
  updateFileNameBadge();
}
function updateFileNameBadge() {
  const el = document.getElementById("designFileName");
  if (el) el.textContent = designFileName || "unsaved design";
}

function avg(arr) {
  if (!arr || !arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function nearlyEqual(a, b, tol = MATCH_TOL_IN) {
  return Math.abs(a - b) <= tol;
}

function findNearIndex(sortedList, target, tol = MATCH_TOL_IN) {
  let bestIdx = -1;
  let bestDiff = Infinity;
  for (let i = 0; i < sortedList.length; i++) {
    const d = Math.abs(sortedList[i] - target);
    if (d <= tol && d < bestDiff) {
      bestDiff = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function findSurroundingBounds(sortedList, target) {
  const vals = [...sortedList].sort((a, b) => a - b);
  if (vals.length < 2) return null;
  if (target < vals[0] - MATCH_TOL_IN || target > vals[vals.length - 1] + MATCH_TOL_IN) {
    return null;
  }
  for (let i = 0; i < vals.length - 1; i++) {
    if (target >= vals[i] - MATCH_TOL_IN && target <= vals[i + 1] + MATCH_TOL_IN) {
      return { low: vals[i], high: vals[i + 1] };
    }
  }
  return null;
}

function powerCurveInterpolate(l1, f1, l2, f2, targetL) {
  if (!(l1 > 0 && l2 > 0 && targetL > 0 && f1 > 0 && f2 > 0)) return null;
  if (Math.abs(l2 - l1) < 1e-9) return f1;
  const p = Math.log(f2 / f1) / Math.log(l2 / l1);
  return f1 * Math.pow(targetL / l1, p);
}

function linearInterpolate(x1, y1, x2, y2, targetX) {
  if (Math.abs(x2 - x1) < 1e-9) return y1;
  const t = (targetX - x1) / (x2 - x1);
  return y1 + t * (y2 - y1);
}

function getCompressionCellAverage(td, len, wid) {
  const li = findNearIndex(td.compression.lengths, len);
  const wi = findNearIndex(td.compression.widths, wid);
  if (li < 0 || wi < 0) return null;
  const key = `${td.compression.lengths[li]}|${td.compression.widths[wi]}`;
  return avg(getModelTrials(td.compression.trials[key] || [], "compression").map(t => Number(t.loadN)));
}

function isTheoreticalMdfTrial(trial) {
  return Boolean(trial && typeof trial.note === "string" && trial.note.startsWith("[THEORETICAL MDF]"));
}

function hasTheoreticalMdfEstimate(trials) {
  return trials.some(isTheoreticalMdfTrial);
}

function getModelTrials(trials, kind) {
  const valid = trials.filter(t => {
    const loadN = Number(t.loadN);
    return Number.isFinite(loadN) && loadN > 0 &&
      (kind !== "hole" || (t.how !== "Tab broke" && t.how !== "Other"));
  });
  const measured = valid.filter(t => !isTheoreticalMdfTrial(t));
  return measured.length ? measured : valid;
}

function predictCompression(td, lengthIn, widthIn) {
  if (!(lengthIn > 0 && widthIn > 0)) {
    return { capacityN: null, status: "no-data", reason: "No data — run Compression test" };
  }
  const exact = getCompressionCellAverage(td, lengthIn, widthIn);
  if (exact != null) {
    const li = findNearIndex(td.compression.lengths, lengthIn);
    const wi = findNearIndex(td.compression.widths, widthIn);
    const key = `${td.compression.lengths[li]}|${td.compression.widths[wi]}`;
    const theoretical = hasTheoreticalMdfEstimate(getModelTrials(td.compression.trials[key] || [], "compression"));
    return {
      capacityN: exact,
      status: theoretical ? "estimated" : "tested",
      reason: theoretical ? "Compression (theoretical estimate)" : "Compression (tested)"
    };
  }

  const lengths = [...td.compression.lengths].sort((a, b) => a - b);
  const widths = [...td.compression.widths].sort((a, b) => a - b);
  const exactLenIdx = findNearIndex(lengths, lengthIn);
  const exactWidIdx = findNearIndex(widths, widthIn);

  if (exactLenIdx >= 0) {
    const wBounds = findSurroundingBounds(widths, widthIn);
    if (!wBounds) {
      return { capacityN: null, status: "no-data", reason: "No data — test wider/narrower Compression strip" };
    }
    const y1 = getCompressionCellAverage(td, lengths[exactLenIdx], wBounds.low);
    const y2 = getCompressionCellAverage(td, lengths[exactLenIdx], wBounds.high);
    if (y1 == null || y2 == null) {
      return { capacityN: null, status: "no-data", reason: "No data — run Compression test" };
    }
    return {
      capacityN: linearInterpolate(wBounds.low, y1, wBounds.high, y2, widthIn),
      status: "estimated",
      reason: "Compression (est. width)"
    };
  }

  if (exactWidIdx >= 0) {
    const lBounds = findSurroundingBounds(lengths, lengthIn);
    if (!lBounds) {
      return { capacityN: null, status: "no-data", reason: "No data — test shorter/longer Compression length" };
    }
    const y1 = getCompressionCellAverage(td, lBounds.low, widths[exactWidIdx]);
    const y2 = getCompressionCellAverage(td, lBounds.high, widths[exactWidIdx]);
    if (y1 == null || y2 == null) {
      return { capacityN: null, status: "no-data", reason: "No data — run Compression test" };
    }
    const val = powerCurveInterpolate(lBounds.low, y1, lBounds.high, y2, lengthIn);
    if (val == null) {
      return { capacityN: null, status: "no-data", reason: "No data — run Compression test" };
    }
    return {
      capacityN: val,
      status: "estimated",
      reason: "Compression (est. length)"
    };
  }

  const lBounds = findSurroundingBounds(lengths, lengthIn);
  const wBounds = findSurroundingBounds(widths, widthIn);
  if (!lBounds || !wBounds) {
    return { capacityN: null, status: "no-data", reason: "No data — run Compression test in range" };
  }

  const cLowLow = getCompressionCellAverage(td, lBounds.low, wBounds.low);
  const cHighLow = getCompressionCellAverage(td, lBounds.high, wBounds.low);
  const cLowHigh = getCompressionCellAverage(td, lBounds.low, wBounds.high);
  const cHighHigh = getCompressionCellAverage(td, lBounds.high, wBounds.high);
  if ([cLowLow, cHighLow, cLowHigh, cHighHigh].some(v => v == null)) {
    return { capacityN: null, status: "no-data", reason: "No data — test all 4 surrounding Compression sizes" };
  }

  const atLowW = powerCurveInterpolate(lBounds.low, cLowLow, lBounds.high, cHighLow, lengthIn);
  const atHighW = powerCurveInterpolate(lBounds.low, cLowHigh, lBounds.high, cHighHigh, lengthIn);
  if (atLowW == null || atHighW == null) {
    return { capacityN: null, status: "no-data", reason: "No data — run Compression test" };
  }
  return {
    capacityN: linearInterpolate(wBounds.low, atLowW, wBounds.high, atHighW, widthIn),
    status: "estimated",
    reason: "Compression (est. L & W)"
  };
}

function predictHoleStrength(td, endOffsetIn) {
  let hasTabBreak = false;
  const perOffsetStrengths = [];

  for (const off of td.hole.offsets) {
    const key = String(off);
    const rawTrials = td.hole.trials[key] || [];
    if (rawTrials.some(t => t.how === "Tab broke")) hasTabBreak = true;
    const trials = getModelTrials(rawTrials, "hole");
    const area = 2 * (off - memberHoleRadiusIn()) * SHEET_THICKNESS;
    if (trials.length > 0 && area > 1e-9) {
      perOffsetStrengths.push({
        offset: off,
        strengthPsi: avg(trials.map(t => Number(t.loadN))) / area,
        theoretical: hasTheoreticalMdfEstimate(trials)
      });
    }
  }

  if (!perOffsetStrengths.length || !(endOffsetIn > memberHoleRadiusIn())) {
    return { strengthPsi: null, capacityN: null, status: "no-data", hasTabBreak, reason: "No data — run Hole Tear-Out test" };
  }

  const sorted = [...perOffsetStrengths].sort((a, b) => a.offset - b.offset);
  const minOff = sorted[0].offset;
  const maxOff = sorted[sorted.length - 1].offset;

  if (sorted.length === 1) {
    if (!nearlyEqual(endOffsetIn, minOff)) {
      return { strengthPsi: null, capacityN: null, status: "no-data", hasTabBreak, reason: "No data — test Hole Tear-Out at this offset" };
    }
    const s = sorted[0].strengthPsi;
    const cap = s * (2 * (endOffsetIn - memberHoleRadiusIn()) * SHEET_THICKNESS);
    return { strengthPsi: s, capacityN: cap, status: sorted[0].theoretical ? "estimated" : "tested", hasTabBreak };
  }

  if (endOffsetIn < minOff - MATCH_TOL_IN || endOffsetIn > maxOff + MATCH_TOL_IN) {
    return { strengthPsi: null, capacityN: null, status: "no-data", hasTabBreak, reason: "No data — Hole-to-edge distance outside tested range" };
  }

  const exact = sorted.find(item => nearlyEqual(item.offset, endOffsetIn));
  const areaAtOffset = 2 * (endOffsetIn - memberHoleRadiusIn()) * SHEET_THICKNESS;
  if (exact) {
    return {
      strengthPsi: exact.strengthPsi,
      capacityN: exact.strengthPsi * areaAtOffset,
      status: exact.theoretical ? "estimated" : "tested",
      hasTabBreak
    };
  }

  const avgStrength = avg(sorted.map(item => item.strengthPsi));
  return {
    strengthPsi: avgStrength,
    capacityN: avgStrength * areaAtOffset,
    status: "estimated",
    hasTabBreak
  };
}

function predictBodyStrength(td, stripWidthIn, allowExtrapolation = false) {
  const perWidthStrengths = [];

  for (const w of td.tension.widths) {
    const key = String(w);
    const trials = getModelTrials(td.tension.trials[key] || [], "tension");
    const area = w * SHEET_THICKNESS;
    if (trials.length > 0 && area > 1e-9) {
      perWidthStrengths.push({
        width: w,
        strengthPsi: avg(trials.map(t => Number(t.loadN))) / area,
        theoretical: hasTheoreticalMdfEstimate(trials)
      });
    }
  }

  if (!perWidthStrengths.length || !(stripWidthIn > 0)) {
    return { strengthPsi: null, capacityN: null, status: "no-data", reason: "No data — run Tension test" };
  }

  const sorted = [...perWidthStrengths].sort((a, b) => a.width - b.width);
  const minW = sorted[0].width;
  const maxW = sorted[sorted.length - 1].width;

  if (sorted.length === 1) {
    if (!allowExtrapolation && !nearlyEqual(stripWidthIn, minW)) {
      return { strengthPsi: null, capacityN: null, status: "no-data", reason: "No data — test Tension at this strip width" };
    }
    const s = sorted[0].strengthPsi;
    return {
      strengthPsi: s,
      capacityN: s * stripWidthIn * SHEET_THICKNESS,
      status: sorted[0].theoretical || !nearlyEqual(stripWidthIn, minW) ? "estimated" : "tested"
    };
  }

  if (stripWidthIn < minW - MATCH_TOL_IN || stripWidthIn > maxW + MATCH_TOL_IN) {
    if (allowExtrapolation) {
      const strengthPsi = avg(sorted.map(item => item.strengthPsi));
      return {
        strengthPsi,
        capacityN: strengthPsi * stripWidthIn * SHEET_THICKNESS,
        status: "estimated"
      };
    }
    return { strengthPsi: null, capacityN: null, status: "no-data", reason: "No data — strip width outside Tension range" };
  }

  const exact = sorted.find(item => nearlyEqual(item.width, stripWidthIn));
  if (exact) {
    return {
      strengthPsi: exact.strengthPsi,
      capacityN: exact.strengthPsi * stripWidthIn * SHEET_THICKNESS,
      status: exact.theoretical ? "estimated" : "tested"
    };
  }

  const avgStrength = avg(sorted.map(item => item.strengthPsi));
  return {
    strengthPsi: avgStrength,
    capacityN: avgStrength * stripWidthIn * SHEET_THICKNESS,
    status: "estimated"
  };
}

function predictTensionMember(td, endOffsetIn, stripWidthIn, isShaped) {
  let hole = predictHoleStrength(td, endOffsetIn);
  const equivalentTensionWidthIn = 2 * (endOffsetIn - memberHoleRadiusIn());
  if (hole.capacityN == null && equivalentTensionWidthIn > 0) {
    const tensionFallback = predictBodyStrength(td, equivalentTensionWidthIn, true);
    if (tensionFallback.capacityN != null) {
      hole = {
        ...hole,
        strengthPsi: tensionFallback.strengthPsi,
        capacityN: tensionFallback.capacityN,
        status: "estimated",
        reason: `Hole tear-out estimated from Tension data at ${formatDistanceWithUnit(equivalentTensionWidthIn)} equivalent strip width`,
        usedTensionFallback: true
      };
    } else {
      hole = {
        ...hole,
        reason: `No tear-out data; no Tension data for ${formatDistanceWithUnit(equivalentTensionWidthIn)} equivalent strip width (${tensionFallback.reason})`
      };
    }
  }
  const body = predictBodyStrength(td, stripWidthIn);
  const capacities = {
    holeCapacityN: hole.capacityN,
    holeCapacityStatus: hole.status,
    bodyTensionCapacityN: body.capacityN,
    bodyTensionCapacityStatus: body.status
  };
  const tabWarn = hole.hasTabBreak ? " (Tab break noted)" : "";

  if (hole.capacityN == null && body.capacityN == null) {
    return { ...capacities, capacityN: null, status: "no-data", weakPoint: "No data — run Hole & Tension tests" + tabWarn };
  }
  if (hole.capacityN == null) {
    return { ...capacities, capacityN: null, status: "no-data", weakPoint: hole.reason + tabWarn };
  }
  if (body.capacityN == null) {
    return { ...capacities, capacityN: null, status: "no-data", weakPoint: body.reason + tabWarn };
  }

  const useHole = hole.capacityN <= body.capacityN;
  const cap = useHole ? hole.capacityN : body.capacityN;
  const modeLabel = useHole
    ? hole.usedTensionFallback ? hole.reason : "Hole tear-out"
    : "Body tension";
  const combinedStatus = (hole.status === "estimated" || body.status === "estimated" || isShaped)
    ? "estimated"
    : "tested";

  return {
    ...capacities,
    capacityN: cap,
    status: combinedStatus,
    weakPoint: `${modeLabel}${useHole && hole.usedTensionFallback ? "" : ` (${combinedStatus})`}${tabWarn}`
  };
}

