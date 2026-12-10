import { LngLatBounds, Map, NavigationControl, Popup, setWorkerUrl } from "/maps/maplibre-gl.mjs";

setWorkerUrl(new URL("/maps/maplibre-gl-worker.mjs", location.origin).href);

function showGeography(report) {
  if (report.dataset.geographyInitialized) return;
  report.dataset.geographyInitialized = "true";
  const data = JSON.parse(report.dataset.geography);
  const container = report.querySelector("[data-geography-map]");
  const level = report.querySelector("[data-geography-level]");
  const status = report.querySelector("[data-geography-status]");
  const flat = report.hasAttribute("data-geography-flat");
  const initialLevel = data.city.features.length || !data.region.features.length ? "city" : "region";
  if (level) level.value = initialLevel;

  let map;
  try {
    map = new Map({
      container,
      zoom: 0.9,
      center: [0, 18],
      maxZoom: 8,
      scrollZoom: false,
      ...(flat && { dragRotate: false, maxPitch: 0, renderWorldCopies: false }),
      style: {
        version: 8,
        projection: { type: flat ? "mercator" : "globe" },
        sources: {
          countries: {
            type: "geojson", data: "/maps/countries.geojson", attribution: "Natural Earth"
          },
          locations: { type: "geojson", data: data[initialLevel], attribution: "GeoNames" }
        },
        layers: [
          { id: "ocean", type: "background", paint: { "background-color": "#eef4fc" } },
          { id: "land", type: "fill", source: "countries", paint: { "fill-color": "#d8e3ef" } },
          { id: "borders", type: "line", source: "countries", paint: { "line-color": "#ffffff", "line-width": 1 } },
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
    if (level) level.disabled = true;
    status.textContent = "The map is unavailable in this browser. Location counts are listed below.";
    return;
  }
  container.geographyMap = map;
  if (flat) map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  const popup = new Popup({ closeButton: true, offset: 12 });
  const number = new Intl.NumberFormat();

  function refresh() {
    const selectedLevel = level?.value || initialLevel;
    const selection = data[selectedLevel];
    status.textContent = selection.features.length
      ? ""
      : "No " + (selectedLevel === "city" ? "city" : "state or region") + " locations to map for this date range.";
    map.getSource("locations").setData(selection);
    popup.remove();
    if (selection.features.length === 1) {
      map.jumpTo({ center: selection.features[0].geometry.coordinates, zoom: selectedLevel === "city" ? 4 : 3 });
    } else if (selection.features.length > 1) {
      const bounds = new LngLatBounds();
      selection.features.forEach(point => bounds.extend(point.geometry.coordinates));
      if (bounds.getEast() - bounds.getWest() < 140) {
        map.fitBounds(bounds, { padding: 44, maxZoom: 5, animate: false });
      } else {
        map.jumpTo({ center: [0, 18], zoom: 0.9 });
      }
    } else {
      map.jumpTo({ center: [0, 18], zoom: 0.9 });
    }
  }

  map.once("load", () => {
    refresh();
    level?.addEventListener("change", refresh);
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
