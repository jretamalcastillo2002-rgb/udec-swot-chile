(function () {
  const bundle = window.UDEC_SWOT_BUNDLE;
  if (!bundle || !Array.isArray(bundle.lakes)) {
    alert("No se encontró data/udec_swot_chile_bundle.js");
    return;
  }

  const allLakes = bundle.lakes;
  const allExcluded = Array.isArray(bundle.excluded) ? bundle.excluded : [];
  let filteredLakes = [...allLakes];
  let currentPreset = "all";
  let selectedSlug = null;

  // Render KPIs & dynamic counts
  const kpiEl = document.getElementById("kpi-grid");
  const nTotal = allLakes.length;
  const nNew = allLakes.filter((l) => l.aporte !== "Catálogo Base (~72 NASA v2.0)").length;
  const nUnass = allLakes.filter((l) => (l.origen_swot || "").includes("Unassigned_D")).length;
  const nBase = nTotal - nNew;
  const nPriorNew = nNew - nUnass;
  const nSmall = allLakes.filter((l) => (l.area_bcn_ha || 0) < 1000 || l.es_costero).length;
  const nObs = allLakes.reduce((acc, l) => acc + (l.n_valid || 0), 0);

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt("cnt-all", nTotal);
  setTxt("cnt-new", nNew);
  setTxt("cnt-unass", nUnass);
  setTxt("leg-base", nBase);
  setTxt("leg-prior", nPriorNew);
  setTxt("leg-unass", nUnass);

  const kpis = [
    { label: "Total Base Nacional", val: nTotal, sub: "Cuerpos válidos en Chile (SWOT Versión D)" },
    { label: "Incorporados sobre Catálogo Base", val: `+${nNew}`, sub: `${nPriorNew} Prior_D BCN + ${nUnass} Unassigned_D` },
    { label: "Sin Datos / Excluidos", val: allExcluded.length, sub: "Incluye ≥10 ha sin señal y <10 ha (ej. Laguna Roja)" },
    { label: "Menores (<10 km²) y Costeros", val: nSmall, sub: "Incluye Biobío, tranques y lagunas menores" },
    { label: "Observaciones Puras SWOT", val: nObs.toLocaleString("es-CL"), sub: "Pasadas limpias (2023–2026)" },
  ];
  kpiEl.innerHTML = kpis
    .map((k) => `<div class="kpi-card"><div class="label">${k.label}</div><div class="val">${k.val}</div><div class="sub">${k.sub}</div></div>`)
    .join("");

  // Populate regions
  const regionSel = document.getElementById("region-select");
  const regions = [...new Set(allLakes.map((l) => l.region))].filter(Boolean);
  regions.forEach((r) => {
    const opt = document.createElement("option");
    opt.value = r;
    opt.textContent = r;
    regionSel.appendChild(opt);
  });

  // Map setup (Esri ArcGIS Online + OpenTopoMap: 100% compatible con file:/// local y web sin API key ni bloqueo Referer)
  const map = L.map("map", { center: [-36.5, -71.5], zoom: 5 });
  const esriTopo = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", {
    attribution: "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, TomTom, Intermap, iPC, USGS, FAO, NPS, NRCAN, GeoBase, IGN",
    maxZoom: 18,
  }).addTo(map);
  const esriStreet = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
    attribution: "Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, USGS, Intermap, INCREMENT P, NRCan, Esri Japan, METI, Esri China, Esri Korea, Esri Thailand, NGCC",
    maxZoom: 18,
  });
  const esriSat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    attribution: "Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community",
    maxZoom: 18,
  });
  const topo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
    attribution: "Map data: &copy; OpenStreetMap contributors, SRTM | Map style: &copy; OpenTopoMap (CC-BY-SA)",
    maxZoom: 17,
  });
  L.control.layers({
    "Topográfico e Hidrografía (Esri)": esriTopo,
    "Mapa Vial Claro (Esri Street)": esriStreet,
    "Satélite Alta Resolución (Esri)": esriSat,
    "Curvas de Nivel (OpenTopoMap)": topo,
  }).addTo(map);

  const markersLayer = L.layerGroup().addTo(map);
  const polygonLayer = L.layerGroup().addTo(map);
  const excludedLayer = L.layerGroup().addTo(map);

  function colorForLake(l) {
    if ((l.origen_swot || "").includes("Unassigned_D")) return "#ea580c";
    if (l.aporte !== "Catálogo Base (~72 NASA v2.0)") return "#0284c7";
    return "#1d4ed8";
  }

  function badgeClass(l) {
    if ((l.origen_swot || "").includes("Unassigned_D")) return ["b-unass", "SWOT Unassigned_D (Sin polígono NASA)"];
    if (l.aporte !== "Catálogo Base (~72 NASA v2.0)") return ["b-prior-new", "Incorporado SWOT Prior_D + BCN ≥10 ha"];
    return ["b-base", "Catálogo inicial filtrado (73)"];
  }

  function applyFilters() {
    const q = document.getElementById("search-input").value.trim().toLowerCase();
    const reg = regionSel.value;
    const tipo = document.getElementById("tipo-select").value;
    const minArea = parseFloat(document.getElementById("area-select").value || "0");

    filteredLakes = allLakes.filter((l) => {
      if (currentPreset === "new_nonasa" && l.aporte === "Catálogo Base (~72 NASA v2.0)") return false;
      if (currentPreset === "unassigned" && !(l.origen_swot || "").includes("Unassigned_D")) return false;
      if (currentPreset === "biobio" && !(l.region === "Biobío" || /lleulleu|lanalhue|san pedro/i.test(l.nombre))) return false;
      if (currentPreset === "norte" && l.lat < -26.0) return false;
      if (currentPreset === "costero" && !l.es_costero) return false;

      if (q && !(`${l.nombre} ${l.region} ${l.swot_id}`).toLowerCase().includes(q)) return false;
      if (reg && l.region !== reg) return false;
      if (tipo && l.tipo !== tipo) return false;
      if ((l.area_bcn_ha || 0) < minArea) return false;
      return true;
    });

    renderListAndMarkers();
    if (filteredLakes.length > 0 && !filteredLakes.some((l) => l.slug === selectedSlug)) {
      selectLake(filteredLakes[0].slug, false);
    }
  }

  function renderListAndMarkers() {
    document.getElementById("list-counter").textContent = `Mostrando ${filteredLakes.length} de ${allLakes.length} cuerpos`;
    const listEl = document.getElementById("lake-list");
    listEl.innerHTML = filteredLakes
      .map((l) => {
        const [bc, bt] = badgeClass(l);
        const sel = l.slug === selectedSlug ? "selected" : "";
        const areaTxt = l.area_bcn_km2 >= 1 ? `${l.area_bcn_km2.toFixed(2)} km²` : `${(l.area_bcn_ha || 0).toFixed(1)} ha`;
        return `<div class="lake-item ${sel}" data-slug="${l.slug}">
          <div class="lake-item-title">${l.nombre}</div>
          <div class="lake-item-meta"><span>${l.region} (${Math.abs(l.lat).toFixed(2)}°S)</span><span>${areaTxt} · ${l.n_valid} obs</span></div>
          <span class="badge ${bc}">${bt}</span>
        </div>`;
      })
      .join("");

    listEl.querySelectorAll(".lake-item").forEach((el) => {
      el.addEventListener("click", () => selectLake(el.dataset.slug, true));
    });

    markersLayer.clearLayers();
    filteredLakes.forEach((l) => {
      const col = colorForLake(l);
      const rad = l.slug === selectedSlug ? 8 : 5;
      const m = L.circleMarker([l.lat, l.lon], {
        radius: rad,
        color: "#ffffff",
        weight: 1.2,
        fillColor: col,
        fillOpacity: 0.9,
      }).bindTooltip(`<b>${l.nombre}</b><br>${l.region} | ${l.n_valid} obs. SWOT`);
      m.on("click", () => selectLake(l.slug, true));
      m.addTo(markersLayer);
    });
  }

  function selectLake(slug, panMap) {
    const lake = allLakes.find((l) => l.slug === slug);
    if (!lake) return;
    selectedSlug = slug;

    document.querySelectorAll(".lake-item").forEach((el) => {
      el.classList.toggle("selected", el.dataset.slug === slug);
    });

    // Polygon highlight
    polygonLayer.clearLayers();
    excludedLayer.clearLayers();
    if (lake.geom) {
      const col = colorForLake(lake);
      const poly = L.geoJSON(
        { type: "Feature", geometry: lake.geom },
        { style: { color: col, weight: 2.5, fillColor: col, fillOpacity: 0.25 } }
      ).addTo(polygonLayer);
      if (panMap) {
        try { map.fitBounds(poly.getBounds(), { maxZoom: 14, padding: [28, 28] }); } catch (_) { map.setView([lake.lat, lake.lon], 11); }
      }
    } else if (panMap) {
      map.setView([lake.lat, lake.lon], 11);
    }

    // Detail card
    document.getElementById("det-nombre").textContent = lake.nombre;
    document.getElementById("det-sub").textContent = `${lake.tipo} · ${lake.region} (${Math.abs(lake.lat).toFixed(3)}°S, ${Math.abs(lake.lon).toFixed(3)}°O) · ID SWOT: ${lake.swot_id}`;
    const [bc, bt] = badgeClass(lake);
    const badgeEl = document.getElementById("det-badge");
    badgeEl.className = `badge ${bc}`;
    badgeEl.textContent = bt;

    const areaTxt = lake.area_swot_km2 != null
      ? (lake.area_swot_km2 < 1.0 ? `${(lake.area_swot_km2 * 100).toFixed(1)} ha (${lake.area_swot_km2.toFixed(3)} km²)` : `${lake.area_swot_km2.toFixed(3)} km²`)
      : "—";
    const profTxt = lake.prof_med != null
      ? `${lake.prof_med.toFixed(1)} m <span style="display:block;font-size:0.68rem;font-weight:500;color:#64748b;">${lake.fuente_prof || ""}</span>`
      : "—";
    const volTxt = lake.vol_hm3 != null ? `${lake.vol_hm3.toLocaleString("es-CL", { maximumFractionDigits: 1 })} hm³` : "—";

    const metrics = [
      ["Cota Mediana WSE", lake.wse_med != null ? `${lake.wse_med.toFixed(2)} m s.n.m.` : "—"],
      ["Profundidad Media Cubeta", profTxt],
      ["Variación Nivel SWOT (Máx–Mín)", lake.rango_wse != null ? `${lake.rango_wse.toFixed(2)} m activos` : "—"],
      ["Volumen Total Estimado", volTxt],
      ["Área Mediana SWOT", areaTxt],
      ["Amplitud Estacional Nivel", lake.amp_wse != null ? `${lake.amp_wse.toFixed(2)} m (Máx: ${lake.mes_max}, Mín: ${lake.mes_min})` : "—"],
      ["Amplitud Estacional Área", lake.amp_area_km2 != null ? `${lake.amp_area_km2.toFixed(3)} km² (${lake.amp_area_pct ?? "—"}%)` : "—"],
      ["Observaciones y Ventana SWOT", `${lake.n_valid} pasadas (${lake.n_orbitas} órb.) · ${lake.f_ini} a ${lake.f_fin}`],
    ];
    document.getElementById("det-metrics").innerHTML = metrics
      .map((m) => `<div class="metric-cell"><div class="ml">${m[0]}</div><div class="mv">${m[1]}</div></div>`)
      .join("");

    renderCharts(lake);
  }

  function renderCharts(lake) {
    const col = colorForLake(lake);
    const cfg = { responsive: true, displayModeBar: false };
    const baseLay = {
      margin: { t: 10, r: 16, b: 36, l: 56 },
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#f8fafc",
      font: { family: "Inter, Segoe UI, sans-serif", size: 11, color: "#1e293b" },
      xaxis: { gridcolor: "#e2e8f0" },
      yaxis: { gridcolor: "#e2e8f0" },
      legend: { orientation: "h", y: 1.12, x: 0, font: { size: 10 } },
      showlegend: true,
    };

    // 1. WSE time series (pasadas como puntos + curva suavizada sin serrucho)
    const ws = Array.isArray(lake.serie.ws) ? lake.serie.ws : lake.serie.w;
    Plotly.newPlot(
      "plot-wse-ts",
      [
        {
          x: lake.serie.d,
          y: lake.serie.w,
          type: "scatter",
          mode: "markers",
          marker: { color: col, size: 5, opacity: 0.45 },
          name: "Pasada SWOT",
        },
        {
          x: lake.serie.d,
          y: ws,
          type: "scatter",
          mode: "lines",
          line: { color: "#1d4ed8", width: 2.5, shape: "spline", smoothing: 0.6 },
          name: "Tendencia Suavizada",
        },
      ],
      { ...baseLay, yaxis: { ...baseLay.yaxis, title: "Cota WSE (m s.n.m.)" } },
      cfg
    );

    // 2. Area time series (filtrar nulls de órbitas truncadas + curva suavizada limpia)
    const aSmoothSrc = Array.isArray(lake.serie.as) ? lake.serie.as : lake.serie.a;
    const dArea = [], yArea = [], yAreaSm = [];
    lake.serie.d.forEach((d, i) => {
      if (lake.serie.a[i] != null) {
        dArea.push(d);
        yArea.push(lake.serie.a[i]);
        yAreaSm.push(aSmoothSrc[i] != null ? aSmoothSrc[i] : lake.serie.a[i]);
      }
    });
    const yMinA = yArea.length ? Math.min(...yArea) : 0;
    const yMaxA = yArea.length ? Math.max(...yArea) : 1;
    const spanA = Math.max(0.05 * Math.max(yMaxA, 0.01), yMaxA - yMinA);
    Plotly.newPlot(
      "plot-area-ts",
      [
        {
          x: dArea,
          y: yArea,
          type: "scatter",
          mode: "markers",
          marker: { color: "#0f766e", size: 5, opacity: 0.45 },
          name: "Área Órbita Completa",
        },
        {
          x: dArea,
          y: yAreaSm,
          type: "scatter",
          mode: "lines",
          line: { color: "#0f766e", width: 2.5, shape: "spline", smoothing: 0.6 },
          name: "Tendencia Suavizada",
        },
      ],
      {
        ...baseLay,
        yaxis: {
          ...baseLay.yaxis,
          title: "Superficie (km²)",
          range: [Math.max(0, yMinA - 0.25 * spanA), yMaxA + 0.22 * spanA],
        },
      },
      cfg
    );

    // 3. Seasonal cycle WSE (Q25-Q75 band + median using numeric months 1..12 with month ticklabels)
    const c = lake.ciclo;
    const mNums = c.m;
    const mLabels = c.mn;
    const cicloAxisX = {
      gridcolor: "#e2e8f0",
      type: "linear",
      tickmode: "array",
      tickvals: mNums,
      ticktext: mLabels,
      range: [0.6, 12.4],
    };

    const idxW = mNums.map((m, i) => (c.wm[i] != null ? i : -1)).filter((i) => i >= 0);
    const xmW = idxW.map((i) => mNums[i]);
    const ymW = idxW.map((i) => c.wm[i]);
    const y25W = idxW.map((i) => (c.w25[i] != null ? c.w25[i] : c.wm[i]));
    const y75W = idxW.map((i) => (c.w75[i] != null ? c.w75[i] : c.wm[i]));

    Plotly.newPlot(
      "plot-wse-ciclo",
      [
        {
          x: [...xmW, ...[...xmW].reverse()],
          y: [...y75W, ...[...y25W].reverse()],
          type: "scatter",
          mode: "lines",
          fill: "toself",
          fillcolor: "rgba(29,78,216,0.16)",
          line: { color: "rgba(0,0,0,0)", width: 0 },
          hoverinfo: "skip",
          name: "Rango Q25–Q75",
        },
        {
          x: xmW,
          y: ymW,
          type: "scatter",
          mode: "lines+markers",
          line: { color: "#1d4ed8", width: 2.5 },
          marker: { size: 6.5, color: col },
          name: "Mediana WSE",
        },
      ],
      { ...baseLay, xaxis: cicloAxisX, yaxis: { ...baseLay.yaxis, title: "Cota Estacional (m s.n.m.)" } },
      cfg
    );

    // 4. Seasonal cycle Area
    const idxA = mNums.map((m, i) => (c.am[i] != null ? i : -1)).filter((i) => i >= 0);
    const xmA = idxA.map((i) => mNums[i]);
    const ymA = idxA.map((i) => c.am[i]);
    const y25A = idxA.map((i) => (c.a25[i] != null ? c.a25[i] : c.am[i]));
    const y75A = idxA.map((i) => (c.a75[i] != null ? c.a75[i] : c.am[i]));

    Plotly.newPlot(
      "plot-area-ciclo",
      [
        {
          x: [...xmA, ...[...xmA].reverse()],
          y: [...y75A, ...[...y25A].reverse()],
          type: "scatter",
          mode: "lines",
          fill: "toself",
          fillcolor: "rgba(234,88,12,0.16)",
          line: { color: "rgba(0,0,0,0)", width: 0 },
          hoverinfo: "skip",
          name: "Rango Q25–Q75",
        },
        {
          x: xmA,
          y: ymA,
          type: "scatter",
          mode: "lines+markers",
          line: { color: "#ea580c", width: 2.5 },
          marker: { size: 6.5, color: "#0f766e" },
          name: "Mediana Área",
        },
      ],
      { ...baseLay, xaxis: cicloAxisX, yaxis: { ...baseLay.yaxis, title: "Superficie Estacional (km²)" } },
      cfg
    );
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  document.getElementById("btn-dl-serie").addEventListener("click", () => {
    const lake = allLakes.find((l) => l.slug === selectedSlug);
    if (!lake) return;
    const rows = ["fecha;wse_m;area_km2;pass_id"];
    lake.serie.d.forEach((d, i) => {
      rows.push(`${d};${lake.serie.w[i] ?? ""};${lake.serie.a[i] ?? ""};${lake.serie.p[i] ?? ""}`);
    });
    downloadFile(`${lake.slug}_swot_versionD_serie.csv`, rows.join("\n"), "text/csv;charset=utf-8");
  });

  document.getElementById("btn-dl-ciclo").addEventListener("click", () => {
    const lake = allLakes.find((l) => l.slug === selectedSlug);
    if (!lake) return;
    const rows = ["mes;mes_nombre;n_obs;wse_mediana_m;wse_q25_m;wse_q75_m;wse_anom_m;area_mediana_km2;area_q25_km2;area_q75_km2"];
    const c = lake.ciclo;
    c.m.forEach((m, i) => {
      rows.push(`${m};${c.mn[i]};${c.n[i]};${c.wm[i] ?? ""};${c.w25[i] ?? ""};${c.w75[i] ?? ""};${c.wa[i] ?? ""};${c.am[i] ?? ""};${c.a25[i] ?? ""};${c.a75[i] ?? ""}`);
    });
    downloadFile(`${lake.slug}_ciclo_estacional_swot.csv`, rows.join("\n"), "text/csv;charset=utf-8");
  });

  document.getElementById("btn-dl-catalog").addEventListener("click", () => {
    const hdr = "orden_ns;nombre;region;tipo;lat;lon;area_bcn_ha;origen_swot;aporte_vs_nasa72;swot_id;n_valid;wse_mediana_m;rango_wse_swot_m;prof_media_m;vol_estimado_hm3;fuente_prof_media;area_swot_km2;amplitud_estacional_wse_m;amplitud_estacional_area_km2;mes_max;mes_min";
    const rows = [hdr];
    allLakes.forEach((l) => {
      rows.push([
        l.orden, `"${l.nombre}"`, `"${l.region}"`, l.tipo, l.lat, l.lon, l.area_bcn_ha ?? "",
        `"${l.origen_swot}"`, `"${l.aporte}"`, l.swot_id, l.n_valid, l.wse_med ?? "",
        l.rango_wse ?? "", l.prof_med ?? "", l.vol_hm3 ?? "", `"${l.fuente_prof || ""}"`,
        l.area_swot_km2 ?? "", l.amp_wse ?? "", l.amp_area_km2 ?? "", l.mes_max, l.mes_min
      ].join(";"));
    });
    downloadFile("catalogo_nacional_udec_swot_chile.csv", rows.join("\n"), "text/csv;charset=utf-8");
  });

  // Modal de Cuerpos Sin Datos / Excluidos (ej. Laguna Roja)
  const modalEl = document.getElementById("excluded-modal");
  const excSearchEl = document.getElementById("exc-search");
  const excGroupEl = document.getElementById("exc-group");

  function getFilteredExcluded() {
    const q = (excSearchEl?.value || "").trim().toLowerCase();
    const grp = excGroupEl?.value || "";
    return allExcluded.filter((e) => {
      if (grp && !e.grupo.startsWith(grp)) return false;
      if (q && !(`${e.nombre} ${e.region} ${e.motivo} ${e.grupo}`).toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderExcludedTable() {
    const rows = getFilteredExcluded();
    const nA = allExcluded.filter((e) => e.grupo.startsWith("A.")).length;
    const nB = allExcluded.filter((e) => e.grupo.startsWith("B.")).length;
    const nC = allExcluded.filter((e) => e.grupo.startsWith("C.")).length;
    setTxt("exc-subtitle", `Mostrando ${rows.length} de ${allExcluded.length} cuerpos (Grupo A ≥10 ha sin serie: ${nA} | Grupo B BCN <10 ha: ${nB} | Grupo C Micro-lagunas icónicas: ${nC})`);

    const tbody = document.getElementById("exc-tbody");
    tbody.innerHTML = rows.slice(0, 250).map((e, i) => `
      <tr>
        <td><b>${e.nombre}</b><br><span style="color:#64748b;font-size:0.72rem">${Math.abs(e.lat).toFixed(4)}°S, ${Math.abs(e.lon).toFixed(4)}°O</span></td>
        <td>${e.region}</td>
        <td>${e.area_ha.toFixed(2)} ha</td>
        <td><span class="badge ${e.grupo.startsWith("C.") ? "b-unass" : (e.grupo.startsWith("A.") ? "b-base" : "b-prior-new")}">${e.grupo}</span></td>
        <td>${e.motivo}</td>
        <td><button class="btn-mini" data-exc-idx="${i}">Ubicar</button></td>
      </tr>
    `).join("");

    tbody.querySelectorAll(".btn-mini").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = rows[parseInt(btn.dataset.excIdx, 10)];
        if (!item) return;
        modalEl.classList.add("hidden");
        excludedLayer.clearLayers();
        L.circleMarker([item.lat, item.lon], {
          radius: 9,
          color: "#991b1b",
          weight: 2.5,
          fillColor: "#ef4444",
          fillOpacity: 0.75,
        }).bindPopup(`<b>${item.nombre}</b><br>${item.region} · ${item.area_ha.toFixed(2)} ha<br><i>${item.motivo}</i>`).addTo(excludedLayer).openPopup();
        map.setView([item.lat, item.lon], 14);
      });
    });
  }

  document.getElementById("btn-open-excluded")?.addEventListener("click", () => {
    renderExcludedTable();
    modalEl.classList.remove("hidden");
  });
  document.getElementById("btn-close-excluded")?.addEventListener("click", () => modalEl.classList.add("hidden"));
  modalEl?.addEventListener("click", (ev) => { if (ev.target === modalEl) modalEl.classList.add("hidden"); });
  excSearchEl?.addEventListener("input", renderExcludedTable);
  excGroupEl?.addEventListener("change", renderExcludedTable);
  document.getElementById("btn-dl-excluded")?.addEventListener("click", () => {
    const hdr = "nombre;tipo;region;lat;lon;area_ha;grupo;n_raw;n_valid;motivo_exclusion";
    const rows = [hdr];
    allExcluded.forEach((e) => {
      rows.push([`"${e.nombre}"`, e.tipo, `"${e.region}"`, e.lat, e.lon, e.area_ha, `"${e.grupo}"`, e.n_raw, e.n_valid, `"${e.motivo}"`].join(";"));
    });
    downloadFile("catalogo_cuerpos_sin_datos_o_excluidos_chile.csv", rows.join("\n"), "text/csv;charset=utf-8");
  });

  document.getElementById("btn-dl-geojson").addEventListener("click", () => {
    const feats = allLakes.filter((l) => l.geom).map((l) => ({
      type: "Feature",
      properties: { nombre: l.nombre, region: l.region, tipo: l.tipo, origen_swot: l.origen_swot, n_valid: l.n_valid, wse_med: l.wse_med, area_swot_km2: l.area_swot_km2 },
      geometry: l.geom,
    }));
    downloadFile("udec_swot_chile_poligonos.geojson", JSON.stringify({ type: "FeatureCollection", features: feats }), "application/geo+json");
  });

  document.querySelectorAll(".pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentPreset = btn.dataset.preset;
      applyFilters();
    });
  });

  ["search-input", "region-select", "tipo-select", "area-select"].forEach((id) => {
    document.getElementById(id).addEventListener("input", applyFilters);
    document.getElementById(id).addEventListener("change", applyFilters);
  });

  // Initial selection: prefer Lago Lleulleu if present, else first lake
  const lleulleu = allLakes.find((l) => /lleulleu/i.test(l.nombre));
  selectedSlug = lleulleu ? lleulleu.slug : (allLakes[0] ? allLakes[0].slug : null);
  applyFilters();
  if (selectedSlug) selectLake(selectedSlug, true);
})();
