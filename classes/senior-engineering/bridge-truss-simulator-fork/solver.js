function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  const tiny = 1e-9 * Math.max(...A.map((row, i) => Math.abs(row[i])));
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = row;
      }
    }
    if (!(maxVal > tiny)) return null;
    [M[col], M[maxRow]] = [M[maxRow], M[col]];
    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / M[col][col];
      for (let k = col; k <= n; k++) {
        M[row][k] -= factor * M[col][k];
      }
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j];
    }
    x[i] = sum / M[i][i];
    if (!Number.isFinite(x[i])) return null;
  }
  return x;
}

function memberCaps(m, forceState = "zero") {
  const L = memberLength(m);
  const shape = memberShape(m);
  if (!state.settings.useTestData) {
    const singleTen = Math.max(1e-6, Number(m.tensileN) || 500);
    const singleComp = Math.max(1e-6, Number(m.compressiveN) || 300);
    return {
      tensile: singleTen,
      compressive: singleComp,
      noData: false,
      holeCapacityN: null,
      holeCapacityStatus: null,
      bodyTensionCapacityN: null,
      bodyTensionCapacityStatus: null,
      weakPoint: "Typed cap"
    };
  }

  if (forceState === "compression") {
    const compPred = predictCompression(state.testData, L, shape.body);
    if (compPred.capacityN == null) {
      return {
        tensile: null,
        compressive: null,
        noData: true,
        holeCapacityN: null,
        holeCapacityStatus: null,
        bodyTensionCapacityN: null,
        bodyTensionCapacityStatus: null,
        weakPoint: compPred.reason
      };
    }
    return {
      tensile: null,
      compressive: compPred.capacityN,
      noData: false,
      holeCapacityN: null,
      holeCapacityStatus: null,
      bodyTensionCapacityN: null,
      bodyTensionCapacityStatus: null,
      weakPoint: compPred.reason
    };
  }

  if (forceState === "tension") {
    const tensPred = predictTensionMember(state.testData, shape.end, shape.body, shape.custom);
    if (tensPred.capacityN == null) {
      return {
        tensile: null,
        compressive: null,
        noData: true,
        holeCapacityN: tensPred.holeCapacityN,
        holeCapacityStatus: tensPred.holeCapacityStatus,
        bodyTensionCapacityN: tensPred.bodyTensionCapacityN,
        bodyTensionCapacityStatus: tensPred.bodyTensionCapacityStatus,
        weakPoint: tensPred.weakPoint
      };
    }
    return {
      tensile: tensPred.capacityN,
      compressive: null,
      noData: false,
      holeCapacityN: tensPred.holeCapacityN,
      holeCapacityStatus: tensPred.holeCapacityStatus,
      bodyTensionCapacityN: tensPred.bodyTensionCapacityN,
      bodyTensionCapacityStatus: tensPred.bodyTensionCapacityStatus,
      weakPoint: tensPred.weakPoint
    };
  }

  const compPred = predictCompression(state.testData, L, shape.body);
  const tensPred = predictTensionMember(state.testData, shape.end, shape.body, shape.custom);
  return {
    tensile: tensPred.capacityN,
    compressive: compPred.capacityN,
    noData: compPred.capacityN == null && tensPred.capacityN == null,
    holeCapacityN: tensPred.holeCapacityN,
    holeCapacityStatus: tensPred.holeCapacityStatus,
    bodyTensionCapacityN: tensPred.bodyTensionCapacityN,
    bodyTensionCapacityStatus: tensPred.bodyTensionCapacityStatus,
    weakPoint: tensPred.capacityN != null ? tensPred.weakPoint : compPred.reason
  };
}

function solveTruss() {
  const nNodes = state.nodes.length;
  for (const n of state.nodes) {
    n.rx = 0;
    n.ry = 0;
    n.ux = 0;
    n.uy = 0;
  }
  for (const m of state.members) {
    m.forceN = 0;
    m.state = "zero";
    m.pctCap = 0;
    m.failed = false;
    m.noData = false;
    m.canHoldSingleN = null;
    m.holeCapacityN = null;
    m.holeCapacityStatus = null;
    m.bodyTensionCapacityN = null;
    m.bodyTensionCapacityStatus = null;
    m.weakPoint = "";
  }
  if (nNodes < 2 || state.members.length < 1) {
    state.solver = {
      valid: false,
      failedMembers: [],
      noDataMembers: [],
      message: "Add at least 2 nodes and 1 member."
    };
    return;
  }
  const restrained = new Array(2 * nNodes).fill(false);
  let restrainedCount = 0;
  state.nodes.forEach((n, idx) => {
    if (n.support === "pin") {
      restrained[2 * idx] = true;
      restrained[2 * idx + 1] = true;
      restrainedCount += 2;
    } else if (n.support === "roller") {
      restrained[2 * idx + 1] = true;
      restrainedCount += 1;
    }
  });
  if (restrainedCount < 3) {
    state.solver = {
      valid: false,
      failedMembers: [],
      noDataMembers: [],
      message: "Unstable: assign 1 Pin and 1 Roller support."
    };
    return;
  }
  const dofCount = 2 * nNodes;
  const K = Array.from({ length: dofCount }, () => new Array(dofCount).fill(0));
  const F = new Array(dofCount).fill(0);
  const N_TO_LBF = 1 / 4.4482216;
  const LBF_TO_N = 4.4482216;
  const mult = state.settings.loadMultiplier;
  const E = Math.max(1, state.settings.elasticModulus);
  const t = state.settings.useTestData ? SHEET_THICKNESS : Math.max(0.001, state.settings.thickness);
  state.nodes.forEach((n, idx) => {
    F[2 * idx] = (n.fx || 0) * mult * N_TO_LBF;
    F[2 * idx + 1] = (n.fy || 0) * mult * N_TO_LBF;
  });
  const nodeIndexMap = new Map(state.nodes.map((n, i) => [n.id, i]));
  const elemCache = [];
  for (const m of state.members) {
    const ia = nodeIndexMap.get(m.a);
    const ib = nodeIndexMap.get(m.b);
    const na = state.nodes[ia];
    const nb = state.nodes[ib];
    const dx = nb.x - na.x;
    const dy = nb.y - na.y;
    const L = Math.hypot(dx, dy);
    if (L < 1e-6) {
      state.solver = {
        valid: false,
        failedMembers: [],
        noDataMembers: [],
        message: `Member ${m.id} has zero length.`
      };
      return;
    }
    const c = dx / L;
    const s = dy / L;
    const A = Math.max(1e-6, 2 * m.bodyWidth * t);
    const k = (E * A) / L;
    const kLocal = [
      [c * c, c * s, -c * c, -c * s],
      [c * s, s * s, -c * s, -s * s],
      [-c * c, -c * s, c * c, c * s],
      [-c * s, -s * s, c * s, s * s]
    ];
    const dofs = [2 * ia, 2 * ia + 1, 2 * ib, 2 * ib + 1];
    for (let r = 0; r < 4; r++) {
      for (let col = 0; col < 4; col++) {
        K[dofs[r]][dofs[col]] += k * kLocal[r][col];
      }
    }
    elemCache.push({ m, ia, ib, c, s, k });
  }
  const freeDofs = [];
  for (let d = 0; d < dofCount; d++) {
    if (!restrained[d]) freeDofs.push(d);
  }
  if (freeDofs.length === 0) {
    state.solver = {
      valid: false,
      failedMembers: [],
      noDataMembers: [],
      message: "All degrees of freedom are restrained."
    };
    return;
  }
  const Kff = freeDofs.map(r => freeDofs.map(col => K[r][col]));
  const Ff = freeDofs.map(r => F[r]);
  const Uf = solveLinearSystem(Kff, Ff);
  if (!Uf) {
    state.solver = {
      valid: false,
      failedMembers: [],
      noDataMembers: [],
      message: "Unstable / Mechanism detected (singular stiffness matrix)."
    };
    return;
  }
  const U = new Array(dofCount).fill(0);
  freeDofs.forEach((d, i) => {
    U[d] = Uf[i];
  });
  state.nodes.forEach((n, idx) => {
    n.ux = U[2 * idx];
    n.uy = U[2 * idx + 1];
  });
  for (let d = 0; d < dofCount; d++) {
    if (restrained[d]) {
      let ku = 0;
      for (let col = 0; col < dofCount; col++) {
        ku += K[d][col] * U[col];
      }
      const rN = (ku - F[d]) * LBF_TO_N;
      const node = state.nodes[Math.floor(d / 2)];
      if (d % 2 === 0) node.rx = rN;
      else node.ry = rN;
    }
  }

  const failedMembers = [];
  const noDataMembers = [];
  for (const item of elemCache) {
    const { m, ia, ib, c, s, k } = item;
    const du = U[2 * ib] - U[2 * ia];
    const dv = U[2 * ib + 1] - U[2 * ia + 1];
    const elongation = du * c + dv * s;
    const forceN = k * elongation * LBF_TO_N;
    m.forceN = forceN;
    const tol = 1e-4;
    if (forceN > tol) {
      m.state = "tension";
    } else if (forceN < -tol) {
      m.state = "compression";
    } else {
      m.state = "zero";
    }

    const caps = memberCaps(m, m.state);
    m.holeCapacityN = caps.holeCapacityN;
    m.holeCapacityStatus = caps.holeCapacityStatus;
    m.bodyTensionCapacityN = caps.bodyTensionCapacityN;
    m.bodyTensionCapacityStatus = caps.bodyTensionCapacityStatus;
    if (state.settings.useTestData && caps.noData) {
      const knownTensionCapacities = m.state === "tension"
        ? [caps.holeCapacityN, caps.bodyTensionCapacityN].filter(Number.isFinite)
        : [];
      const knownTensionCapacity = knownTensionCapacities.length
        ? 2 * Math.min(...knownTensionCapacities)
        : null;
      m.noData = true;
      m.pctCap = knownTensionCapacity == null
        ? 0
        : Math.abs(forceN) / Math.max(1e-6, knownTensionCapacity) * 100;
      m.failed = m.pctCap > 100;
      m.canHoldSingleN = null;
      const failedMode = caps.holeCapacityN != null && knownTensionCapacity === 2 * caps.holeCapacityN
        ? `Hole tear-out (${caps.holeCapacityStatus})`
        : `Body tension (${caps.bodyTensionCapacityStatus})`;
      const missingMode = caps.holeCapacityN == null ? "Hole tear-out" : "Body tension";
      m.weakPoint = m.failed
        ? `${failedMode} capacity exceeded; ${missingMode} data unavailable`
        : caps.weakPoint;
      if (m.failed) failedMembers.push(m.id);
      noDataMembers.push(m.id);
      continue;
    }

    const singleCap = m.state === "compression" ? caps.compressive : caps.tensile;
    m.canHoldSingleN = singleCap;
    m.weakPoint = caps.weakPoint;

    if (m.state === "zero" || singleCap == null) {
      m.pctCap = 0;
    } else {
      m.pctCap = (Math.abs(forceN) / Math.max(1e-6, 2 * singleCap)) * 100;
    }
    if (m.pctCap > 100) {
      m.failed = true;
      failedMembers.push(m.id);
    }
  }

  if (failedMembers.length > 0) {
    state.solver = {
      valid: true,
      failedMembers,
      noDataMembers,
      message: `CAPACITY EXCEEDED on ${failedMembers.join(", ")} (over 100% capacity)${noDataMembers.length ? "; No data on " + noDataMembers.join(", ") : ""}.`
    };
  } else if (noDataMembers.length > 0) {
    state.solver = {
      valid: true,
      failedMembers: [],
      noDataMembers,
      message: `Incomplete test data — No data on ${noDataMembers.join(", ")} (cannot confirm within capacity).`
    };
  } else {
    state.solver = {
      valid: true,
      failedMembers: [],
      noDataMembers: [],
      message: "Solved — all members within capacity."
    };
  }
}

