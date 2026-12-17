# Bridge Truss Simulator fork

`index.html` is the website-ready source page. The simulator logic is divided
into core, geometry, solver, rendering, test-data, cut-layout, UI, and design
storage files, with separate files for the 3D view and specimen generator.
The styles are separate too; keep all neighboring assets together when hosting.
Shared specimen dimensions and profile geometry are defined in `core.js`.

The **Cross Members** dialog controls bridge width, cross-member width, tenon
width, and diametral hole clearance. Member-hole diameter is derived from the
tenon cross-section diagonal plus the clearance; changing it adjusts existing
member ends to preserve their hole-to-edge distance where the minimum end size
allows. Spacers keep their 0.50 in minimum outside diameter and grow with the
hole to retain 0.10 in of material on each side.

To generate a self-contained HTML file for sharing, run:

```sh
python3 build.py
```

This writes `standalone.html` in this folder. Rebuild it after changing the
source page or any of its CSS or JavaScript files.
