"use strict";

const metricHelp = {
  pland: {
    title: "PLAND (quantidade)",
    description: "Corresponde ao percentual da paisagem ocupado pela classe de área verde. Quanto maior o valor de PLAND, maior a proporção da paisagem coberta por vegetação. Em Belém, maiores valores de PLAND estiveram associados a menores temperaturas.",
    unit: "porcentagem (%).",
  },
  "area-mn": {
    title: "AREA_MN (tamanho médio)",
    description: "Representa o tamanho médio das manchas de áreas verdes na paisagem. Valores maiores indicam a presença de manchas de áreas verdes, em média, mais extensas.",
    unit: "hectares (ha).",
  },
  division: {
    title: "DIVISION (fragmentação)",
    description: "Representa a probabilidade de dois pontos selecionados aleatoriamente na paisagem não pertencerem à mesma mancha de área verde. Valores mais próximos de 1 podem indicar maior fragmentação ou menor quantidade de áreas verdes na paisagem.",
    unit: "adimensional.",
    range: "0 a 1.",
  },
  enn: {
    title: "ENN (isolamento)",
    description: "Indica o grau de isolamento das manchas de áreas verdes. Corresponde à distância média, em linha reta, entre as manchas de áreas verdes e suas vizinhas mais próximas. Em Belém, maiores valores de ENN estiveram associados a maiores temperaturas.",
    unit: "metros (m).",
  },
  lsi: {
    title: "LSI (configuração)",
    description: "Indica a complexidade da forma e o grau de agregação das manchas de áreas verdes. Quanto maior o LSI, maior a complexidade das bordas ou menor a agregação das manchas. Em Belém, maiores valores de LSI estiveram associados a maiores temperaturas.",
    unit: "adimensional.",
  },
  lpi: {
    title: "LPI (dominância)",
    description: "Indica o percentual da paisagem ocupado pela maior mancha de área verde. Quanto mais próximo de 100%, maior a proporção da paisagem ocupada por uma única mancha de área verde. Em Belém, maiores valores de LPI estiveram associados a menores temperaturas.",
    unit: "porcentagem (%).",
  },
  pd: {
    title: "PD (densidade)",
    description: "Indica a quantidade de manchas de áreas verdes por 100 hectares de paisagem. No meio urbano, maiores valores de PD podem estar associados a maiores temperaturas, uma vez que podem indicar maior fragmentação das áreas verdes. Entretanto, sua interpretação depende também da quantidade de vegetação presente na paisagem.",
    unit: "número de manchas por 100 hectares.",
  },
};

function createMetricHelp() {
  const tooltips = new Map();
  let active;
  let closeTimer;

  function close() {
    clearTimeout(closeTimer);
    if (!active) return;
    active.tooltip.hidePopover?.();
    active.tooltip.hidden = true;
    active.button.setAttribute("aria-expanded", "false");
    active = null;
  }

  function position() {
    const { button, tooltip } = active;
    const anchor = button.getBoundingClientRect();
    const { width, height } = tooltip.getBoundingClientRect();
    const margin = 12;
    const gap = 4;
    const right = document.documentElement.clientWidth - margin;
    const bottom = document.documentElement.clientHeight - margin;
    let left = anchor.left;
    let top = anchor.bottom + gap;

    if (anchor.right + gap + width <= right) {
      left = anchor.right + gap;
      top = anchor.top + (anchor.height - height) / 2;
    } else if (anchor.left - gap - width >= margin) {
      left = anchor.left - gap - width;
      top = anchor.top + (anchor.height - height) / 2;
    } else if (top + height > bottom) {
      top = anchor.top - gap - height;
    }

    tooltip.style.left = Math.max(margin, Math.min(left, right - width)) + "px";
    tooltip.style.top = Math.max(margin, Math.min(top, bottom - height)) + "px";
  }

  function open(button, tooltip) {
    clearTimeout(closeTimer);
    if (active?.button === button) return;
    close();
    active = { button, tooltip, pinned: false };
    tooltip.hidden = false;
    tooltip.showPopover?.();
    button.setAttribute("aria-expanded", "true");
    position();
  }

  function leave() {
    if (!active || active.pinned || active.button.matches(":focus-visible")) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(close, 160);
  }

  function getTooltip(id, info) {
    if (tooltips.has(id)) return tooltips.get(id);
    const tooltip = element("div", "metric-tooltip");
    tooltip.id = "metric-tooltip-" + id;
    tooltip.hidden = true;
    tooltip.setAttribute("role", "tooltip");
    tooltip.setAttribute("popover", "manual");
    tooltip.append(
      element("p", "metric-tooltip-title", info.title),
      element("p", "", info.description),
      element("p", "metric-tooltip-meta", "Unidade: " + info.unit),
    );
    if (info.range) tooltip.append(element("p", "metric-tooltip-meta", "Intervalo: " + info.range));
    tooltip.addEventListener("pointerenter", () => clearTimeout(closeTimer));
    tooltip.addEventListener("pointerleave", leave);
    document.body.append(tooltip);
    tooltips.set(id, tooltip);
    return tooltip;
  }

  function button(id) {
    if (!Object.hasOwn(metricHelp, id)) return null;
    const info = metricHelp[id];
    const tooltip = getTooltip(id, info);
    const trigger = element("button", "metric-help-button");
    trigger.type = "button";
    trigger.setAttribute("aria-label", "Conceito de " + info.title);
    trigger.setAttribute("aria-describedby", tooltip.id);
    trigger.setAttribute("aria-expanded", "false");
    trigger.append(icon("info"));
    trigger.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "touch") open(trigger, tooltip);
    });
    trigger.addEventListener("pointerleave", () => {
      if (active?.button === trigger) leave();
    });
    trigger.addEventListener("focus", () => {
      if (trigger.matches(":focus-visible")) open(trigger, tooltip);
    });
    trigger.addEventListener("click", (event) => {
      event.stopPropagation();
      if (active?.button === trigger && active.pinned) {
        close();
        return;
      }
      open(trigger, tooltip);
      active.pinned = true;
    });
    return trigger;
  }

  function closeOutside(event) {
    if (active && !active.button.contains(event.target) && !active.tooltip.contains(event.target)) close();
  }

  document.addEventListener("pointerdown", closeOutside, true);
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("scroll", closeOutside, true);
  document.addEventListener("fullscreenchange", close);
  window.addEventListener("resize", close);
  document.addEventListener("keydown", (event) => {
    if (!active || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, true);

  return { button, closeWithin: (node) => {
    if (active && node.contains(active.button)) close();
  } };
}
