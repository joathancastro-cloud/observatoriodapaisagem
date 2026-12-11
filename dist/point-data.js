"use strict";

function createMapStudy(readJson) {
  const svgNamespace = "http://www.w3.org/2000/svg";
  const clipPaths = new Map();
  const tileCache = new Map();
  const tileCacheLimit = 24;
  let geometryRequest;
  let polygonsRequest;
  let catalogRequest;
  let clipDefinitions;

  function geometry() {
    geometryRequest ??= readJson("data/belem-continental.geojson").catch((error) => {
      geometryRequest = null;
      polygonsRequest = null;
      throw error;
    });
    return geometryRequest;
  }

  function toMercator(lng, lat) {
    return L.Projection.SphericalMercator.project(L.latLng(lat, lng));
  }

  function projectGeometry(geometry) {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    return polygons.map((polygon) => polygon.map((ring) => ring.map(([lng, lat]) => toMercator(lng, lat))));
  }

  function projectedPolygons() {
    polygonsRequest ??= geometry().then((collection) =>
      collection.features.flatMap(({ geometry }) => projectGeometry(geometry)));
    return polygonsRequest;
  }

  // Reports whether a point is within a ring or on one of its segments.
  function ringPosition(point, ring) {
    const tolerance = 0.000001;
    let inside = false;
    for (let index = 1; index < ring.length; index += 1) {
      const previous = ring[index - 1];
      const current = ring[index];
      const dx = current.x - previous.x;
      const dy = current.y - previous.y;
      if (dx === 0 && dy === 0) continue;
      const offsetX = point.x - previous.x;
      const offsetY = point.y - previous.y;
      if (
        Math.abs(offsetX * dy - offsetY * dx) <= tolerance * Math.hypot(dx, dy)
        && point.x >= Math.min(previous.x, current.x) - tolerance
        && point.x <= Math.max(previous.x, current.x) + tolerance
        && point.y >= Math.min(previous.y, current.y) - tolerance
        && point.y <= Math.max(previous.y, current.y) + tolerance
      ) return "edge";
      if ((previous.y > point.y) !== (current.y > point.y) && offsetX < offsetY * dx / dy) {
        inside = !inside;
      }
    }
    return inside ? "inside" : "outside";
  }

  function polygonContains(point, [outer, ...holes]) {
    if (ringPosition(point, outer) === "outside") return false;
    return holes.every((hole) => ringPosition(point, hole) !== "inside");
  }

  async function contains(latlng) {
    const polygons = await projectedPolygons();
    const point = toMercator(latlng.lng, latlng.lat);
    return polygons.some((polygon) => polygonContains(point, polygon));
  }

  function sectorLookup(collection) {
    const indexed = collection.features.map(({ geometry, properties }) => {
      const polygons = projectGeometry(geometry);
      const bounds = new L.Bounds();
      for (const [outer] of polygons) {
        for (const point of outer) bounds.extend(point);
      }
      return { bounds, polygons, properties };
    });
    return ({ lng, lat }) => {
      const point = toMercator(lng, lat);
      return indexed.find(({ bounds, polygons }) =>
        bounds.contains(point) && polygons.some((polygon) => polygonContains(point, polygon)))?.properties;
    };
  }

  async function rasterClip(id, bounds) {
    // Leaflet scales the overlay between geographic corners in Web Mercator.
    // Object-relative coordinates keep the vector mask aligned while zooming.
    const key = "study-clip-" + id;
    if (clipPaths.has(key)) return clipPaths.get(key);
    const polygons = await projectedPolygons();
    if (!clipDefinitions) {
      const svg = document.createElementNS(svgNamespace, "svg");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("width", "0");
      svg.setAttribute("height", "0");
      svg.style.position = "absolute";
      clipDefinitions = document.createElementNS(svgNamespace, "defs");
      svg.append(clipDefinitions);
      document.body.append(svg);
    }
    const [[south, west], [north, east]] = bounds;
    const southwest = toMercator(west, south);
    const northeast = toMercator(east, north);
    const width = northeast.x - southwest.x;
    const height = northeast.y - southwest.y;
    const data = polygons.flatMap((rings) => rings.map((ring) => {
      const coordinates = ring.map(({ x, y }) =>
        ((x - southwest.x) / width).toFixed(9) + " " + ((northeast.y - y) / height).toFixed(9));
      return "M" + coordinates.join(" L") + " Z";
    }));
    const clip = document.createElementNS(svgNamespace, "clipPath");
    clip.setAttribute("id", key);
    clip.setAttribute("clipPathUnits", "objectBoundingBox");
    const path = document.createElementNS(svgNamespace, "path");
    path.setAttribute("d", data.join(" "));
    path.setAttribute("clip-rule", "evenodd");
    clip.append(path);
    clipDefinitions.append(clip);
    const reference = "url(#" + key + ")";
    clipPaths.set(key, reference);
    return reference;
  }

  function samplingCatalog() {
    catalogRequest ??= readJson("data/samples.json?v=superficie").then((catalog) => ({
      ...catalog,
      project: proj4("EPSG:4326", catalog.proj4),
      grids: catalog.grids.map((grid) => ({ ...grid, tiles: new Set(grid.tiles) })),
    })).catch((error) => {
      catalogRequest = null;
      throw error;
    });
    return catalogRequest;
  }

  async function loadTile(url, length) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(response.status + " " + url);
    const decompressed = response.body.pipeThrough(new DecompressionStream("gzip"));
    const buffer = await new Response(decompressed).arrayBuffer();
    if (buffer.byteLength !== length) throw new Error("Tamanho de bloco inválido: " + url);
    return new DataView(buffer);
  }

  function cachedTile(url, length) {
    const cached = tileCache.get(url);
    if (cached) {
      tileCache.delete(url);
      tileCache.set(url, cached);
      return cached;
    }
    const request = loadTile(url, length).catch((error) => {
      if (tileCache.get(url) === request) tileCache.delete(url);
      throw error;
    });
    tileCache.set(url, request);
    if (tileCache.size > tileCacheLimit) tileCache.delete(tileCache.keys().next().value);
    return request;
  }

  async function sampleGrid(grid, [x, y], tileSize) {
    const [left, pixelWidth, , top, , pixelHeight] = grid.transform;
    const col = Math.floor((x - left) / pixelWidth);
    const row = Math.floor((y - top) / pixelHeight);
    const tileCol = Math.floor(col / tileSize);
    const tileRow = Math.floor(row / tileSize);
    if (col < 0 || row < 0 || col >= grid.width || row >= grid.height || !grid.tiles.has(tileCol + "-" + tileRow)) {
      return grid.layers.map((id) => [id, null]);
    }
    const url = grid.urlTemplate.replace("{col}", tileCol).replace("{row}", tileRow);
    const bandSize = tileSize * tileSize;
    const pixel = (row % tileSize) * tileSize + (col % tileSize);
    const tile = await cachedTile(url, Float32Array.BYTES_PER_ELEMENT * bandSize * grid.layers.length);
    return grid.layers.map((id, index) => {
      const value = tile.getFloat32(Float32Array.BYTES_PER_ELEMENT * (index * bandSize + pixel), true);
      return [id, Number.isFinite(value) ? value : null];
    });
  }

  async function sample(latlng) {
    if (!await contains(latlng)) return null;
    const { project, grids, tileSize } = await samplingCatalog();
    const point = project.forward([latlng.lng, latlng.lat]);
    const results = await Promise.allSettled(grids.map((grid) => sampleGrid(grid, point, tileSize)));
    for (const result of results) {
      if (result.status === "rejected") console.warn("Falha na leitura de valores raster", result.reason);
    }
    return new Map(results.flatMap((result) => result.status === "fulfilled" ? result.value : []));
  }

  return { geometry, rasterClip, sample, sectorLookup };
}
