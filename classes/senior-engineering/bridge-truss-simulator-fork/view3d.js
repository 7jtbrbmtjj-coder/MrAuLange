(() => {
    const $ = id => document.getElementById(id);
    const overlay = $("view3d"), canvas = $("v3Canvas");
    const COLORS = ["#d9a066", "#60a5fa", "#4ade80", "#f472b6", "#facc15", "#a78bfa", "#fb923c", "#2dd4bf"];
    let gl, prog, tris, lines, view, model;
    const rgb = hex => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16) / 255);
    function prismZ(outline, z0, z1, color, faces = [outline]) {
      const add = (list, p, c) => list.push(p[0], p[1], p[2], c[0], c[1], c[2]);
      const shade = s => color.map(v => v * s);
      const edge = shade(0.3);
      const n = outline.length;
      for (let k = 0; k < n; k++) {
        const p = outline[k], q = outline[(k + 1) % n];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const side = shade(0.55 + 0.2 * Math.abs((q[0] - p[0]) / len));
        for (const v of [[p, z0], [q, z0], [q, z1], [p, z0], [q, z1], [p, z1]]) add(tris, [...v[0], v[1]], side);
        for (const z of [z0, z1]) {
          add(lines, [...p, z], edge);
          add(lines, [...q, z], edge);
        }
      }
      for (const face of faces) {
        for (let k = 1; k < face.length - 1; k++) {
          for (const z of [z0, z1]) for (const v of [face[0], face[k], face[k + 1]]) add(tris, [...v, z], color);
        }
      }
    }
    function prismX(zyOutline, x0, x1, color) {
      const add = (list, p, c) => list.push(p[0], p[1], p[2], c[0], c[1], c[2]);
      const shade = s => color.map(v => v * s);
      const edge = shade(0.3);
      const n = zyOutline.length;
      for (let k = 0; k < n; k++) {
        const p = zyOutline[k], q = zyOutline[(k + 1) % n];
        const side = shade(0.62);
        for (const v of [[x0, p], [x0, q], [x1, q], [x0, p], [x1, q], [x1, p]]) {
          add(tris, [v[0], v[1][1], v[1][0]], side);
        }
        for (const x of [x0, x1]) {
          if (k > 0 && k < n - 1) {
            for (const v of [zyOutline[0], p, q]) add(tris, [x, v[1], v[0]], color);
          }
          add(lines, [x, p[1], p[0]], edge);
          add(lines, [x, q[1], q[0]], edge);
        }
      }
    }
    function prismY(xzOutline, y0, y1, color) {
      const add = (list, p, c) => list.push(p[0], p[1], p[2], c[0], c[1], c[2]);
      const shade = s => color.map(v => v * s);
      const edge = shade(0.3);
      const n = xzOutline.length;
      for (let k = 0; k < n; k++) {
        const p = xzOutline[k], q = xzOutline[(k + 1) % n];
        const side = shade(0.65);
        for (const v of [[y0, p], [y0, q], [y1, q], [y0, p], [y1, q], [y1, p]]) {
          add(tris, [v[1][0], v[0], v[1][1]], side);
        }
        for (const y of [y0, y1]) {
          if (k > 0 && k < n - 1) {
            for (const v of [xzOutline[0], p, q]) add(tris, [v[0], y, v[1]], color);
          }
          add(lines, [p[0], y, p[1]], edge);
          add(lines, [q[0], y, q[1]], edge);
        }
      }
    }
    function circle(x, y, r, from = 0, sweep = Math.PI * 2, steps = 20) {
      const count = sweep < Math.PI * 2 ? steps + 1 : steps;
      return Array.from({ length: count }, (_, k) => {
        const t = from + sweep * k / steps;
        return [x + r * Math.cos(t), y + r * Math.sin(t)];
      });
    }
    function buildScene() {
      tris = [];
      lines = [];
      const t = state.settings.useTestData ? SHEET_THICKNESS : state.settings.thickness;
      const gap = Math.max(0.5, fromDisplayDistance($("v3Gap").value) || 2);
      const half = gap / 2;
      const step = t + Number($("v3Spread").value) * 0.5;
      const xs = model.joints.map(j => j.n.x), ys = model.joints.map(j => j.n.y);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      for (const i of model.items) {
        const L = Math.hypot(i.b.x - i.a.x, i.b.y - i.a.y) || 1;
        const ux = (i.b.x - i.a.x) / L, uy = (i.b.y - i.a.y) / L;
        const place = ([u, v]) => [i.a.x - cx + ux * u - uy * v, i.a.y - cy + uy * u + ux * v];
        const prof = memberProfile(i.m, L).points;
        const outline = memberOutline(prof).map(place);
        const faces = prof.slice(1).map(([x1, h1], k) => {
          const [x0, h0] = prof[k];
          return [[x0, -h0], [x1, -h1], [x1, h1], [x0, h0]].map(place);
        });
        const z = half + i.layer * step;
        const color = rgb(COLORS[i.layer % COLORS.length]);
        prismZ(outline, z, z + t, color, faces);
        prismZ(outline, -z - t, -z, color, faces);
      }
      let reach = half;
      const crossColor = rgb("#e7d3ac");
      const pinColor = rgb("#f59e0b");
      const spacerColor = rgb("#cbd5e1");
      for (const j of model.joints) {
        const top = Math.max(...j.layers);
        const end = half + top * step + t + CROSS_END_EXTENSION;
        reach = Math.max(reach, end);
        const x = j.n.x - cx, y = j.n.y - cy;
        const halfCenter = crossCenterWidthIn() / 2;
        const halfTenon = crossTenonWidthIn() / 2;
        const zyOutline = [
          [-end, y - halfTenon],
          [-half, y - halfTenon],
          [-half, y - halfCenter],
          [half, y - halfCenter],
          [half, y - halfTenon],
          [end, y - halfTenon],
          [end, y + halfTenon],
          [half, y + halfTenon],
          [half, y + halfCenter],
          [-half, y + halfCenter],
          [-half, y + halfTenon],
          [-end, y + halfTenon]
        ];
        prismX(zyOutline, x - t / 2, x + t / 2, crossColor);
        const pinZRight = end - CROSS_PIN_INSET;
        const pinZLeft = -end + CROSS_PIN_INSET;
        const pinYTop = y + TAPER_PIN_LEN * 0.45;
        const pinYBot = y - TAPER_PIN_LEN * 0.55;
        for (const pz of [pinZRight, pinZLeft]) {
          const r = CROSS_PIN_SLOT_R;
          const straightHalf = (CROSS_PIN_SLOT_LENGTH - CROSS_PIN_SLOT_WIDTH) / 2;
          const pinOutline = [];
          for (let k = 0; k <= 8; k++) {
            const a = -Math.PI / 2 + (Math.PI * k / 8);
            pinOutline.push([x + r * Math.cos(a), pz + straightHalf + r * Math.sin(a)]);
          }
          for (let k = 0; k <= 8; k++) {
            const a = Math.PI / 2 + (Math.PI * k / 8);
            pinOutline.push([x + r * Math.cos(a), pz - straightHalf + r * Math.sin(a)]);
          }
          prismY(pinOutline, pinYBot, pinYTop, pinColor);
        }
        for (let k = 0; k < top; k++) {
          if (j.layers.includes(k)) continue;
          const z = half + k * step;
          prismZ(circle(x, y, spacerOuterRadiusIn()), z, z + t, spacerColor);
          prismZ(circle(x, y, spacerOuterRadiusIn()), -z - t, -z, spacerColor);
        }
      }
      view.radius = Math.max(1, Math.hypot(Math.max(...xs) - cx, Math.max(...ys) - cy, reach) + 0.5);
    }
    function render() {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.06, 0.09, 0.16, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(gl.getUniformLocation(prog, "angle"), view.yaw, view.pitch);
      const s = view.zoom / view.radius * Math.min(w, h);
      gl.uniform3f(gl.getUniformLocation(prog, "scale"), s / w, s / h, 0.9 / view.radius);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      for (const [data, mode] of [[tris, gl.TRIANGLES], [lines, gl.LINES]]) {
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        gl.drawArrays(mode, 0, data.length / 6);
      }
    }
    function initGL() {
      gl = canvas.getContext("webgl");
      if (!gl) return false;
      prog = gl.createProgram();
      for (const [type, src] of [
        [gl.VERTEX_SHADER, `attribute vec3 p, c; uniform vec2 angle; uniform vec3 scale; varying vec3 v;
          void main() {
            float cy = cos(angle.x), sy = sin(angle.x), cx = cos(angle.y), sx = sin(angle.y);
            vec3 q = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
            q = vec3(q.x, cx * q.y - sx * q.z, sx * q.y + cx * q.z);
            gl_Position = vec4(q.xy * scale.xy, -q.z * scale.z, 1.0);
            v = c;
          }`],
        [gl.FRAGMENT_SHADER, `precision mediump float; varying vec3 v; void main() { gl_FragColor = vec4(v, 1.0); }`]
      ]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        gl.attachShader(prog, shader);
      }
      gl.linkProgram(prog);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      ["p", "c"].forEach((name, k) => {
        const loc = gl.getAttribLocation(prog, name);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 24, k * 12);
      });
      gl.enable(gl.DEPTH_TEST);
      return true;
    }
    function showInfo() {
      const t = state.settings.useTestData ? SHEET_THICKNESS : state.settings.thickness;
      const gap = Math.max(0.5, fromDisplayDistance($("v3Gap").value) || 2);
      const swatch = k => `<span style="display:inline-block;width:11px;height:11px;margin-right:6px;background:${COLORS[k % COLORS.length]}"></span>`;
      const count = Math.max(...model.items.map(i => i.layer)) + 1;
      let html = model.clashes.length
        ? `<p style="color:#fbbf24"><strong>Check these:</strong><br>${model.clashes.join("<br>")}</p>` : "";
      html += `<h3>Assembly order</h3><p>Layer 1 goes on first against the ${formatDistanceWithUnit(crossCenterWidthIn())} center shoulder. Build both sides symmetrically, then insert the tapered pins through the ${formatDistanceWithUnit(CROSS_PIN_INSET)} outer holes.</p>`;
      for (let k = 0; k < count; k++) {
        html += `<p>${swatch(k)}<strong>Layer ${k + 1}:</strong> ${model.items.filter(i => i.layer === k).map(i => i.m.id).join(", ")}</p>`;
      }
      html += `<h3>MDF Cross-Supports, Spacers &amp; Pins</h3>
        <p>Cross-supports are cut from ${formatDistanceWithUnit(t)} MDF: ${formatDistanceWithUnit(gap)} center section (${formatDistanceWithUnit(crossCenterWidthIn())} wide) with square shoulders stepping to ${formatDistanceWithUnit(crossTenonWidthIn())} tenons and ${formatDistanceWithUnit(CROSS_PIN_INSET)} outer pin slots (${formatDistanceWithUnit(CROSS_PIN_SLOT_WIDTH)} wide × ${formatDistanceWithUnit(CROSS_PIN_SLOT_LENGTH)} long).</p>
        <p>Spacers are ${formatDistanceWithUnit(spacerOuterDiameterIn())} outside diameter around ${formatDistanceWithUnit(memberHoleDiameterIn())} holes.</p>
        <table style="border-spacing:8px 2px"><tr><th>Node</th><th>Total Length</th><th>Spacers</th><th>Taper Pins</th></tr>`;
      for (const j of model.joints) {
        html += `<tr><td>${j.n.id}</td><td>${formatDistanceWithUnit(j.totalLength)}</td><td>${j.spacerCount}</td><td>2</td></tr>`;
      }
      $("v3Info").innerHTML = html + "</table>";
    }
    function refresh() {
      showInfo();
      buildScene();
      render();
    }
    updateDistanceUnitLabels();
    window.update3DDistanceDisplay = () => {
      updateDistanceUnitLabels();
      setDistanceInput($("v3Gap"), state.settings.sideGap, DISTANCE_SETTING_SPECS.sideGap);
      if (overlay.style.display !== "none") refresh();
    };
    const home = () => ({ yaw: -0.6, pitch: 0.35, zoom: 0.9, radius: view?.radius || 1 });
    $("open3dBtn").addEventListener("click", () => {
      model = computeJointAssembly();
      if (!model.items.length) return alert("Add some members first.");
      setDistanceInput($("v3Gap"), state.settings.sideGap, DISTANCE_SETTING_SPECS.sideGap);
      overlay.style.display = "flex";
      if (!gl && !initGL()) {
        overlay.style.display = "none";
        return alert("This browser cannot show 3D (WebGL is unavailable).");
      }
      view = home();
      refresh();
    });
    $("v3Close").addEventListener("click", () => overlay.style.display = "none");
    $("v3Reset").addEventListener("click", () => { view = home(); render(); });
    $("v3Gap").addEventListener("input", e => {
      setSideGap(fromDisplayDistance(e.target.value));
      model = computeJointAssembly();
      refresh();
    });
    $("v3Spread").addEventListener("input", () => { buildScene(); render(); });
    let last = null;
    canvas.addEventListener("pointerdown", e => { last = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointerup", () => last = null);
    canvas.addEventListener("pointercancel", () => last = null);
    canvas.addEventListener("pointermove", e => {
      if (!last) return;
      view.yaw += (e.clientX - last[0]) * 0.01;
      view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch + (e.clientY - last[1]) * 0.01));
      last = [e.clientX, e.clientY];
      render();
    });
    canvas.addEventListener("wheel", e => {
      e.preventDefault();
      view.zoom = Math.max(0.2, Math.min(8, view.zoom * Math.exp(-e.deltaY * 0.001)));
      render();
    }, { passive: false });
    window.addEventListener("resize", () => { if (overlay.style.display !== "none") render(); });
    window.addEventListener("keydown", e => {
      if (overlay.style.display === "none") return;
      if (e.key === "Escape") overlay.style.display = "none";
      e.stopPropagation();
    }, true);
  })();
