"use strict";

const byId = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const amountNumber = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sampleNumber = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
const smallSampleNumber = new Intl.NumberFormat("pt-BR", { notation: "scientific", maximumSignificantDigits: 4 });
const degrees = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 5, maximumFractionDigits: 5, useGrouping: false,
});
const studyBounds = [[-1.47923, -48.508], [-1.27593, -48.37043]];
const defaultLayers = new Set(["belem-continental", "ndvi"]);
const drawingOrder = { raster: 0, census: 1, vector: 2 };
const censusNoData = "#a2adb4";
const vectorStyles = {
  brasil: { color: "#592387", weight: 2.1 },
  para: { color: "#20428e", weight: 2.1 },
  belem: { color: "#005a82", weight: 2.4, dashArray: "8 6" },
  "belem-continental": { color: "#064d3f", weight: 2.5 },
  vegetacao: { color: "#124e2d", fillColor: "#53b665", weight: 1, fillOpacity: 0.84 },
};
const groups = [
  { title: "Limites territoriais", icon: "outline", contains: (layer) => layer.type === "vector" && layer.id !== "vegetacao" },
  { title: "Vegetação e índices", icon: "leaf", open: true, contains: (layer) => ["vegetacao", "ndvi", "iap"].includes(layer.id) },
  { title: "Setores censitários", icon: "sectors", contains: (layer) => layer.type === "census" },
  { title: "Relevo e ocupação urbana", icon: "buildings", contains: (layer) => layer.group === "Relevo e ocupação urbana" },
  { title: "Métricas da paisagem", icon: "grid", query: true, contains: (layer) => layer.group === "Vegetação e paisagem" && !["iap", "ndvi"].includes(layer.id) },
  { title: "Temperatura", icon: "thermo", query: true, contains: (layer) => layer.group === "Temperatura" },
];
const streetCredit = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const lightPrefix = "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/";
const baseMaps = {
  claro: {
    url: lightPrefix + "World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    labels: lightPrefix + "World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
    maxNativeZoom: 16,
    credit: '<a href="https://goto.arcgisonline.com/maps/World_Light_Gray_Base" target="_blank" rel="noopener">Esri</a>, HERE, Garmin, ' + streetCredit + ", comunidade SIG",
  },
  satelite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    maxNativeZoom: 19,
    credit: '<a href="https://goto.arcgisonline.com/maps/World_Imagery" target="_blank" rel="noopener">Esri</a>, Vantor, Earthstar Geographics, comunidade SIG',
  },
  ruas: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    maxNativeZoom: 19,
    credit: streetCredit + ' · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Corrigir mapa</a>',
  },
};

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content != null) node.textContent = content;
  return node;
}

function icon(name, className = "") {
  const SVG = "http://www.w3.org/2000/svg";
  const node = document.createElementNS(SVG, "svg");
  node.setAttribute("class", ("icon " + className).trim());
  node.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG, "use");
  use.setAttribute("href", "#i-" + name);
  node.append(use);
  return node;
}

async function readJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.status + " " + url);
  return response.json();
}

function ramp(layer) {
  const { stops, displayMin, displayMax } = layer;
  const entries = stops.map(({ color, value }) => {
    const percentage = ((value - displayMin) / (displayMax - displayMin)) * 100;
    return color + " " + percentage + "%";
  });
  return "linear-gradient(90deg, " + entries.join(", ") + ")";
}

function censusColor(layer, value) {
  if (!Number.isFinite(value)) return censusNoData;
  const index = layer.palette.findIndex((_, i) => value < layer.breaks[i + 1]);
  return layer.palette[index < 0 ? layer.palette.length - 1 : index];
}

function swatch(layer) {
  const node = element("span", "swatch");
  node.setAttribute("aria-hidden", "true");
  if (layer.type === "raster") {
    node.style.setProperty("--swatch-background", ramp(layer));
  } else if (layer.type === "census") {
    const colors = layer.palette.map((color, index) =>
      color + " " + (100 * index / layer.palette.length) + "% " + (100 * (index + 1) / layer.palette.length) + "%");
    node.style.setProperty("--swatch-background", "linear-gradient(90deg, " + colors.join(", ") + ")");
  } else {
    const style = vectorStyles[layer.id];
    node.style.setProperty("--swatch-color", style.color);
    node.classList.add("is-outline");
    if (style.fillColor) node.style.setProperty("--swatch-background", style.fillColor);
    if (style.dashArray) node.classList.add("is-dashed");
  }
  return node;
}

function init() {
  if (!window.L) throw new Error("Biblioteca de mapas indisponível");
  const map = L.map("map", {
    zoomControl: false, attributionControl: false, minZoom: 3, maxZoom: 19, zoomSnap: 0.5,
  });
  const help = createMetricHelp();
  const panel = byId("layers-panel");
  const clearLayersButton = byId("clear-layers");
  const mapShell = byId("map-shell");
  const mapTools = mapShell.querySelector(".map-tools");
  const addressSearch = byId("address-search");
  const mobile = window.matchMedia("(max-width: 720px)");
  const layers = [];
  const groupControls = [];
  const study = createMapStudy(readJson);
  let census;
  let censusRequest;
  let sectorAt;
  let baseLayer;
  let baseLabels;
  let nextOrder = 0;
  const labelPane = map.createPane("base-labels");
  labelPane.style.zIndex = "399";
  labelPane.style.pointerEvents = "none";
  map.createPane("territorios").style.zIndex = "416";
  map.createPane("vegetacao").style.zIndex = "408";
  const vectorsRenderer = L.canvas({ pane: "territorios", padding: 0.3 });
  const vegetationRenderer = L.canvas({ pane: "vegetacao", padding: 0.3 });

  function mapInsets() {
    const frame = map.getContainer().getBoundingClientRect();
    return {
      top: Math.max(76, addressSearch.querySelector(".address-form").getBoundingClientRect().bottom - frame.top + 10),
      right: Math.max(12, frame.right - mapTools.getBoundingClientRect().left + 9),
      bottom: 50,
    };
  }

  function fit(bounds, isStudy = false) {
    const edge = mobile.matches ? 30 : 36;
    const below = mobile.matches ? 63 : 68;
    map.fitBounds(bounds, {
      paddingTopLeft: [edge, Math.max(84, mapInsets().top)],
      paddingBottomRight: [edge, below],
      maxZoom: isStudy ? 13 : 17,
      animate: false,
    });
  }

  function setBase(id) {
    const base = baseMaps[id];
    if (baseLayer) map.removeLayer(baseLayer);
    if (baseLabels) map.removeLayer(baseLabels);
    byId("map-notices").textContent = "";
    byId("attribution").innerHTML = base.credit;
    const options = { maxNativeZoom: base.maxNativeZoom, maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin" };
    const tiles = L.tileLayer(base.url, options);
    baseLayer = tiles;
    let loaded = 0;
    let failed = 0;
    tiles.on("loading", () => { loaded = 0; failed = 0; });
    tiles.on("tileload", () => { loaded += 1; });
    tiles.on("tileerror", () => { failed += 1; });
    tiles.on("load", () => {
      if (baseLayer !== tiles || loaded + failed === 0) return;
      byId("map-notices").textContent = loaded === 0
        ? "Mapa de base indisponível. Selecione outra base ou verifique a conexão."
        : "";
    });
    tiles.addTo(map);
    baseLabels = base.labels ? L.tileLayer(base.labels, { ...options, pane: "base-labels" }).addTo(map) : null;
  }

  function coordinatesText({ lat, lng }) {
    const longitude = ((lng + 180) % 360 + 360) % 360 - 180;
    return degrees.format(Math.abs(lat)) + "° " + (lat < 0 ? "S" : "N")
      + "  ·  " + degrees.format(Math.abs(longitude)) + "° " + (longitude < 0 ? "O" : "L");
  }

  function updateCoordinates(latlng) {
    byId("coordinates").textContent = coordinatesText(latlng);
  }

  function updateZoom() {
    byId("zoom-in").disabled = map.getZoom() >= map.getMaxZoom();
    byId("zoom-out").disabled = map.getZoom() <= map.getMinZoom();
  }

  function setPanel(open, restoreFocus = false) {
    panel.classList.toggle("is-open", open);
    byId("panel-toggle").setAttribute("aria-expanded", String(open));
    if (open) byId("panel-close").focus();
    else if (restoreFocus && mobile.matches) byId("panel-toggle").focus();
  }

  function censusValue(layer, value) {
    if (!Number.isFinite(value)) return "Sem dado";
    if (layer.unit === "%") return sampleNumber.format(value) + "\u00a0%";
    return amountNumber.format(value) + (layer.unit ? "\u00a0" + layer.unit : "");
  }

  function appendCensusLegend(item, layer) {
    const classes = element("ul", "legend-classes");
    if (layer.unit) item.append(element("div", "legend-unit", layer.unit));
    layer.palette.forEach((color, index) => {
      const first = number.format(layer.breaks[index]);
      const last = number.format(layer.breaks[index + 1]);
      const row = element("li", "legend-class");
      const chip = element("span", "legend-chip");
      chip.style.backgroundColor = color;
      chip.setAttribute("aria-hidden", "true");
      const label = first + (index === layer.palette.length - 1 ? " a " : " a < ") + last;
      row.append(chip, element("span", "", label));
      classes.append(row);
    });
    if (layer.noDataCount > 0) {
      const row = element("li", "legend-class");
      const chip = element("span", "legend-chip");
      chip.style.backgroundColor = censusNoData;
      chip.setAttribute("aria-hidden", "true");
      row.append(chip, element("span", "", "Sem dado"));
      classes.append(row);
    }
    item.append(classes);
  }

  function updateLegend() {
    const active = layers.filter((layer) => layer.selected);
    byId("active-count").textContent = active.length + (active.length === 1 ? " ativa" : " ativas");
    clearLayersButton.setAttribute("aria-disabled", String(active.length === 0));
    const visible = active.filter((layer) => layer.ready && layer.opacity > 0)
      .sort((a, b) => drawingOrder[b.type] - drawingOrder[a.type] || b.order - a.order);
    const legend = byId("legend-content");
    help.closeWithin(legend);
    if (visible.length === 0) {
      const message = active.some((layer) => !layer.ready)
        ? "Carregando camadas…"
        : active.length ? "Aumente a opacidade para ver a legenda." : "Ative uma camada para ver a legenda.";
      legend.replaceChildren(element("p", "legend-empty", message));
      return;
    }
    const items = visible.map((layer) => {
      const item = element("div", "legend-item");
      const title = element("div", "legend-title");
      title.textContent = layer.label;
      if (layer.type === "vector") title.prepend(swatch(layer));
      const info = help.button(layer.id);
      if (info) title.append(info);
      item.append(title);
      if (layer.type === "raster") {
        const palette = element("div", "legend-ramp");
        palette.style.background = ramp(layer);
        const ticks = element("div", "legend-ticks");
        const { displayMin, displayMax } = layer;
        const middle = (displayMin + displayMax) / 2;
        ticks.append(
          element("span", "", number.format(displayMin)),
          element("span", "middle-tick", number.format(middle)),
          element("span", "", number.format(displayMax)),
        );
        item.append(palette, ticks);
        if (layer.unit) item.append(element("div", "legend-unit", layer.unit));
      } else if (layer.type === "census") {
        appendCensusLegend(item, layer);
      }
      return item;
    });
    legend.replaceChildren(...items);
  }

  function updateLayerRow(layer) {
    const { row, checkbox, controls, status } = layer.ui;
    checkbox.checked = layer.selected;
    row.classList.toggle("is-visible", checkbox.checked);
    controls.hidden = !checkbox.checked;
    status.classList.toggle("loading", Boolean(layer.loading));
    status.textContent = layer.error
      ? "Falha ao carregar. Ative novamente para tentar."
      : layer.selected && layer.loading ? "Carregando…" : "";
    status.hidden = status.textContent === "";
  }

  function featureDetails(layer, properties) {
    const popup = element("details", "feature-details");
    popup.append(element("summary", "", layer.label));
    const fields = element("dl");
    for (const [key, label] of Object.entries(layer.fields || {})) {
      const value = properties?.[key];
      if (value == null || value === "") continue;
      fields.append(element("dt", "", label), element("dd", "", typeof value === "number" ? number.format(value) : value));
    }
    if (fields.childElementCount) popup.append(fields);
    if (layer.description) {
      const note = element("p", "feature-note", layer.description);
      popup.append(note);
    }
    return popup;
  }

  function sectorDetails(properties) {
    const section = element("section", "census-popup");
    section.append(element("h4", "", "Setor censitário " + properties.sector));
    const place = [...new Set([properties.neighborhood, properties.district].filter(Boolean))].join(" · ");
    if (place) section.append(element("p", "census-popup-place", place));
    const values = element("dl", "point-values census-values");
    for (const layer of census.layers) {
      const value = properties[layer.field];
      values.append(
        element("dt", "", layer.label),
        element("dd", Number.isFinite(value) ? "" : "point-missing", censusValue(layer, value)),
      );
    }
    section.append(values);
    return section;
  }

  function resultSection(group, samples) {
    const section = element("section", "point-result-group");
    section.append(element("h4", "", group.title));
    const values = element("dl", "point-values");
    for (const layer of layers.filter(group.contains)) {
      const value = samples.get(layer.id);
      const missing = value == null;
      let text;
      if (missing) {
        text = value === null ? "Sem dado" : "Indisponível";
      } else {
        const formatter = value !== 0 && Math.abs(value) < 0.0001 ? smallSampleNumber : sampleNumber;
        text = formatter.format(value) + (layer.unit ? "\u00a0" + layer.unit : "");
      }
      const term = element("dt");
      const info = help.button(layer.id);
      if (info) {
        term.className = "metric-help-term";
        term.append(element("span", "", layer.label), info);
      } else {
        term.textContent = layer.label;
      }
      values.append(term, element("dd", missing ? "point-missing" : "", text));
    }
    section.append(values);
    return section;
  }

  async function inspectPoint(latlng, address, { details } = {}) {
    const content = element("article", "point-popup");
    content.append(element("h3", "", "Consulta no ponto"));
    if (address) content.append(element("p", "point-address", address));
    content.append(element("p", "point-coordinates", coordinatesText(latlng)));
    if (sectorAt && layers.some((layer) => layer.type === "census" && layer.selected && layer.ready && layer.opacity > 0)) {
      const sector = sectorAt(latlng);
      if (sector) content.append(sectorDetails(sector));
    }
    const result = element("div", "point-results");
    result.setAttribute("role", "status");
    result.append(element("p", "point-message", "Consultando os rasters…"));
    content.append(result);
    if (details) content.append(details);
    const { x, y } = map.getSize();
    const { top, right, bottom } = mapInsets();
    // Leave room for the popup margins and tip as well as the map controls.
    const width = Math.min(370, x - right - 50);
    const popup = L.popup({
      className: "point-map-popup",
      minWidth: Math.min(290, width),
      maxWidth: width,
      maxHeight: Math.max(90, Math.min(430, y - top - bottom - 38)),
      autoPanPaddingTopLeft: [10, top],
      autoPanPaddingBottomRight: [right, bottom],
    }).setLatLng(latlng).setContent(content).openOn(map);
    const scrollArea = popup.getElement().querySelector(".leaflet-popup-content");
    scrollArea.tabIndex = 0;
    scrollArea.setAttribute("aria-label", "Dados do ponto");
    if (details) details.addEventListener("toggle", () => popup.update());

    try {
      if (!await catalogReady) throw new Error("Catálogo indisponível");
      const samples = await study.sample(latlng);
      if (!popup.isOpen()) return;
      if (samples === null) {
        result.replaceChildren(element("p", "point-message", "Fora do recorte de Belém continental."));
      } else {
        result.replaceChildren(...groups.filter((group) => group.query).map((group) => resultSection(group, samples)));
      }
    } catch (error) {
      console.warn("Consulta raster indisponível", error);
      result.replaceChildren(element("p", "point-message", "Não foi possível consultar os valores. Clique novamente para tentar."));
    }
    if (popup.isOpen()) popup.update();
  }

  function applyOpacity(layer) {
    if (!layer.mapLayer) return;
    if (layer.type === "raster") {
      layer.mapLayer.setOpacity(layer.opacity);
    } else if (layer.type === "census") {
      layer.mapLayer.setStyle({ opacity: layer.opacity * 0.9, fillOpacity: layer.opacity });
    } else {
      const style = vectorStyles[layer.id];
      layer.mapLayer.setStyle({ opacity: layer.opacity, fillOpacity: (style.fillOpacity || 0) * layer.opacity });
    }
  }

  function layerFailed(layer, error) {
    console.warn(layer.source, error);
    if (layer.mapLayer) map.removeLayer(layer.mapLayer);
    layer.mapLayer = null;
    layer.selected = false;
    layer.loading = false;
    layer.ready = false;
    layer.error = true;
    updateLayerRow(layer);
    updateLegend();
  }

  async function loadVector(layer) {
    const vegetation = layer.id === "vegetacao";
    const style = vectorStyles[layer.id];
    try {
      const shape = await (layer.id === "belem-continental" ? study.geometry() : readJson(layer.url));
      const rendering = {
        pane: vegetation ? "vegetacao" : "territorios",
        renderer: vegetation ? vegetationRenderer : vectorsRenderer,
      };
      const casing = vegetation ? null : L.geoJSON(shape, {
        ...rendering,
        interactive: false,
        style: { ...style, color: "#f8fffb", weight: style.weight + 2.6, fill: false },
      });
      const paths = L.geoJSON(shape, {
        ...rendering,
        bubblingMouseEvents: false,
        style: { ...style, fill: !!style.fillColor },
        onEachFeature: (feature, path) => path.on("click", (event) => {
          void inspectPoint(event.latlng, "", { details: featureDetails(layer, feature.properties) });
        }),
      });
      layer.mapLayer = casing ? L.featureGroup([casing, paths]) : paths;
      applyOpacity(layer);
      if (layer.selected) layer.mapLayer.addTo(map);
      layer.loading = false;
      layer.ready = true;
      updateLayerRow(layer);
      updateLegend();
    } catch (error) {
      layerFailed(layer, error);
    }
  }

  async function loadCensus(layer) {
    try {
      censusRequest ??= readJson(census.url)
        .then((geometry) => {
          sectorAt = study.sectorLookup(geometry);
          return geometry;
        })
        .catch((error) => {
          censusRequest = null;
          throw error;
        });
      const geometry = await censusRequest;
      const pane = "census-" + layer.id;
      if (!map.getPane(pane)) {
        const style = map.createPane(pane).style;
        style.zIndex = "400";
        style.pointerEvents = "none";
      }
      layer.mapLayer = L.geoJSON(geometry, {
        pane,
        renderer: L.canvas({ pane, padding: 0.25 }),
        interactive: false,
        style: ({ properties }) => ({
          color: "#293930", weight: 0.64, fill: true,
          fillColor: censusColor(layer, properties[layer.field]),
        }),
      });
      applyOpacity(layer);
      if (layer.selected) layer.mapLayer.addTo(map);
      layer.loading = false;
      layer.ready = true;
      arrangeLayers("census");
      updateLayerRow(layer);
      updateLegend();
    } catch (error) {
      layerFailed(layer, error);
    }
  }

  async function loadRaster(layer) {
    try {
      const clip = await study.rasterClip(layer.id, layer.bounds);
      if (!layer.selected) {
        layer.loading = false;
        return;
      }
      const paneName = "raster-" + layer.id;
      if (!map.getPane(paneName)) map.createPane(paneName).style.zIndex = "300";
      const overlay = L.imageOverlay(layer.url, layer.bounds, {
        pane: paneName, opacity: layer.opacity, alt: layer.label,
      });
      layer.mapLayer = overlay;
      overlay.once("add", () => { overlay.getElement().style.clipPath = clip; });
      overlay.once("load", () => {
        layer.loading = false;
        layer.ready = true;
        updateLayerRow(layer);
        updateLegend();
      });
      overlay.once("error", (error) => layerFailed(layer, error));
      overlay.addTo(map);
      arrangeLayers("raster");
    } catch (error) {
      layerFailed(layer, error);
    }
  }

  function arrangeLayers(type) {
    const baseZ = type === "raster" ? 300 : 400;
    layers.filter((layer) => layer.type === type && layer.mapLayer)
      .sort((a, b) => a.order - b.order).forEach((layer, index) => {
        map.getPane(type + "-" + layer.id).style.zIndex = String(baseZ + index);
      });
  }

  function setLayer(layer, enabled, { refreshLegend = true } = {}) {
    layer.selected = enabled;
    layer.error = false;
    if (enabled) {
      layer.order = ++nextOrder;
      if (layer.mapLayer) {
        layer.mapLayer.addTo(map);
      } else if (!layer.loading) {
        layer.loading = true;
        if (layer.type === "raster") void loadRaster(layer);
        else if (layer.type === "census") void loadCensus(layer);
        else void loadVector(layer);
      }
    } else if (layer.mapLayer) {
      map.removeLayer(layer.mapLayer);
    }
    if (enabled && layer.type !== "vector") arrangeLayers(layer.type);
    updateLayerRow(layer);
    if (refreshLegend) updateLegend();
  }

  function makeLayerRow(layer) {
    const row = element("div", "layer-row");
    const choice = element("label", "layer-choice");
    const checkbox = element("input");
    checkbox.type = "checkbox";
    checkbox.id = "layer-" + layer.id;
    checkbox.setAttribute("role", "switch");
    choice.append(swatch(layer), element("span", "layer-label", layer.label), checkbox, element("span", "switch"));
    checkbox.addEventListener("change", () => setLayer(layer, checkbox.checked));
    const info = help.button(layer.id);
    const heading = info ? element("div", "layer-row-heading") : choice;
    if (info) heading.append(choice, info);
    else if (layer.description) choice.title = layer.description;

    const controls = element("div", "layer-options");
    const opacityLabel = element("label", "opacity-control");
    const opacity = element("input");
    opacity.type = "range";
    opacity.id = "opacity-" + layer.id;
    opacity.min = "0";
    opacity.max = "100";
    opacity.value = String(Math.round(layer.opacity * 100));
    opacity.setAttribute("aria-label", "Opacidade de " + layer.label);
    opacity.setAttribute("aria-valuetext", opacity.value + "%");
    const value = element("output", "", opacity.value + "%");
    value.htmlFor = opacity.id;
    value.setAttribute("aria-hidden", "true");
    opacity.addEventListener("input", () => {
      layer.opacity = Number(opacity.value) / 100;
      value.textContent = opacity.value + "%";
      opacity.setAttribute("aria-valuetext", value.textContent);
      applyOpacity(layer);
      updateLegend();
    });
    opacityLabel.append(element("span", "", "Opacidade"), opacity, value);
    const fitButton = element("button", "icon-button layer-fit");
    fitButton.type = "button";
    fitButton.title = "Enquadrar " + layer.label;
    fitButton.setAttribute("aria-label", fitButton.title);
    fitButton.append(icon("target"));
    fitButton.addEventListener("click", () => {
      setPanel(false, true);
      fit(layer.bounds);
    });
    controls.append(opacityLabel, fitButton);
    const status = element("p", "layer-state");
    status.setAttribute("role", "status");
    row.append(heading, controls, status);
    layer.ui = { row, checkbox, controls, status };
    updateLayerRow(layer);
    return row;
  }

  function setupLayerTree() {
    const host = byId("layer-groups");
    host.replaceChildren();
    for (const config of groups) {
      const members = layers.filter(config.contains);
      if (members.length === 0) continue;
      const detail = element("details", "layer-group");
      detail.open = !!config.open;
      const summary = element("summary", "group-summary");
      const count = element("span", "group-count", members.length);
      count.setAttribute("aria-hidden", "true");
      summary.append(icon(config.icon), element("span", "", config.title), count, icon("chevron", "group-chevron"));
      const rows = element("div", "group-rows");
      members.forEach((layer) => rows.append(makeLayerRow(layer)));
      detail.append(summary, rows);
      groupControls.push({ detail, members, count, openBeforeSearch: detail.open });
      host.append(detail);
    }
    const empty = element("p", "panel-message", "Nenhuma camada encontrada.");
    empty.hidden = true;
    host.append(empty);
    const normalize = (value) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    let searching = false;
    byId("layer-search").addEventListener("input", ({ target }) => {
      const term = normalize(target.value.trim());
      let hits = 0;
      for (const control of groupControls) {
        const { detail, members, count } = control;
        if (term && !searching) control.openBeforeSearch = detail.open;
        let matches = 0;
        for (const layer of members) {
          const match = normalize([layer.label, layer.source, layer.sourceField].filter(Boolean).join(" ")).includes(term);
          layer.ui.row.hidden = !match;
          if (match) matches += 1;
        }
        detail.hidden = matches === 0;
        if (term && matches) detail.open = true;
        else if (!term && searching) detail.open = control.openBeforeSearch;
        count.textContent = matches;
        hits += matches;
      }
      empty.hidden = hits > 0;
      searching = !!term;
    });
    layers.forEach((layer) => {
      if (defaultLayers.has(layer.id)) setLayer(layer, true);
    });
  }

  map.on("popupopen", () => mapShell.classList.add("is-inspecting"));
  map.on("popupclose", ({ popup }) => {
    help.closeWithin(popup.getElement());
    mapShell.classList.remove("is-inspecting");
  });
  window.setupAddressSearch(map, (latlng, address) => { void inspectPoint(latlng, address); });
  fit(studyBounds, true);
  const scale = L.control.scale({ metric: true, imperial: false, maxWidth: 90 }).addTo(map);
  byId("scale-host").append(scale.getContainer());
  byId("base-options").addEventListener("change", ({ target }) => setBase(target.value));
  setBase(byId("base-options").querySelector("input:checked").value);
  byId("zoom-in").addEventListener("click", () => map.zoomIn());
  byId("zoom-out").addEventListener("click", () => map.zoomOut());
  byId("reset-view").addEventListener("click", () => fit(studyBounds, true));
  map.on("zoomend", updateZoom);
  map.on("mousemove", (event) => updateCoordinates(event.latlng));
  map.on("mouseout moveend", () => updateCoordinates(map.getCenter()));
  updateCoordinates(map.getCenter());
  updateZoom();

  const fullscreen = byId("fullscreen");
  if (!document.fullscreenEnabled) fullscreen.hidden = true;
  fullscreen.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await mapShell.requestFullscreen();
    } catch {
      byId("map-notices").textContent = "Tela cheia indisponível neste navegador.";
    }
  });
  document.addEventListener("fullscreenchange", () => {
    const title = document.fullscreenElement ? "Sair da tela cheia" : "Tela cheia";
    fullscreen.title = title;
    fullscreen.setAttribute("aria-label", title);
  });
  new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(mapShell);
  byId("about-toggle").addEventListener("click", () => byId("about-dialog").showModal());
  byId("panel-toggle").addEventListener("click", () => setPanel(!panel.classList.contains("is-open")));
  byId("panel-close").addEventListener("click", () => setPanel(false, true));
  clearLayersButton.addEventListener("click", () => {
    if (clearLayersButton.getAttribute("aria-disabled") === "true") return;
    for (const layer of layers) {
      if (layer.selected) setLayer(layer, false, { refreshLegend: false });
    }
    updateLegend();
  });
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && mobile.matches) setPanel(false, true);
  });
  mobile.addEventListener("change", () => setPanel(false));

  const censusCatalog = readJson("data/census.json?v=contraste").catch((error) => {
    console.error("Catálogo de setores indisponível", error);
    return null;
  });
  const catalogReady = Promise.all([readJson("data/vectors.json"), readJson("data/rasters.json?v=legenda"), censusCatalog])
    .then(([vectors, rasters, censusData]) => {
      vectors.forEach((layer) => layers.push({ ...layer, type: "vector", opacity: 1 }));
      rasters.forEach((layer) => layers.push({ ...layer, type: "raster" }));
      census = censusData;
      if (census) {
        census.layers.forEach((layer) => layers.push({
          ...layer, type: "census", bounds: census.bounds, source: census.source, opacity: 0.84,
        }));
      }
      setupLayerTree();
      if (!census) {
        byId("layer-groups").append(element("p", "panel-message error", "O catálogo de setores censitários está indisponível."));
      }
      return true;
    })
    .catch((error) => {
      console.error(error);
      byId("layer-groups").replaceChildren(element("p", "panel-message error", "Não foi possível carregar o catálogo de camadas."));
      return false;
    });
  map.on("click", ({ latlng }) => { void inspectPoint(latlng); });
  map.getContainer().addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target === map.getContainer()) {
      event.preventDefault();
      void inspectPoint(map.getCenter());
    }
  });
}

try {
  init();
} catch (error) {
  console.error(error);
  byId("map-notices").textContent = "Não foi possível iniciar o mapa.";
}
