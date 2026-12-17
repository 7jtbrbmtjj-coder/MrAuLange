function trialStatsText(trials, kind) {
  if (!trials || !trials.length) return "No trials recorded yet.";
  const modelKind = kind === "comp" ? "compression" : kind;
  const counted = getModelTrials(trials, modelKind);
  if (!counted.length) return `${trials.length} trial(s) recorded; 0 counted for average.`;
  const loads = counted.map(t => Number(t.loadN));
  const mean = avg(loads);
  if (hasTheoreticalMdfEstimate(counted)) {
    return `Theoretical estimate: ${Math.round(mean).toLocaleString()} N (not measured).`;
  }
  const ignoredEstimates = trials.filter(isTheoreticalMdfTrial).length;
  const ignoredNote = ignoredEstimates
    ? `; ${ignoredEstimates} theoretical placeholder(s) ignored`
    : "";
  return `Counted ${loads.length} of ${trials.length} trial(s): average ${Math.round(mean).toLocaleString()} N, min ${Math.round(Math.min(...loads)).toLocaleString()} N, max ${Math.round(Math.max(...loads)).toLocaleString()} N${ignoredNote}.`;
}

function renderTrialRows() {
  const dialog = document.getElementById("trialDialog");
  const container = document.getElementById("trialRowsContainer");
  container.textContent = "";
  if (!activeTrialCtx) return;
  const { kind, key, label } = activeTrialCtx;
  document.getElementById("trialDialogTitle").textContent = label;

  let list;
  if (kind === "comp") list = state.testData.compression.trials[key] ?? (state.testData.compression.trials[key] = []);
  else if (kind === "hole") list = state.testData.hole.trials[key] ?? (state.testData.hole.trials[key] = []);
  else list = state.testData.tension.trials[key] ?? (state.testData.tension.trials[key] = []);
  document.getElementById("trialDialogSub").textContent = hasTheoreticalMdfEstimate(list)
    ? "Theoretical placeholder only—not a physical trial. Replace or remove it when entering test results."
    : "One row per piece broken. Load in newtons.";

  list.forEach((tr, idx) => {
    const row = document.createElement("div");
    row.className = "trial-row";

    const loadInput = document.createElement("input");
    loadInput.type = "number";
    loadInput.step = "any";
    loadInput.min = "0";
    loadInput.placeholder = "load (N)";
    loadInput.className = "load-in";
    loadInput.value = tr.loadN != null && Number(tr.loadN) > 0 ? String(tr.loadN) : "";
    loadInput.addEventListener("input", () => {
      const parsed = parseFloat(loadInput.value);
      tr.loadN = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      if (hasTheoreticalMdfEstimate([tr])) {
        tr.note = "";
        noteInput.value = "";
      }
      markTestsDirty();
      document.getElementById("trialDialogStats").textContent = trialStatsText(list, kind);
    });
    row.appendChild(loadInput);

    if (kind === "hole") {
      const sel = document.createElement("select");
      HOLE_HOWS.forEach(h => {
        const opt = document.createElement("option");
        opt.value = h;
        opt.textContent = h;
        sel.appendChild(opt);
      });
      sel.value = HOLE_HOWS.includes(tr.how) ? tr.how : HOLE_HOWS[0];
      sel.addEventListener("change", () => {
        tr.how = sel.value;
        markTestsDirty();
        document.getElementById("trialDialogStats").textContent = trialStatsText(list, kind);
      });
      row.appendChild(sel);
    }

    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.placeholder = "note";
    noteInput.className = "note-in";
    noteInput.value = typeof tr.note === "string" ? tr.note : "";
    noteInput.addEventListener("input", () => {
      tr.note = noteInput.value;
      markTestsDirty();
    });
    row.appendChild(noteInput);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "del-trial-btn";
    delBtn.textContent = "✕";
    delBtn.addEventListener("click", () => {
      list.splice(idx, 1);
      markTestsDirty();
      renderTrialRows();
    });
    row.appendChild(delBtn);

    container.appendChild(row);
  });

  document.getElementById("trialDialogStats").textContent = trialStatsText(list, kind);
  if (!dialog.open) dialog.showModal();
}

function openTrialEditor(kind, key, label) {
  activeTrialCtx = { kind, key, label };
  renderTrialRows();
}

function makeCellButton(td, kind, key, label, trials) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "cell-btn";
  const allLoads = (trials || []).filter(t => Number(t.loadN) > 0);
  if (!allLoads.length) {
    btn.classList.add("empty");
    btn.textContent = "+";
  } else {
    const countedLoads = kind === "hole"
      ? allLoads.filter(t => t.how !== "Tab broke" && t.how !== "Other").map(t => Number(t.loadN))
      : allLoads.map(t => Number(t.loadN));
    const topB = document.createElement("b");
    topB.textContent = countedLoads.length ? `${Math.round(avg(countedLoads)).toLocaleString()} N` : "not used";
    const subSmall = document.createElement("small");
    const estimateCount = allLoads.filter(isTheoreticalMdfTrial).length;
    const measuredCount = allLoads.length - estimateCount;
    if (estimateCount && measuredCount) {
      subSmall.textContent = `${measuredCount} trial(s) + ${estimateCount} estimate(s)`;
    } else if (estimateCount) {
      subSmall.textContent = `${estimateCount} theoretical estimate(s)`;
    } else {
      subSmall.textContent = `${allLoads.length} ${allLoads.length === 1 ? "trial" : "trials"}`;
    }
    btn.appendChild(topB);
    btn.appendChild(subSmall);
  }
  btn.addEventListener("click", () => openTrialEditor(kind, key, label));
  td.appendChild(btn);
}

function renderTestDataModal() {
  const td = state.testData;
  document.getElementById("modalUseTestDataToggle").checked = state.settings.useTestData;

  const compTbl = document.getElementById("compTestTable");
  compTbl.textContent = "";
  const cHead = document.createElement("tr");
  const cCorner = document.createElement("th");
  cCorner.textContent = `L ↓ / W → (${distanceUnitLabel()})`;
  cHead.appendChild(cCorner);
  td.compression.widths.forEach(w => {
    const th = document.createElement("th");
    th.textContent = formatDistanceWithUnit(w);
    cHead.appendChild(th);
  });
  compTbl.appendChild(cHead);

  td.compression.lengths.forEach(l => {
    const tr = document.createElement("tr");
    const lTh = document.createElement("th");
    lTh.textContent = formatDistanceWithUnit(l);
    tr.appendChild(lTh);
    td.compression.widths.forEach(w => {
      const tdCell = document.createElement("td");
      const key = `${l}|${w}`;
      makeCellButton(tdCell, "comp", key, `Compression: ${formatDistanceWithUnit(l)} × ${formatDistanceWithUnit(w)}`, td.compression.trials[key]);
      tr.appendChild(tdCell);
    });
    compTbl.appendChild(tr);
  });

  const holeTbl = document.getElementById("holeTestTable");
  holeTbl.textContent = "";
  const hHead = document.createElement("tr");
  const hCorner = document.createElement("th");
  hCorner.textContent = `Hole-to-edge distance (${distanceUnitLabel()}) →`;
  hHead.appendChild(hCorner);
  td.hole.offsets.forEach(off => {
    const th = document.createElement("th");
    const distance = holeToEdgeDistanceFromCenterOffset(off);
    th.textContent = distance > 0 ? formatDistanceWithUnit(distance) : "Too small";
    if (distance <= 0) th.title = "This stored offset is too small for the current member hole diameter.";
    hHead.appendChild(th);
  });
  holeTbl.appendChild(hHead);
  const hRow = document.createElement("tr");
  const hAvgTh = document.createElement("th");
  hAvgTh.textContent = "Trials";
  hRow.appendChild(hAvgTh);
  td.hole.offsets.forEach(off => {
    const tdCell = document.createElement("td");
    const key = String(off);
    const distance = holeToEdgeDistanceFromCenterOffset(off);
    const label = distance > 0
      ? `Hole tear-out: ${formatDistanceWithUnit(distance)} hole-to-edge distance`
      : "Stored hole offset is too small for the current hole diameter";
    makeCellButton(tdCell, "hole", key, label, td.hole.trials[key]);
    hRow.appendChild(tdCell);
  });
  holeTbl.appendChild(hRow);

  const tensTbl = document.getElementById("tensTestTable");
  tensTbl.textContent = "";
  const tHead = document.createElement("tr");
  const tCorner = document.createElement("th");
  tCorner.textContent = `Strip width → (${distanceUnitLabel()})`;
  tHead.appendChild(tCorner);
  td.tension.widths.forEach(w => {
    const th = document.createElement("th");
    th.textContent = formatDistanceWithUnit(w);
    tHead.appendChild(th);
  });
  tensTbl.appendChild(tHead);
  const tRow = document.createElement("tr");
  const tAvgTh = document.createElement("th");
  tAvgTh.textContent = "Trials";
  tRow.appendChild(tAvgTh);
  td.tension.widths.forEach(w => {
    const tdCell = document.createElement("td");
    const key = String(w);
    makeCellButton(tdCell, "tension", key, `Tension: ${formatDistanceWithUnit(w)} strip width`, td.tension.trials[key]);
    tRow.appendChild(tdCell);
  });
  tensTbl.appendChild(tRow);

  const totalComp = Object.values(td.compression.trials).reduce((s, a) => s + a.length, 0);
  const totalHole = Object.values(td.hole.trials).reduce((s, a) => s + a.length, 0);
  const totalTens = Object.values(td.tension.trials).reduce((s, a) => s + a.length, 0);
  document.getElementById("testDataStatusText").textContent =
    `Data entries: ${totalComp} compression, ${totalHole} hole tear-out, ${totalTens} tension.`;
}

function generateTensionTestSvg(width = TEST_SPECIMEN_DIMENSIONS.tension.endWidthIn) {
  const dimensions = TEST_SPECIMEN_DIMENSIONS.tension;
  const profile = buildTensionSpecimenProfile(width);
  const points = memberOutline(profile).map(([x, y]) => `${(40 + x * 80).toFixed(2)} ${(60 - y * 80).toFixed(2)}`);
  const outline = `M ${points.join(" L ")} Z`;
  return `<svg viewBox="0 0 400 120"><text x="200" y="20" text-anchor="middle">Tension Test</text><path d="${outline}" fill="none" stroke="black" stroke-linejoin="round"/><text x="200" y="105" text-anchor="middle">${formatDistanceWithUnit(dimensions.lengthIn)} specimen</text></svg>`;
}
function generateCompressionTestSvg(length=TEST_SPECIMEN_DIMENSIONS.compression.defaultLengthsIn[0],width=TEST_SPECIMEN_DIMENSIONS.compression.defaultWidthsIn[1]){
  return `<svg viewBox="0 0 400 120"><text x="200" y="20" text-anchor="middle">Compression Test</text><rect x="80" y="35" width="240" height="50" fill="none" stroke="black"/><text x="200" y="105" text-anchor="middle">${formatDistanceWithUnit(length)} × ${formatDistanceWithUnit(width)}</text></svg>`;
}
function generateHoleTearoutSvg(centerOffsetIn=TEST_SPECIMEN_DIMENSIONS.hole.defaultCenterOffsetIn){
  // Match the bridge-member end profile: a circular end centered on the
  // pin hole, blending into a straight-sided member body.
  const dimensions = TEST_SPECIMEN_DIMENSIONS.hole;
  const endOffset = Math.max(memberHoleRadiusIn() + MIN_HOLE_EDGE_OFFSET_IN, Number(centerOffsetIn) || dimensions.defaultCenterOffsetIn);
  const holeToEdgeDistance = holeToEdgeDistanceFromCenterOffset(endOffset);
  const cx = 100, cy = 62;
  const scale = 60; // SVG units per inch
  const endR = endOffset * scale;
  const holeR = memberHoleRadiusIn() * scale;
  const bodyHalf = Math.min(dimensions.bodyWidthIn / 2 * scale, endR);
  const joinX = cx + Math.sqrt(Math.max(0, endR * endR - bodyHalf * bodyHalf));
  const top = cy - bodyHalf, bottom = cy + bodyHalf;
  const outerEdgeX = cx - endR, holeEdgeX = cx - holeR;
  const right = 340;
  return `<svg viewBox="0 0 400 130"><text x="200" y="20" text-anchor="middle">Hole Tear-Out Test</text><path d="M ${joinX.toFixed(2)} ${top} A ${endR.toFixed(2)} ${endR.toFixed(2)} 0 1 0 ${joinX.toFixed(2)} ${bottom} L ${right} ${bottom} L ${right} ${top} Z" fill="none" stroke="black" stroke-width="1.5"/><circle cx="${cx}" cy="${cy}" r="${holeR}" fill="none" stroke="black" stroke-width="1.5"/><line x1="${outerEdgeX.toFixed(2)}" y1="104" x2="${holeEdgeX.toFixed(2)}" y2="104" stroke="black"/><line x1="${outerEdgeX.toFixed(2)}" y1="99" x2="${outerEdgeX.toFixed(2)}" y2="109" stroke="black"/><line x1="${holeEdgeX.toFixed(2)}" y1="99" x2="${holeEdgeX.toFixed(2)}" y2="109" stroke="black"/><text x="${((outerEdgeX + holeEdgeX) / 2).toFixed(2)}" y="122" text-anchor="middle">${formatDistanceWithUnit(holeToEdgeDistance)} hole-to-edge</text></svg>`;
}

function sanitizeFormulaCell(val) {
  const str = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(str)) return "'" + str;
  return str;
}

function csvEscape(val) {
  const safe = sanitizeFormulaCell(val);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function exportTestDataCSV() {
  const rows = [
    ["test_type", "dim1", "dim2", "load_N", "how_broke", "note"],
    ["meta", "hole_distance_basis", "hole-edge-to-end-edge"],
    ["meta", "distance_unit", distanceUnitLabel()]
  ];
  const td = state.testData;
  for (const [key, list] of Object.entries(td.compression.trials || {})) {
    const [l, w] = key.split("|");
    for (const t of list) rows.push(["compression", toDisplayDistance(Number(l)), toDisplayDistance(Number(w)), t.loadN ?? "", "", t.note ?? ""]);
  }
  for (const [key, list] of Object.entries(td.hole.trials || {})) {
    const distance = holeToEdgeDistanceFromCenterOffset(Number(key));
    for (const t of list) rows.push(["hole", toDisplayDistance(distance), "", t.loadN ?? "", t.how ?? "", t.note ?? ""]);
  }
  for (const [key, list] of Object.entries(td.tension.trials || {})) {
    for (const t of list) rows.push(["tension", toDisplayDistance(Number(key)), "", t.loadN ?? "", "", t.note ?? ""]);
  }
  const csvText = rows.map(r => r.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "break-test-data.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function parseCSVRows(text) {
  const out = [];
  let row = [], cur = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cur); cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i++;
      row.push(cur); cur = "";
      if (row.some(c => c.trim() !== "")) out.push(row);
      row = [];
    } else {
      cur += ch;
    }
  }
  row.push(cur);
  if (row.some(c => c.trim() !== "")) out.push(row);
  return out;
}

function cleanFormulaPrefix(val) {
  const s = String(val ?? "");
  if (s.startsWith("'") && /^[=+\-@\t\r]/.test(s.slice(1))) return s.slice(1);
  return s;
}

function importTestDataCSV(csvText) {
  const rows = parseCSVRows(csvText);
  if (!rows.length) throw new Error("CSV file is empty.");
  const startIdx = rows[0][0]?.trim().toLowerCase() === "test_type" ? 1 : 0;
  const holeDistanceBasis = rows.some(row =>
    row[0]?.trim().toLowerCase() === "meta" &&
    row[1]?.trim().toLowerCase() === "hole_distance_basis" &&
    row[2]?.trim().toLowerCase() === "hole-edge-to-end-edge"
  ) ? "hole-edge-to-end-edge" : "center-to-end-edge";
  const csvDistanceUnit = rows.find(row =>
    row[0]?.trim().toLowerCase() === "meta" &&
    row[1]?.trim().toLowerCase() === "distance_unit"
  )?.[2]?.trim().toLowerCase() === "mm" ? "metric" : "imperial";
  const replaceMode = confirm("Click OK to REPLACE existing test data, or Cancel to ADD to existing test data.");
  const target = replaceMode
    ? { compression: { lengths: [], widths: [], trials: {} }, hole: { offsets: [], trials: {} }, tension: { widths: [], trials: {} } }
    : JSON.parse(JSON.stringify(state.testData));

  const addUniqueSorted = (arr, val) => {
    if (Number.isFinite(val) && val > 0 && !arr.some(x => Math.abs(x - val) < 1e-6)) {
      arr.push(val);
      arr.sort((a, b) => a - b);
    }
  };

  for (let i = startIdx; i < rows.length; i++) {
    const [rawType, rawD1, rawD2, rawLoad, rawHow, rawNote] = rows[i];
    const kind = String(rawType || "").trim().toLowerCase();
    const d1 = fromDisplayDistance(parseFloat(cleanFormulaPrefix(rawD1)), csvDistanceUnit);
    const d2 = fromDisplayDistance(parseFloat(cleanFormulaPrefix(rawD2)), csvDistanceUnit);
    const loadN = parseFloat(cleanFormulaPrefix(rawLoad));
    const how = HOLE_HOWS.includes(cleanFormulaPrefix(rawHow)) ? cleanFormulaPrefix(rawHow) : HOLE_HOWS[0];
    const note = cleanFormulaPrefix(rawNote);

    if (!(Number.isFinite(loadN) && loadN > 0)) continue;
    if (kind === "compression" && d1 > 0 && d2 > 0) {
      addUniqueSorted(target.compression.lengths, d1);
      addUniqueSorted(target.compression.widths, d2);
      const key = `${d1}|${d2}`;
      target.compression.trials[key] ??= [];
      target.compression.trials[key].push({ loadN, note });
    } else if (kind === "hole") {
      const centerOffset = holeDistanceBasis === "hole-edge-to-end-edge"
        ? centerOffsetFromHoleToEdgeDistance(d1)
        : d1;
      if (!(centerOffset > memberHoleRadiusIn())) continue;
      addUniqueSorted(target.hole.offsets, centerOffset);
      const key = String(centerOffset);
      target.hole.trials[key] ??= [];
      target.hole.trials[key].push({ loadN, how, note });
    } else if (kind === "tension" && d1 > 0) {
      addUniqueSorted(target.tension.widths, d1);
      const key = String(d1);
      target.tension.trials[key] ??= [];
      target.tension.trials[key].push({ loadN, note });
    }
  }

  state.testData = target;
  markTestsDirty();
  renderTestDataModal();
  solveAndUpdate();
}

