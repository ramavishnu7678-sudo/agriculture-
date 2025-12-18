document.addEventListener('DOMContentLoaded', () => {
  const currentYearElement = document.getElementById('year');
  if (currentYearElement) currentYearElement.textContent = String(new Date().getFullYear());

  setupWeatherWidget();
  setupCropPlanner();
  loadSavedPlans();
});

function setupWeatherWidget() {
  const weatherForm = document.getElementById('weather-form');
  const cityInput = document.getElementById('weather-city');
  const result = document.getElementById('weather-result');
  const forecastResult = document.getElementById('forecast-result');

  if (!weatherForm || !cityInput || !result) return;

  weatherForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const city = String(cityInput.value || '').trim();
    if (!city) {
      result.innerHTML = `<p class="warn">Please enter a place name.</p>`;
      return;
    }
    setLoading(result, 'Looking up location…');
    try {
      const place = await geocodeCity(city);
      if (!place) {
        result.innerHTML = `<p class="warn">No matching location found. Try a nearby city.</p>`;
        return;
      }
      setLoading(result, 'Fetching current weather…');
      const weather = await fetchCurrentWeather(place.latitude, place.longitude);
      renderWeather(result, place, weather);
      if (forecastResult) {
        setLoading(forecastResult, 'Fetching 5‑day forecast…');
        const forecast = await fetchForecast(place.latitude, place.longitude);
        renderForecast(forecastResult, forecast);
      }
    } catch (err) {
      console.error(err);
      result.innerHTML = `<p class="bad">Could not fetch weather. Check your connection and try again.</p>`;
      if (forecastResult) forecastResult.innerHTML = '';
    }
  });
}

function setupCropPlanner() {
  const plannerForm = document.getElementById('planner-form');
  const clearBtn = document.getElementById('planner-clear');
  const result = document.getElementById('planner-result');
  if (!plannerForm || !result) return;

  plannerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const crop = document.getElementById('crop-select').value;
    const planting = document.getElementById('planting-date').value;
    const climate = document.getElementById('region-select').value;
    const areaStr = document.getElementById('area-input').value;

    if (!crop || !planting || !climate) {
      result.innerHTML = `<p class="warn">Please select a crop, date, and climate.</p>`;
      return;
    }

    const areaAcres = areaStr ? Number(areaStr) : null;
    if (areaStr && (Number.isNaN(areaAcres) || areaAcres < 0)) {
      result.innerHTML = `<p class="warn">Area must be a positive number.</p>`;
      return;
    }

    const plan = createCropPlan({ crop, plantingDateISO: planting, climate, areaAcres });
    renderPlan(result, plan);
    attachPlanSave(plan);
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      plannerForm.reset();
      result.innerHTML = '';
    });
  }
}

function attachPlanSave(plan) {
  const container = document.getElementById('planner-result');
  if (!container) return;
  const existing = container.querySelector('[data-action="save-plan"]');
  if (existing) existing.remove();

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-secondary btn-xs';
  btn.textContent = 'Save this plan';
  btn.setAttribute('data-action', 'save-plan');
  btn.addEventListener('click', () => {
    savePlan(plan);
    loadSavedPlans();
  });

  const footer = document.createElement('div');
  footer.className = 'cta-row';
  footer.style.marginTop = '8px';
  footer.appendChild(btn);
  container.appendChild(footer);
}

async function geocodeCity(name) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Geocoding failed');
  const data = await res.json();
  if (!data || !data.results || data.results.length === 0) return null;
  const place = data.results[0];
  return {
    name: place.name,
    country: place.country,
    admin1: place.admin1,
    latitude: place.latitude,
    longitude: place.longitude,
  };
}

async function fetchCurrentWeather(lat, lon) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Weather fetch failed');
  const data = await res.json();
  return data.current_weather;
}

async function fetchForecast(lat, lon) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Forecast fetch failed');
  const data = await res.json();
  return data.daily;
}

function renderWeather(container, place, weather) {
  if (!weather) {
    container.innerHTML = `<p class="warn">No weather data available.</p>`;
    return;
  }

  const windDirection = degreesToCompass(weather.winddirection);
  const conditions = annotateConditions(Number(weather.temperature), Number(weather.windspeed));

  container.innerHTML = `
    <h3>Now in ${place.name}${place.admin1 ? ', ' + place.admin1 : ''}${place.country ? ', ' + place.country : ''}</h3>
    <p><strong>${weather.temperature}°C</strong> • Wind ${windDirection} ${weather.windspeed} km/h</p>
    <p class="muted">Updated at ${new Date(weather.time).toLocaleString()}</p>
    <p class="${conditions.className}">${conditions.message}</p>
  `;
}

function renderForecast(container, daily) {
  if (!daily || !daily.time || !daily.time.length) {
    container.innerHTML = '';
    return;
  }

  const days = daily.time.slice(0, 5).map((date, index) => {
    const maxT = daily.temperature_2m_max[index];
    const minT = daily.temperature_2m_min[index];
    const rain = daily.precipitation_sum[index];
    return {
      date: new Date(date),
      maxT,
      minT,
      rain,
    };
  });

  const rows = days.map(d => `
    <tr>
      <td>${formatShortDate(d.date)}</td>
      <td>${d.minT.toFixed(0)}–${d.maxT.toFixed(0)}°C</td>
      <td>${d.rain.toFixed(1)} mm</td>
    </tr>
  `).join('');

  container.innerHTML = `
    <h4>5‑day outlook</h4>
    <div class="muted" style="font-size: 12px; margin-bottom: 6px;">Helps you plan irrigation and field work.</div>
    <div style="overflow-x:auto;">
      <table style="width:100%; border-collapse:collapse; font-size: 13px;">
        <thead>
          <tr>
            <th style="text-align:left; padding:4px 4px;">Day</th>
            <th style="text-align:left; padding:4px 4px;">Temp</th>
            <th style="text-align:left; padding:4px 4px;">Rain</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    </div>
  `;
}

function degreesToCompass(deg) {
  const directions = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
  const index = Math.round(deg / 22.5) % 16;
  return directions[index];
}

function annotateConditions(tempC, windKmh) {
  if (tempC >= 30 && windKmh >= 15) {
    return { className: 'warn', message: 'Hot and breezy — consider evening irrigation to reduce loss.' };
  }
  if (tempC <= 5) {
    return { className: 'warn', message: 'Cold conditions — protect tender seedlings from chill.' };
  }
  return { className: 'good', message: 'Favorable conditions for field work today.' };
}

function createCropPlan({ crop, plantingDateISO, climate, areaAcres }) {
  const catalog = getCropCatalog();
  const item = catalog[crop];
  if (!item) {
    return { title: 'Unknown crop', details: ['This crop is not in the catalog yet.'] };
  }

  const plantingDate = new Date(plantingDateISO);
  const harvestDays = item.daysToMaturity;
  const harvestDate = addDays(plantingDate, harvestDays);

  const waterIntervalDays = adjustWaterInterval(item.baseWaterIntervalDays, climate);
  const wateringAdvice = `Irrigate every ${waterIntervalDays} day(s)`;

  const schedule = buildSchedule(plantingDate, harvestDate, waterIntervalDays, item.keyMilestones);

  const tips = buildTips(item, climate);

  const areaNote = buildAreaNote(item, areaAcres);

  return {
    title: `${capitalize(crop)} plan (${formatDate(plantingDate)} → ${formatDate(harvestDate)})`,
    details: [
      `Estimated harvest: ${formatDate(harvestDate)} (~${harvestDays} days)`,
      wateringAdvice,
      `Fertilizer: ${item.fertilizer}`,
      ...(areaNote ? [areaNote] : []),
    ],
    schedule,
    tips,
    meta: {
      crop,
      plantingDateISO,
      climate,
      areaAcres: areaAcres || null,
    },
  };
}

function adjustWaterInterval(baseInterval, climate) {
  switch (climate) {
    case 'arid': return Math.max(2, Math.round(baseInterval * 0.7));
    case 'tropical': return Math.round(baseInterval * 1.1);
    case 'humid': return Math.round(baseInterval * 1.2);
    case 'temperate':
    default: return baseInterval;
  }
}

function buildSchedule(start, end, waterEveryDays, milestones) {
  const schedule = [];

  // Watering checkpoints
  let current = new Date(start);
  while (current <= end) {
    schedule.push({ date: new Date(current), text: 'Irrigation' });
    current = addDays(current, waterEveryDays);
  }

  // Milestones
  for (const m of milestones) {
    schedule.push({ date: addDays(start, m.offsetDays), text: m.label });
  }

  schedule.sort((a, b) => a.date - b.date);
  return schedule;
}

function buildTips(item, climate) {
  const tips = [];
  tips.push('Mulch to conserve soil moisture and suppress weeds.');
  tips.push('Irrigate in early morning or late evening to reduce evaporation.');
  if (climate === 'arid') tips.push('Consider drip irrigation to optimize water use.');
  if (climate === 'humid') tips.push('Watch for fungal disease; ensure good airflow between plants.');
  if (item.notes) tips.push(item.notes);
  return tips;
}

function buildAreaNote(item, areaAcres) {
  if (!areaAcres || !item.perAcre) return '';
  const waterTotal = Math.round(item.perAcre.waterMm * areaAcres);
  const fertTotal = (item.perAcre.npkKg * areaAcres).toFixed(1);
  return `For ${areaAcres} acre(s): approx. ${waterTotal} mm of irrigation water per season and ${fertTotal} kg of NPK (split as per schedule).`;
}

function renderPlan(container, plan) {
  const scheduleList = plan.schedule
    .slice(0, 12)
    .map(s => `<li><strong>${formatDate(s.date)}</strong> — ${s.text}</li>`) // cap to first 12 for brevity
    .join('');

  const tipsList = plan.tips.map(t => `<li>${t}</li>`).join('');

  container.innerHTML = `
    <h3>${plan.title}</h3>
    ${plan.details.map(d => `<p>${d}</p>`).join('')}
    <div class="grid two" style="margin-top: 8px;">
      <div>
        <h4>Upcoming tasks</h4>
        <ul>${scheduleList || '<li class="muted">No items</li>'}</ul>
      </div>
      <div>
        <h4>Tips</h4>
        <ul>${tipsList || '<li class="muted">No tips</li>'}</ul>
      </div>
    </div>
  `;
}

function savePlan(plan) {
  try {
    const key = 'agrigrow:plans';
    const existing = JSON.parse(localStorage.getItem(key) || '[]');
    const record = {
      id: Date.now(),
      title: plan.title,
      meta: plan.meta,
    };
    existing.unshift(record);
    localStorage.setItem(key, JSON.stringify(existing.slice(0, 20)));
  } catch (e) {
    console.error('Failed to save plan', e);
  }
}

function loadSavedPlans() {
  const listEl = document.getElementById('plans-list');
  const emptyEl = document.getElementById('plans-empty');
  if (!listEl || !emptyEl) return;

  try {
    const key = 'agrigrow:plans';
    const plans = JSON.parse(localStorage.getItem(key) || '[]');
    listEl.innerHTML = '';

    if (!plans.length) {
      emptyEl.style.display = 'block';
      return;
    }

    emptyEl.style.display = 'none';

    plans.forEach((p, index) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'plan-item';

      const main = document.createElement('div');
      main.className = 'plan-item-main';

      const title = document.createElement('div');
      title.className = 'plan-item-title';
      title.textContent = p.title;

      const meta = document.createElement('div');
      meta.className = 'plan-item-meta';
      const crop = p.meta && p.meta.crop ? capitalize(p.meta.crop) : 'Unknown';
      const date = p.meta && p.meta.plantingDateISO
        ? formatShortDate(new Date(p.meta.plantingDateISO))
        : '—';
      const climate = p.meta && p.meta.climate ? p.meta.climate : '—';
      const area = p.meta && p.meta.areaAcres ? `${p.meta.areaAcres} ac` : 'no area';
      meta.textContent = `${crop} • ${date} • ${climate} • ${area}`;

      main.appendChild(title);
      main.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'plan-actions';

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'btn btn-secondary btn-xs';
      loadBtn.textContent = 'Load';
      loadBtn.addEventListener('click', () => {
        if (!p.meta) return;
        const cropSelect = document.getElementById('crop-select');
        const plantingInput = document.getElementById('planting-date');
        const climateSelect = document.getElementById('region-select');
        const areaInput = document.getElementById('area-input');
        if (cropSelect && p.meta.crop) cropSelect.value = p.meta.crop;
        if (plantingInput && p.meta.plantingDateISO) plantingInput.value = p.meta.plantingDateISO;
        if (climateSelect && p.meta.climate) climateSelect.value = p.meta.climate;
        if (areaInput && p.meta.areaAcres) areaInput.value = p.meta.areaAcres;
        const plannerForm = document.getElementById('planner-form');
        if (plannerForm) plannerForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn-ghost btn-xs';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', () => {
        deletePlanAt(index);
        loadSavedPlans();
      });

      actions.appendChild(loadBtn);
      actions.appendChild(deleteBtn);

      wrapper.appendChild(main);
      wrapper.appendChild(actions);

      listEl.appendChild(wrapper);
    });
  } catch (e) {
    console.error('Failed to load plans', e);
  }
}

function deletePlanAt(index) {
  try {
    const key = 'agrigrow:plans';
    const plans = JSON.parse(localStorage.getItem(key) || '[]');
    plans.splice(index, 1);
    localStorage.setItem(key, JSON.stringify(plans));
  } catch (e) {
    console.error('Failed to delete plan', e);
  }
}

function getCropCatalog() {
  return {
    tomato: {
      daysToMaturity: 80,
      baseWaterIntervalDays: 3,
      fertilizer: 'Balanced NPK at transplant, then side-dress at flowering.',
      keyMilestones: [
        { offsetDays: 0, label: 'Transplant/Plant seeds' },
        { offsetDays: 21, label: 'First side-dress fertilizer' },
        { offsetDays: 45, label: 'Stake and prune if needed' },
      ],
      notes: 'Avoid overhead watering to reduce disease pressure.',
      perAcre: { waterMm: 450, npkKg: 200 },
    },
    wheat: {
      daysToMaturity: 120,
      baseWaterIntervalDays: 7,
      fertilizer: 'Nitrogen at tillering and booting stages.',
      keyMilestones: [
        { offsetDays: 30, label: 'Tillering check' },
        { offsetDays: 70, label: 'Stem elongation' },
        { offsetDays: 90, label: 'Booting stage' },
      ],
      perAcre: { waterMm: 350, npkKg: 120 },
    },
    maize: {
      daysToMaturity: 100,
      baseWaterIntervalDays: 5,
      fertilizer: 'Nitrogen split: at planting and V6 stage.',
      keyMilestones: [
        { offsetDays: 14, label: 'Emergence check' },
        { offsetDays: 42, label: 'V6 stage' },
        { offsetDays: 70, label: 'Tasseling' },
      ],
      perAcre: { waterMm: 500, npkKg: 180 },
    },
    rice: {
      daysToMaturity: 120,
      baseWaterIntervalDays: 4,
      fertilizer: 'Nitrogen at tillering and panicle initiation.',
      keyMilestones: [
        { offsetDays: 20, label: 'Tillering begins' },
        { offsetDays: 60, label: 'Panicle initiation' },
        { offsetDays: 100, label: 'Grain filling' },
      ],
      perAcre: { waterMm: 900, npkKg: 150 },
    },
    soybean: {
      daysToMaturity: 95,
      baseWaterIntervalDays: 6,
      fertilizer: 'Inoculate seed; phosphorous and potassium as per soil test.',
      keyMilestones: [
        { offsetDays: 20, label: 'Vegetative growth check' },
        { offsetDays: 60, label: 'Flowering' },
        { offsetDays: 85, label: 'Pod fill' },
      ],
      perAcre: { waterMm: 400, npkKg: 80 },
    },
    potato: {
      daysToMaturity: 85,
      baseWaterIntervalDays: 4,
      fertilizer: 'Nitrogen at planting; additional at tuber initiation.',
      keyMilestones: [
        { offsetDays: 21, label: 'Hilling/earthing up' },
        { offsetDays: 45, label: 'Blight scouting' },
        { offsetDays: 60, label: 'Tuber bulking' },
      ],
      perAcre: { waterMm: 500, npkKg: 160 },
    },
    cotton: {
      daysToMaturity: 150,
      baseWaterIntervalDays: 7,
      fertilizer: 'Nitrogen split applications; monitor boron.',
      keyMilestones: [
        { offsetDays: 35, label: 'Square formation' },
        { offsetDays: 70, label: 'Flowering' },
        { offsetDays: 110, label: 'Boll development' },
      ],
      perAcre: { waterMm: 700, npkKg: 220 },
    },
  };
}

function setLoading(container, text) {
  container.innerHTML = `<p class="muted">${text}</p>`;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + Number(days));
  return d;
}

function formatDate(date) {
  return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
}

function capitalize(s) { return String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1); }

function formatShortDate(date) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
}


