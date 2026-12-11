const fs = require("node:fs");
const path = require("node:path");
const { feature } = require("topojson-client");
const topology = require("world-atlas/countries-110m.json");

const output = "static/maps";
fs.mkdirSync(output, { recursive: true });
const dist = path.join("node_modules", "maplibre-gl", "dist");
for (const filename of ["maplibre-gl.mjs", "maplibre-gl-shared.mjs", "maplibre-gl-worker.mjs", "maplibre-gl.css"]) {
  fs.copyFileSync(path.join(dist, filename), path.join(output, filename));
}
fs.copyFileSync("node_modules/maplibre-gl/LICENSE.txt", path.join(output, "maplibre-LICENSE.txt"));
fs.writeFileSync(path.join(output, "countries.geojson"), JSON.stringify(feature(topology, topology.objects.countries)));
