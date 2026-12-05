const STORAGE_KEY = "formsquiz_custom_data_v1";
const API_KEY_STORAGE = "formsquiz_gemini_key_v1";
const STATS_STORAGE_KEY = "formsquiz_attempts_v2";
const ENDPOINT_STORAGE_KEY = "formsquiz_stats_endpoint_v1";
const AUTHOR_PIN = "2026";

function getStatsEndpoint() {
  const saved = (localStorage.getItem(ENDPOINT_STORAGE_KEY) || "").trim();
  if (saved) return saved;
  if (typeof DEFAULT_STATS_ENDPOINT === "string" && DEFAULT_STATS_ENDPOINT.trim()) {
    return DEFAULT_STATS_ENDPOINT.trim();
  }
  return "";
}

function loadQuizData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Ошибка чтения localStorage:", e);
  }
  return structuredClone(DEFAULT_QUIZ_DATA);
}

function saveQuizData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(quizData));
}

let quizData = loadQuizData();
let currentSubjectId = Object.keys(quizData)[0] || "history";
let sessionQuestions = [];

// --- НАВИГАЦИЯ МЕЖДУ ЭКРАНАМИ ---
const homeView = document.getElementById("home-view");
const quizView = document.getElementById("quiz-view");
const editorView = document.getElementById("editor-view");
const btnBackSubjects = document.getElementById("btn-back-subjects");

function showScreen(screenName) {
  homeView.classList.add("hidden");
  quizView.classList.add("hidden");
  editorView.classList.add("hidden");
  btnBackSubjects.classList.add("hidden");

  if (screenName === "home") {
    homeView.classList.remove("hidden");
    renderHomeCards();
  } else if (screenName === "quiz") {
    quizView.classList.remove("hidden");
    btnBackSubjects.classList.remove("hidden");
  } else if (screenName === "editor") {
    editorView.classList.remove("hidden");
    btnBackSubjects.classList.remove("hidden");
    initAdminPanel();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.getElementById("btn-home").addEventListener("click", () => showScreen("home"));
btnBackSubjects.addEventListener("click", () => showScreen("home"));

// --- ВХОД В АДМИН-ПАНЕЛЬ ---
document.getElementById("btn-admin-unlock").addEventListener("click", () => {
  const pin = prompt("Введите код автора для входа в админ-панель:");
  if (pin === null) return;
  if (pin.trim() === AUTHOR_PIN) {
    showScreen("editor");
  } else {
    alert("Неверный код.");
  }
});

document.getElementById("btn-close-editor").addEventListener("click", () => showScreen("home"));

// Переключение подвкладок в админке
document.querySelectorAll(".admin-subtab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".admin-subtab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".admin-subpanel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.subtab).classList.remove("hidden");
  });
});

// --- ГЛАВНЫЙ ЭКРАН: КАРТОЧКИ ПРЕДМЕТОВ ---
function renderHomeCards() {
  const wrap = document.getElementById("subject-cards");
  wrap.innerHTML = "";

  Object.values(quizData).forEach((subj) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "subject-card-btn";
    btn.innerHTML = `
      <div class="subject-card-title">${escapeHtml(subj.title)}</div>
      <div class="subject-card-meta">Вопросов: ${subj.questions.length} → Начать</div>
    `;
    btn.addEventListener("click", () => {
      currentSubjectId = subj.id;
      startTestSession();
      showScreen("quiz");
    });
    wrap.appendChild(btn);
  });
}

// --- ЛОГИКА ТЕСТА ---
function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildSessionQuestions(sourceQuestions, shuffleQ, shuffleO, limit) {
  let list = sourceQuestions.map((q, origIdx) => {
    const indices = q.options.map((_, idx) => idx);
    const orderedIndices = shuffleO ? shuffleArray(indices) : indices;
    const mappedOptions = orderedIndices.map((oldIdx) => ({
      text: q.options[oldIdx],
      isCorrect: q.correct.includes(oldIdx)
    }));
    return {
      origIdx,
      question: q.question,
      type: q.correct.length > 1 ? "multiple" : "single",
      options: mappedOptions
    };
  });

  if (shuffleQ) list = shuffleArray(list);
  if (limit > 0 && limit < list.length) list = list.slice(0, limit);
  return list;
}

function getQuestionEvaluation(qIndex) {
  const item = sessionQuestions[qIndex];
  const selected = Array.from(document.querySelectorAll(`[name="q_${qIndex}"]:checked`))
    .map((el) => parseInt(el.value, 10))
    .sort((a, b) => a - b);

  const expected = item.options
    .map((opt, idx) => (opt.isCorrect ? idx : -1))
    .filter((idx) => idx !== -1)
    .sort((a, b) => a - b);

  const isRight =
    selected.length > 0 &&
    selected.length === expected.length &&
    selected.every((val, i) => val === expected[i]);

  const userText = selected.length
    ? selected.map((idx) => item.options[idx].text).join(", ")
    : "Нет ответа";

  const rightText = expected.length
    ? expected.map((idx) => item.options[idx].text).join(", ")
    : "Ключ ответа не задан";

  return { item, selected, expected, isRight, userText, rightText };
}

function updateInstantFeedback(qIndex) {
  const feedbackEl = document.getElementById(`feedback_${qIndex}`);
  if (!feedbackEl) return;

  const { selected, isRight, rightText } = getQuestionEvaluation(qIndex);
  if (selected.length === 0) {
    feedbackEl.className = "instant-feedback hidden";
    feedbackEl.innerHTML = "";
    return;
  }

  feedbackEl.classList.remove("hidden");
  if (isRight) {
    feedbackEl.className = "instant-feedback is-correct";
    feedbackEl.innerHTML = `<span>Правильно!</span>`;
  } else {
    feedbackEl.className = "instant-feedback is-wrong";
    feedbackEl.innerHTML = `<span>Неправильно.</span> Правильный ответ: <strong>${escapeHtml(rightText)}</strong>`;
  }
}

function startTestSession(customList = null) {
  const subj = quizData[currentSubjectId];
  if (!subj) return;

  const shuffleQ = document.getElementById("opt-shuffle-q").checked;
  const shuffleO = document.getElementById("opt-shuffle-o").checked;
  const limit = parseInt(document.getElementById("opt-limit").value, 10) || 0;

  sessionQuestions = customList || buildSessionQuestions(subj.questions, shuffleQ, shuffleO, limit);

  document.getElementById("results-section").classList.add("hidden");
  document.getElementById("quiz-title").textContent = subj.title;
  document.getElementById("quiz-desc").textContent = subj.description || "";
  document.getElementById("submit-bar").classList.toggle("hidden", sessionQuestions.length === 0);

  const container = document.getElementById("questions-container");
  container.innerHTML = "";

  sessionQuestions.forEach((item, qIndex) => {
    const card = document.createElement("div");
    card.className = "card";
    const inputType = item.type === "multiple" ? "checkbox" : "radio";
    const inputName = `q_${qIndex}`;

    let optionsHtml = "";
    item.options.forEach((opt, oIndex) => {
      const optId = `q_${qIndex}_o_${oIndex}`;
      optionsHtml += `
        <label class="option-row" for="${optId}">
          <input type="${inputType}" id="${optId}" name="${inputName}" value="${oIndex}" />
          <span>${escapeHtml(opt.text)}</span>
        </label>
      `;
    });

    card.innerHTML = `
      <div class="question-title">${qIndex + 1}. ${escapeHtml(cleanLeadingNumber(item.question))}</div>
      <div>${optionsHtml}</div>
      <div id="feedback_${qIndex}" class="instant-feedback hidden"></div>
    `;
    container.appendChild(card);
  });

  updateProgress();
  container.onchange = (e) => {
    updateProgress();
    const match = e.target && e.target.name && e.target.name.match(/^q_(\d+)$/);
    if (match) {
      updateInstantFeedback(parseInt(match[1], 10));
    }
  };
}

function cleanLeadingNumber(text) {
  return String(text).replace(/^\d+\.\s*/, "");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function updateProgress() {
  const total = sessionQuestions.length;
  if (!total) return;

  let answered = 0;
  sessionQuestions.forEach((_, qIndex) => {
    const checked = document.querySelectorAll(`[name="q_${qIndex}"]:checked`);
    if (checked.length > 0) answered++;
  });

  document.getElementById("quiz-counter").textContent = `Отвечено: ${answered} / ${total}`;
  document.getElementById("progress-bar").style.width = `${Math.round((answered / total) * 100)}%`;
}

// --- СБОР СТАТИСТИКИ (ЛОКАЛЬНО + ОБЛАЧНАЯ GOOGLE ТАБЛИЦА) ---
function loadLocalAttempts() {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}
  return [];
}

function saveLocalAttempt(attempt) {
  const list = loadLocalAttempts();
  list.unshift(attempt);
  if (list.length > 200) list.length = 200;
  localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(list));
}

async function recordTestAttempt(subjectId, subjectTitle, correctCount, totalCount, wrongItems) {
  const percent = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
  const wrongQuestions = wrongItems.map((w) => w.question);

  const attempt = {
    timestamp: new Date().toISOString(),
    subjectId,
    subjectTitle,
    correct: correctCount,
    total: totalCount,
    percent,
    wrongQuestions
  };

  saveLocalAttempt(attempt);

  const endpoint = getStatsEndpoint();
  if (endpoint) {
    try {
      await fetch(endpoint, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(attempt)
      });
    } catch (err) {
      console.warn("Не удалось отправить статистику в облако:", err);
    }
  }
}

// --- ПОДСЧЁТ И ВЫВОД РЕЗУЛЬТАТА ---
document.getElementById("btn-show-result").addEventListener("click", () => {
  const wrongItems = [];
  const correctItems = [];

  sessionQuestions.forEach((item, qIndex) => {
    const { isRight, userText, rightText } = getQuestionEvaluation(qIndex);
    updateInstantFeedback(qIndex);

    const record = {
      question: cleanLeadingNumber(item.question),
      userText,
      rightText,
      rawItem: item
    };

    if (isRight) {
      correctItems.push(record);
    } else {
      wrongItems.push(record);
    }
  });

  const subj = quizData[currentSubjectId];
  if (subj && sessionQuestions.length > 0) {
    recordTestAttempt(subj.id, subj.title, correctItems.length, sessionQuestions.length, wrongItems);
  }

  renderResults(sessionQuestions.length, correctItems, wrongItems);
});

function renderResults(total, correctItems, wrongItems) {
  const section = document.getElementById("results-section");
  section.classList.remove("hidden");

  document.getElementById("stats-row").innerHTML = `
    <div class="stat-box">
      <span>Всего вопросов</span>
      <strong>${total}</strong>
    </div>
    <div class="stat-box ok">
      <span>Правильных</span>
      <strong>${correctItems.length}</strong>
    </div>
    <div class="stat-box bad">
      <span>Неправильных</span>
      <strong>${wrongItems.length}</strong>
    </div>
  `;

  const retryBtn = document.getElementById("btn-retry-errors");
  if (wrongItems.length > 0) {
    retryBtn.classList.remove("hidden");
    retryBtn.onclick = () => {
      const errorQuestions = wrongItems.map((w) => w.rawItem);
      startTestSession(errorQuestions);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
  } else {
    retryBtn.classList.add("hidden");
  }

  document.getElementById("btn-restart-same").onclick = () => {
    startTestSession();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const wrongBlock = document.getElementById("wrong-answers-block");
  const wrongList = document.getElementById("wrong-list");
  if (wrongItems.length > 0) {
    wrongBlock.classList.remove("hidden");
    wrongList.innerHTML = wrongItems
      .map(
        (w) => `
      <div class="card review-card wrong">
        <div class="question-title">${escapeHtml(w.question)}</div>
        <div class="review-ans">
          <div>Твой ответ: <span class="user-bad">${escapeHtml(w.userText)}</span></div>
          <div>Правильный ответ: <span class="right-ans">${escapeHtml(w.rightText)}</span></div>
        </div>
      </div>
    `
      )
      .join("");
  } else {
    wrongBlock.classList.add("hidden");
    wrongList.innerHTML = "";
  }

  const correctBlock = document.getElementById("correct-answers-block");
  const correctList = document.getElementById("correct-list");
  if (correctItems.length > 0) {
    correctBlock.classList.remove("hidden");
    correctList.innerHTML = correctItems
      .map(
        (c) => `
      <div class="card review-card correct">
        <div class="question-title">${escapeHtml(c.question)}</div>
        <div class="review-ans">
          <div>Верно: <span class="right-ans">${escapeHtml(c.rightText)}</span></div>
        </div>
      </div>
    `
      )
      .join("");
  } else {
    correctBlock.classList.add("hidden");
    correctList.innerHTML = "";
  }

  section.scrollIntoView({ behavior: "smooth" });
}

// --- АДМИН-ПАНЕЛЬ: АНАЛИТИКА И РЕДАКТОР ---
let cachedAttempts = [];

function initAdminPanel() {
  const analyticsSelect = document.getElementById("analytics-subject-select");
  analyticsSelect.innerHTML = "";
  Object.values(quizData).forEach((subj) => {
    const opt = document.createElement("option");
    opt.value = subj.id;
    opt.textContent = subj.title;
    if (subj.id === currentSubjectId) opt.selected = true;
    analyticsSelect.appendChild(opt);
  });

  const endpointInput = document.getElementById("stats-endpoint-input");
  endpointInput.value = getStatsEndpoint();

  renderEditor();
  fetchAndRenderAnalytics();
}

document.getElementById("analytics-subject-select").addEventListener("change", (e) => {
  currentSubjectId = e.target.value;
  renderAnalyticsForSelectedSubject();
});

document.getElementById("btn-refresh-stats").addEventListener("click", fetchAndRenderAnalytics);

document.getElementById("btn-save-endpoint").addEventListener("click", () => {
  const val = document.getElementById("stats-endpoint-input").value.trim();
  localStorage.setItem(ENDPOINT_STORAGE_KEY, val);
  fetchAndRenderAnalytics();
});

document.getElementById("btn-clear-stats").addEventListener("click", async () => {
  if (!confirm("Очистить всю статистику прохождений?")) return;
  localStorage.removeItem(STATS_STORAGE_KEY);
  const endpoint = getStatsEndpoint();
  if (endpoint) {
    try {
      await fetch(`${endpoint}?action=clear`);
    } catch (e) {}
  }
  await fetchAndRenderAnalytics();
});

async function fetchAndRenderAnalytics() {
  const statusEl = document.getElementById("analytics-sync-status");
  const endpoint = getStatsEndpoint();

  if (endpoint) {
    statusEl.textContent = "Загружаю общую статистику из Google Таблицы...";
    try {
      const res = await fetch(`${endpoint}?action=stats`);
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.attempts)) {
        cachedAttempts = data.attempts.reverse();
        statusEl.textContent = `Синхронизировано с Google Таблицей (всего записей по всем тестам: ${cachedAttempts.length}).`;
        renderAnalyticsForSelectedSubject();
        return;
      }
    } catch (err) {
      statusEl.textContent = "Не удалось загрузить данные из Google Таблицы, показана локальная статистика браузера.";
    }
  } else {
    statusEl.textContent = "Режим локальной статистики браузера (чтобы собирать данные со всех устройств, вставь URL Google Apps Script ниже).";
  }

  cachedAttempts = loadLocalAttempts();
  renderAnalyticsForSelectedSubject();
}

function renderAnalyticsForSelectedSubject() {
  const selectedId = document.getElementById("analytics-subject-select").value || currentSubjectId;
  const attempts = cachedAttempts.filter((a) => a.subjectId === selectedId);

  const kpiRow = document.getElementById("analytics-kpi-row");
  const hardestList = document.getElementById("analytics-hardest-list");
  const recentList = document.getElementById("analytics-recent-list");

  const totalRuns = attempts.length;
  if (totalRuns === 0) {
    kpiRow.innerHTML = `
      <div class="stat-box"><span>Прошли раз</span><strong>0</strong></div>
      <div class="stat-box"><span>Средний балл (%)</span><strong>—</strong></div>
      <div class="stat-box"><span>Среднее верных</span><strong>—</strong></div>
    `;
    hardestList.innerHTML = `<div class="muted">По этому тесту пока нет данных.</div>`;
    recentList.innerHTML = `<div class="muted">Ещё никто не завершил этот тест.</div>`;
    return;
  }

  const avgPercent = Math.round(
    attempts.reduce((acc, a) => acc + Number(a.percent || 0), 0) / totalRuns
  );
  const avgCorrect = (
    attempts.reduce((acc, a) => acc + Number(a.correct || 0), 0) / totalRuns
  ).toFixed(1);
  const avgTotal = Math.round(
    attempts.reduce((acc, a) => acc + Number(a.total || 0), 0) / totalRuns
  );

  kpiRow.innerHTML = `
    <div class="stat-box">
      <span>Прошли раз</span>
      <strong>${totalRuns}</strong>
    </div>
    <div class="stat-box ok">
      <span>Средний балл</span>
      <strong>${avgPercent}%</strong>
    </div>
    <div class="stat-box">
      <span>Среднее верных</span>
      <strong>${avgCorrect} / ${avgTotal}</strong>
    </div>
  `;

  const errorCounts = {};
  attempts.forEach((a) => {
    if (Array.isArray(a.wrongQuestions)) {
      a.wrongQuestions.forEach((qText) => {
        const cleanQ = cleanLeadingNumber(qText);
        errorCounts[cleanQ] = (errorCounts[cleanQ] || 0) + 1;
      });
    }
  });

  const sortedErrors = Object.entries(errorCounts).sort((a, b) => b[1] - a[1]);

  if (sortedErrors.length === 0) {
    hardestList.innerHTML = `<div class="muted">Ошибок пока не зафиксировано — все ответы верные!</div>`;
  } else {
    hardestList.innerHTML = sortedErrors
      .slice(0, 15)
      .map(([qText, errCount]) => {
        const errRate = Math.min(100, Math.round((errCount / totalRuns) * 100));
        return `
          <div class="hard-q-row">
            <div class="hard-q-top">
              <strong>${escapeHtml(qText)}</strong>
              <span class="err-badge">Ошибок: ${errCount} (${errRate}%)</span>
            </div>
            <div class="err-bar-wrap">
              <div class="err-bar-fill" style="width: ${errRate}%"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  recentList.innerHTML = attempts
    .slice(0, 20)
    .map((a) => {
      let formattedTime = a.timestamp || "";
      try {
        const d = new Date(a.timestamp);
        if (!isNaN(d.getTime())) {
          formattedTime = d.toLocaleString("ru-RU", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit"
          });
        }
      } catch (e) {}

      const wrongCount = Array.isArray(a.wrongQuestions) ? a.wrongQuestions.length : 0;
      return `
        <div class="log-row">
          <div>
            <strong>Анонимное прохождение</strong>
            <div class="muted">${escapeHtml(formattedTime)} • Ошибок: ${wrongCount}</div>
          </div>
          <div class="log-score">${a.correct} / ${a.total} (${a.percent}%)</div>
        </div>
      `;
    })
    .join("");
}

// --- РЕДАКТОР ВОПРОСОВ ---
const editorSelect = document.getElementById("editor-subject-select");
const apiKeyInput = document.getElementById("ai-api-key");
apiKeyInput.value = localStorage.getItem(API_KEY_STORAGE) || "";
apiKeyInput.addEventListener("input", () => {
  localStorage.setItem(API_KEY_STORAGE, apiKeyInput.value.trim());
});

function renderEditor() {
  editorSelect.innerHTML = "";
  Object.values(quizData).forEach((subj) => {
    const opt = document.createElement("option");
    opt.value = subj.id;
    opt.textContent = subj.title;
    if (subj.id === currentSubjectId) opt.selected = true;
    editorSelect.appendChild(opt);
  });
  renderEditorQuestionsList();
}

editorSelect.addEventListener("change", () => {
  currentSubjectId = editorSelect.value;
  renderEditorQuestionsList();
});

function renderEditorQuestionsList() {
  const subj = quizData[currentSubjectId];
  const listEl = document.getElementById("editor-questions-list");
  document.getElementById("editor-q-count").textContent = subj ? subj.questions.length : 0;
  if (!subj) return;

  listEl.innerHTML = subj.questions
    .map((q, idx) => {
      const ansText = q.correct.length
        ? q.correct.map((i) => q.options[i]).filter(Boolean).join(", ")
        : "не указан";
      return `
        <div class="editor-item">
          <div>
            <strong>${idx + 1}. ${escapeHtml(q.question)}</strong>
            <div class="muted">Варианты: ${q.options.map(escapeHtml).join(" / ")}</div>
            <div class="muted">Правильный: <strong>${escapeHtml(ansText)}</strong></div>
          </div>
          <button type="button" class="btn btn-danger" onclick="deleteQuestion(${idx})">Удалить</button>
        </div>
      `;
    })
    .join("");
}

window.deleteQuestion = function (index) {
  quizData[currentSubjectId].questions.splice(index, 1);
  saveQuizData();
  renderEditorQuestionsList();
};

document.getElementById("btn-add-question").addEventListener("click", () => {
  const qText = document.getElementById("new-q-text").value.trim();
  const options = document
    .getElementById("new-q-options")
    .value.split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  const correct = document
    .getElementById("new-q-correct")
    .value.split(",")
    .map((s) => parseInt(s.trim(), 10) - 1)
    .filter((i) => !isNaN(i) && i >= 0 && i < options.length);

  if (!qText || options.length < 2 || correct.length === 0) {
    alert("Заполни текст вопроса, минимум 2 варианта ответа и номер правильного ответа (от 1).");
    return;
  }

  quizData[currentSubjectId].questions.push({
    question: qText,
    type: correct.length > 1 ? "multiple" : "single",
    options,
    correct
  });

  saveQuizData();
  document.getElementById("new-q-text").value = "";
  document.getElementById("new-q-options").value = "";
  document.getElementById("new-q-correct").value = "";
  renderEditorQuestionsList();
});

document.getElementById("btn-download-js").addEventListener("click", () => {
  const content = "const DEFAULT_QUIZ_DATA = " + JSON.stringify(quizData, null, 2) + ";\n";
  const blob = new Blob([content], { type: "application/javascript;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "questions.js";
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById("btn-reset-default").addEventListener("click", () => {
  if (!confirm("Сбросить локальные правки и вернуть исходные вопросы из файла?")) return;
  localStorage.removeItem(STORAGE_KEY);
  quizData = loadQuizData();
  renderEditor();
});

// --- ГЕНЕРАЦИЯ ЧЕРЕЗ GEMINI API ---
document.getElementById("btn-ai-generate").addEventListener("click", async () => {
  const apiKey = apiKeyInput.value.trim();
  const promptText = document.getElementById("ai-prompt").value.trim();
  const count = parseInt(document.getElementById("ai-count").value, 10) || 5;
  const statusEl = document.getElementById("ai-status");

  if (!apiKey) {
    statusEl.textContent = "Укажи API-ключ Gemini.";
    return;
  }
  if (!promptText) {
    statusEl.textContent = "Введи тему или текст.";
    return;
  }

  statusEl.textContent = "Генерирую вопросы...";

  const instruction = `Создай ${count} тестовых вопросов с вариантами ответа по теме/тексту: "${promptText}".
Верни ТОЛЬКО валидный JSON-массив без markdown-оформления в формате:
[{"question":"Текст вопроса","type":"single","options":["вар1","вар2","вар3","вар4"],"correct":[0]}]
Где "correct" — массив индексов (начиная с 0) правильных вариантов.`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: instruction }] }]
        })
      }
    );

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const jsonMatch = rawText.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error("Не удалось распарсить ответ нейросети");

    const generated = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(generated) || generated.length === 0) {
      throw new Error("Пустой список вопросов");
    }

    quizData[currentSubjectId].questions.push(...generated);
    saveQuizData();
    renderEditorQuestionsList();
    statusEl.textContent = `Добавлено вопросов: ${generated.length}`;
  } catch (err) {
    statusEl.textContent = "Ошибка: " + err.message;
  }
});

// --- ПЕРЕКЛЮЧЕНИЕ ТЕМЫ (СВЕТЛАЯ / ТЁМНАЯ) ---
const THEME_STORAGE = "formsquiz_theme_v1";
const btnThemeToggle = document.getElementById("btn-theme-toggle");

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.body.classList.toggle("dark", isDark);
  if (btnThemeToggle) {
    btnThemeToggle.textContent = isDark ? "☀️" : "🌙";
    btnThemeToggle.title = isDark ? "Включить светлую тему" : "Включить тёмную тему";
  }
}

const savedTheme = localStorage.getItem(THEME_STORAGE) || "light";
applyTheme(savedTheme);

if (btnThemeToggle) {
  btnThemeToggle.addEventListener("click", () => {
    const nextTheme = document.body.classList.contains("dark") ? "light" : "dark";
    localStorage.setItem(THEME_STORAGE, nextTheme);
    applyTheme(nextTheme);
  });
}

// --- СТАРТ ---
showScreen("home");
