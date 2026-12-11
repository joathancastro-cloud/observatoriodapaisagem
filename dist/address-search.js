"use strict";

window.setupAddressSearch = function setupAddressSearch(map, onLocation) {
  const search = document.getElementById("address-search");
  const form = search.querySelector("form");
  const input = document.getElementById("address-query");
  const panel = document.getElementById("address-panel");
  const status = document.getElementById("address-status");
  const results = document.getElementById("address-results");
  const submit = form.querySelector("button");
  const cache = new Map();
  let currentSearch;
  let lastSent = -Infinity;
  let marker;

  function describe(feature) {
    const [lng, lat] = feature.geometry?.coordinates || [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    const data = feature.properties || {};
    const street = [data.street, data.housenumber].filter(Boolean).join(", ");
    const title = data.name && data.name !== data.housenumber ? data.name : street;
    const context = [...new Set([street, data.district, data.locality, data.city, data.county, data.state, data.postcode])]
      .filter((part) => part && part !== title).join(", ");
    const type = data.type || data.osm_value;
    return {
      lat, lng, title: title || "Endereço", context,
      zoom: data.housenumber ? 18 : ["city", "state", "county", "country"].includes(type) ? 12 : 16,
    };
  }

  function busy(value) {
    submit.disabled = value;
    results.setAttribute("aria-busy", String(value));
  }

  function hidePanel() {
    panel.hidden = true;
  }

  function showLocation(place) {
    hidePanel();
    if (marker) marker.remove();
    const location = L.latLng(place.lat, place.lng);
    const label = [place.title, place.context].filter(Boolean).join(" · ");
    const markerIcon = L.divIcon({
      className: "address-marker", iconSize: [28, 28], iconAnchor: [14, 34],
      html: '<div class="address-marker-pin"><svg class="icon" aria-hidden="true"><use href="#i-pin"></use></svg></div>',
    });
    marker = L.marker(location, { icon: markerIcon, title: label, alt: label }).addTo(map);
    marker.getElement().setAttribute("aria-label", label);
    map.setView(location, place.zoom, { animate: false });
    map.getContainer().focus({ preventScroll: true });

    if (onLocation) {
      const inspect = () => onLocation(location, label);
      marker.on("click", inspect);
      inspect();
    } else {
      const popup = document.createElement("p");
      popup.textContent = label;
      marker.bindPopup(popup).openPopup();
    }
  }

  function listPlaces(places) {
    status.textContent = places.length
      ? "Selecione um endereço"
      : "Nenhum endereço encontrado. Tente incluir o bairro ou o município.";
    results.replaceChildren();
    for (const place of places) {
      const item = document.createElement("li");
      const choice = document.createElement("button");
      const name = document.createElement("strong");
      choice.type = "button";
      choice.className = "address-choice";
      name.textContent = place.title;
      choice.append(name);
      if (place.context) {
        const detail = document.createElement("span");
        detail.textContent = place.context;
        choice.append(detail);
      }
      choice.addEventListener("click", () => showLocation(place));
      item.append(choice);
      results.append(item);
    }
  }

  async function searchAddresses(query, signal) {
    const now = performance.now();
    const wait = 1000 - (now - lastSent);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if (signal.aborted) return [];
    lastSent = performance.now();
    const url = new URL(search.dataset.endpoint);
    url.search = new URLSearchParams({
      q: query, limit: "6", lang: "default", countrycode: "BR",
      lat: "-1.4558", lon: "-48.5039", zoom: "12", location_bias_scale: "0.2",
    });
    const response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "strict-origin-when-cross-origin" });
    if (!response.ok) throw new Error("Geocodificador indisponível");
    const data = await response.json();
    if (!Array.isArray(data.features)) throw new Error("Resposta da busca inválida");
    return data.features.map(describe).filter(Boolean);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const query = input.value.trim().replace(/\s+/g, " ");
    panel.hidden = false;
    if (query.length < 3) {
      status.textContent = "Digite pelo menos três caracteres.";
      return;
    }
    if (currentSearch) return;
    const key = query.toLocaleLowerCase("pt-BR");
    if (cache.has(key)) {
      listPlaces(cache.get(key));
      return;
    }

    results.replaceChildren();
    status.textContent = "Buscando endereços…";
    busy(true);
    const controller = new AbortController();
    currentSearch = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const places = await searchAddresses(query, controller.signal);
      if (currentSearch !== controller) return;
      cache.set(key, places);
      if (cache.size > 24) cache.delete(cache.keys().next().value);
      listPlaces(places);
    } catch {
      if (currentSearch === controller) status.textContent = "Busca de endereços indisponível agora. Tente novamente.";
    } finally {
      clearTimeout(timeout);
      if (currentSearch === controller) {
        currentSearch = null;
        busy(false);
      }
    }
  });

  input.addEventListener("focus", () => { panel.hidden = false; });
  input.addEventListener("input", () => {
    currentSearch?.abort();
    currentSearch = null;
    busy(false);
    results.replaceChildren();
    status.textContent = "Informe a rua e o número, ou o CEP.";
    panel.hidden = false;
    if (input.value === "" && marker) {
      marker.remove();
      marker = null;
    }
  });
  document.getElementById("address-dismiss").addEventListener("click", () => {
    input.focus();
    hidePanel();
  });
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || panel.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    input.focus();
    hidePanel();
  });
  search.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !search.contains(event.relatedTarget)) hidePanel();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!search.contains(event.target)) hidePanel();
  });

  status.textContent = "Informe a rua e o número, ou o CEP.";
  search.hidden = false;
};
