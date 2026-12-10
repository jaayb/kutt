const regions = require("./map-regions.json");

const normalize = value => String(value || "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const key = (country, name) => country + ":" + normalize(name);
const regionIndex = new Map();
for (const [country, aliases, lng, lat] of regions) {
  const region = { aliases: aliases.map(normalize), lng, lat };
  for (const alias of aliases) {
    const id = key(country, alias);
    if (!regionIndex.has(id)) regionIndex.set(id, region);
  }
}

let cityIndex;
function citiesFor(country, name) {
  if (!cityIndex) {
    cityIndex = new Map();
    for (const city of require("cities.json")) {
      const id = key(city.country, city.name);
      const group = cityIndex.get(id);
      if (group) group.push(city);
      else cityIndex.set(id, [city]);
    }
  }
  return cityIndex.get(key(country, name)) || [];
}

function mapPoints(rows, level, hrefFor) {
  return rows.flatMap(row => {
    const region = regionIndex.get(key(row.country, row.region));
    let point = region;
    if (level === "city") {
      const aliases = region?.aliases || [normalize(row.region)];
      const candidates = citiesFor(row.country, row.city).filter(city =>
        !row.region || aliases.includes(normalize(city.admin1))
      );
      const [first] = candidates;
      // Skip ambiguous names in different locations. Nearby duplicate entries
      // can describe the same locality.
      point = first && candidates.every(city =>
        Math.abs(city.lat - first.lat) <= 0.2 && Math.abs(city.lng - first.lng) <= 0.2
      ) ? first : null;
    }
    if (!point) return [];
    const value = [level === "city" && row.city, row.region, row.country].filter(Boolean).join(", ");
    return [{
      type: "Feature",
      geometry: { type: "Point", coordinates: [Number(point.lng), Number(point.lat)] },
      properties: { label: value, count: Number(row.total), href: hrefFor(level, value) }
    }];
  });
}

module.exports = function mapLocations({ cities, regions }, hrefFor) {
  return {
    city: { type: "FeatureCollection", features: mapPoints(cities, "city", hrefFor) },
    region: { type: "FeatureCollection", features: mapPoints(regions, "region", hrefFor) }
  };
};
