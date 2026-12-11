import { LngLatBounds, Map, NavigationControl, Popup, setWorkerUrl } from "/maps/maplibre-gl.mjs";

setWorkerUrl(new URL("/maps/maplibre-gl-worker.mjs", location.origin).href);

let basemapStyle;
function loadBasemap() {
  return basemapStyle ??= fetch("https://tiles.openfreemap.org/styles/positron", {
    credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(3500)
  }).then(response => response.ok ? response.json() : null)
    .then(style => style?.version === 8 && Array.isArray(style.layers) && style.sources ? style : null)
    .catch(() => null);
}

async function showGeography(report) {
  if (report.dataset.geographyInitialized) return;
  report.dataset.geographyInitialized = "true";
  const data = JSON.parse(report.dataset.geography);
  const container = report.querySelector("[data-geography-map]");
  const status = report.querySelector("[data-geography-status]");
  const group = data.city.features.length || !data.region.features.length ? "city" : "region";
  const locations = data[group];
  const points = locations.features;
  const basemap = await loadBasemap();
  if (!report.isConnected) return;

  let map;
  try {
    map = new Map({
      container,
      zoom: points.length === 1 ? (group === "city" ? 4 : 3) : 0.9,
      center: points.length === 1 ? points[0].geometry.coordinates : [0, 18],
      maxZoom: 12,
      scrollZoom: false,
      dragRotate: false,
      maxPitch: 0,
      renderWorldCopies: false,
      transformRequest: url => ({ url, referrerPolicy: "no-referrer" }),
      style: {
        ...basemap,
        version: 8,
        projection: { type: "mercator" },
        sources: {
          ...basemap?.sources,
          countries: {
            type: "geojson", data: "/maps/countries.geojson", attribution: "Natural Earth"
          },
          locations: { type: "geojson", data: locations, attribution: "GeoNames" }
        },
        layers: [
          { id: "ocean", type: "background", paint: { "background-color": "#eef4fc" } },
          { id: "land", type: "fill", source: "countries", paint: { "fill-color": "#d8e3ef" } },
          { id: "borders", type: "line", source: "countries", paint: { "line-color": "#ffffff", "line-width": 1 } },
          ...(basemap?.layers.filter(layer => layer.type !== "background") || []),
          {
            id: "click-locations", type: "circle", source: "locations",
            paint: {
              "circle-color": "#2d61c0",
              "circle-opacity": 0.85,
              "circle-radius": ["interpolate", ["linear"], ["sqrt", ["get", "count"]], 1, 5, 10, 14, 40, 24],
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 1.5
            }
          }
        ]
      }
    });
  } catch {
    container.hidden = true;
    status.textContent = "The map is unavailable in this browser. Location counts are listed below.";
    return;
  }
  container.geographyMap = map;
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  const popup = new Popup({ closeButton: true, offset: 12 });
  const number = new Intl.NumberFormat();

  if (!points.length) {
    status.textContent = "No city or region locations to map for this date range.";
  } else if (points.length > 1) {
    const bounds = new LngLatBounds();
    points.forEach(point => bounds.extend(point.geometry.coordinates));
    if (bounds.getEast() - bounds.getWest() < 140) {
      map.fitBounds(bounds, { padding: 44, maxZoom: 5, animate: false });
    }
  }
  map.on("mouseenter", "click-locations", () => { map.getCanvas().style.cursor = "pointer"; });
  map.on("mouseleave", "click-locations", () => { map.getCanvas().style.cursor = ""; });
  map.on("click", "click-locations", event => {
    const [point] = event.features;
    const { label, count, href } = point.properties;
    const content = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = label;
    const link = document.createElement("a");
    link.href = href;
    link.textContent = number.format(count) + (count === 1 ? " click" : " clicks");
    content.append(title, document.createElement("br"), link);
    popup.setLngLat(point.geometry.coordinates).setDOMContent(content).addTo(map);
  });
}

function initializeGeography(event) {
  (event?.target || document).querySelectorAll("[data-geography]").forEach(showGeography);
}

initializeGeography();
document.addEventListener("htmx:afterSwap", initializeGeography);
document.addEventListener("htmx:beforeCleanupElement", event => {
  event.target.geographyMap?.remove();
});
