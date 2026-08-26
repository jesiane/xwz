  // Camada de armazenamento: usa window.storage (compartilhado entre todo mundo)
  // quando disponível; se não existir (ex.: arquivo aberto fora do ambiente de
  // artefatos do Claude), cai para localStorage (salva só neste navegador).
  const usingFallback = !(window.storage && typeof window.storage.set === 'function');

  const storage = usingFallback ? {
    async list(prefix) {
      const keys = Object.keys(localStorage).filter(k => k.startsWith(prefix));
      return { keys };
    },
    async get(key) {
      const value = localStorage.getItem(key);
      if (value === null) return null;
      return { key, value };
    },
    async set(key, value) {
      try {
        localStorage.setItem(key, value);
        return { key, value };
      } catch {
        return null;
      }
    },
  } : window.storage;

  const MAX_APPS = 5;
  document.getElementById('max-apps-label').textContent = MAX_APPS;

  let rowIdCounter = 0;
  let rows = [];

  function newRow() {
    rowIdCounter += 1;
    return { id: rowIdCounter, app: "", hours: 2 };
  }

  rows.push(newRow());

  const rowsContainer = document.getElementById('rows');
  const addRowBtn = document.getElementById('add-row-btn');
  const errorMsg = document.getElementById('error-msg');
  const submitBtn = document.getElementById('submit-btn');
  const form = document.getElementById('survey-form');

  function normalizeAppName(raw) {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    return trimmed
      .split(" ")
      .map(w => w.length ? w[0].toUpperCase() + w.slice(1) : w)
      .join(" ");
  }

  function renderRows() {
    rowsContainer.innerHTML = "";
    rows.forEach((row, idx) => {
      const el = document.createElement('div');
      el.className = 'row';
      el.innerHTML = `
        <div class="row-top">
          <span class="row-label mono">APP ${idx + 1}</span>
          ${rows.length > 1 ? `<button type="button" class="remove-btn" data-remove="${row.id}">remover</button>` : ""}
        </div>
        <div>
          <label for="app-${row.id}">Nome do app</label>
          <input type="text" id="app-${row.id}" data-field="app" data-id="${row.id}"
                 placeholder="Ex.: Instagram" list="sugestoes-apps" value="${row.app.replace(/"/g, '&quot;')}" />
        </div>
        <div>
          <label class="hours-label" for="horas-${row.id}">
            <span>Horas por dia</span>
            <span class="hours-value mono">${Number(row.hours).toFixed(1)}h</span>
          </label>
          <input type="range" id="horas-${row.id}" data-field="hours" data-id="${row.id}"
                 min="0.5" max="12" step="0.5" value="${row.hours}" />
        </div>
      `;
      rowsContainer.appendChild(el);
    });

    addRowBtn.style.display = rows.length < MAX_APPS ? "block" : "none";

    // wire up events
    rowsContainer.querySelectorAll('input[data-field="app"]').forEach(inp => {
      inp.addEventListener('input', (e) => {
        const id = Number(e.target.dataset.id);
        rows = rows.map(r => r.id === id ? { ...r, app: e.target.value } : r);
      });
    });
    rowsContainer.querySelectorAll('input[data-field="hours"]').forEach(inp => {
      inp.addEventListener('input', (e) => {
        const id = Number(e.target.dataset.id);
        rows = rows.map(r => r.id === id ? { ...r, hours: e.target.value } : r);
        const valueEl = e.target.closest('.row').querySelector('.hours-value');
        valueEl.textContent = Number(e.target.value).toFixed(1) + 'h';
      });
    });
    rowsContainer.querySelectorAll('[data-remove]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = Number(e.target.dataset.remove);
        if (rows.length > 1) {
          rows = rows.filter(r => r.id !== id);
          renderRows();
        }
      });
    });
  }

  addRowBtn.addEventListener('click', () => {
    if (rows.length >= MAX_APPS) return;
    rows.push(newRow());
    renderRows();
  });

  function showError(msg) {
    errorMsg.textContent = msg;
    errorMsg.style.display = 'block';
  }
  function clearError() {
    errorMsg.style.display = 'none';
    errorMsg.textContent = '';
  }

  function formatTime(date) {
    return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  async function loadEntries() {
    const chartState = document.getElementById('chart-state');
    const chartEmpty = document.getElementById('chart-empty');
    const chartPanel = document.getElementById('chart-panel');
    const lastUpdatedEl = document.getElementById('last-updated');
    const liveDot = document.getElementById('live-dot');

    // só mostra "carregando" na primeira vez; atualizações seguintes são silenciosas
    const isFirstLoad = chartRowsIsEmpty();
    if (isFirstLoad) {
      chartState.style.display = 'block';
      chartState.textContent = 'Carregando respostas...';
      chartEmpty.style.display = 'none';
      chartPanel.style.display = 'none';
    }

    let entries = [];
    try {
      const list = await storage.list("entry:", true);
      const keys = (list && list.keys) || [];
      const results = await Promise.all(keys.map(async (k) => {
        try {
          const r = await storage.get(k, true);
          if (!r) return [];
          const parsed = JSON.parse(r.value);
          return Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          return [];
        }
      }));
      entries = results.flat().filter(Boolean);
      liveDot.style.background = '#4ADE80';
    } catch (e) {
      if (isFirstLoad) {
        chartState.textContent = 'Não foi possível carregar as respostas ainda salvas.';
        return;
      }
      // atualização silenciosa falhou: só sinaliza no ponto "ao vivo", mantém dados antigos na tela
      liveDot.style.background = '#FF8A5B';
      return;
    }

    chartState.style.display = 'none';
    lastUpdatedEl.textContent = `atualizado ${formatTime(new Date())}`;
    renderChart(entries);
  }

  function chartRowsIsEmpty() {
    const chartPanel = document.getElementById('chart-panel');
    const chartEmpty = document.getElementById('chart-empty');
    return chartPanel.style.display !== 'block' && chartEmpty.style.display !== 'block';
  }

  function renderChart(entries) {
    const chartEmpty = document.getElementById('chart-empty');
    const chartPanel = document.getElementById('chart-panel');
    const chartRows = document.getElementById('chart-rows');
    const totalEl = document.getElementById('total-respostas');

    totalEl.textContent = `${entries.length} resposta${entries.length !== 1 ? 's' : ''}`;

    if (entries.length === 0) {
      chartEmpty.style.display = 'block';
      chartPanel.style.display = 'none';
      return;
    }

    const grouped = {};
    for (const en of entries) {
      if (!grouped[en.app]) grouped[en.app] = { app: en.app, pessoas: 0, somaHoras: 0 };
      grouped[en.app].pessoas += 1;
      grouped[en.app].somaHoras += en.hours;
    }

    const chartData = Object.values(grouped)
      .map(g => ({
        app: g.app,
        pessoas: g.pessoas,
        horasMedias: Math.round((g.somaHoras / g.pessoas) * 10) / 10,
      }))
      .sort((a, b) => b.pessoas - a.pessoas);

    const maxPessoas = Math.max(...chartData.map(d => d.pessoas));
    const maxHoras = Math.max(...chartData.map(d => d.horasMedias));

    chartRows.innerHTML = chartData.map(d => `
      <div class="chart-row">
        <div class="chart-app-name" title="${d.app}">${d.app}</div>
        <div class="bars-col">
          <div class="bar-track">
            <div class="bar-fill pessoas" style="width:${(d.pessoas / maxPessoas) * 100}%">
              <span class="bar-value">${d.pessoas}</span>
            </div>
          </div>
          <div class="bar-track">
            <div class="bar-fill horas" style="width:${(d.horasMedias / maxHoras) * 100}%">
              <span class="bar-value">${d.horasMedias.toFixed(1)}h</span>
            </div>
          </div>
        </div>
      </div>
    `).join('');

    chartEmpty.style.display = 'none';
    chartPanel.style.display = 'block';
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearError();

    const filled = rows.filter(r => r.app.trim() !== "");
    if (filled.length === 0) {
      showError('Escreve o nome de pelo menos um app antes de enviar.');
      return;
    }

    const prepared = [];
    const seenNames = new Set();
    for (const r of filled) {
      const cleanName = normalizeAppName(r.app);
      const h = Number(r.hours);
      if (!Number.isFinite(h) || h <= 0 || h > 24) {
        showError(`Horas por dia inválidas para "${cleanName}".`);
        return;
      }
      const key = cleanName.toLowerCase();
      if (seenNames.has(key)) {
        showError(`Você adicionou "${cleanName}" mais de uma vez.`);
        return;
      }
      seenNames.add(key);
      prepared.push({ app: cleanName, hours: h });
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Enviando...';

    try {
      const storageKey = `entry:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const result = await storage.set(storageKey, JSON.stringify(prepared), true);
      if (!result) throw new Error('save failed');

      submitBtn.textContent = 'Resposta enviada ✓';
      rows = [newRow()];
      renderRows();
      await loadEntries();
      setTimeout(() => {
        submitBtn.textContent = 'Enviar resposta';
      }, 2500);
    } catch (err) {
      showError('Não deu para salvar sua resposta. Tenta de novo.');
      submitBtn.textContent = 'Enviar resposta';
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('refresh-now-btn').addEventListener('click', () => {
    loadEntries();
  });

  let pollTimer = null;
  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(loadEntries, 5000);
  }
  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopPolling();
    } else {
      loadEntries();
      startPolling();
    }
  });

  renderRows();
  loadEntries();
  startPolling();

  if (usingFallback) {
    document.getElementById('fallback-warning').style.display = 'block';
    document.getElementById('live-label').textContent = 'Salvando localmente neste navegador';
  }