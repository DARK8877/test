const STORAGE_KEY = "formsquiz_custom_data_v1";
const API_KEY_STORAGE = "formsquiz_gemini_key_v1";
// Простой PIN для защиты редактора от случайного нажатия сестрой (можешь поменять на свой)
const AUTHOR_PIN = "2026";

function loadQuizData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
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
    renderEditor();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.getElementById("btn-home").addEventListener("click", () => showScreen("home"));
btnBackSubjects.addEventListener("click", () => showScreen("home"));

// --- ВХОД В РЕДАКТОР АВТОРА ---
document.getElementById("btn-admin-unlock").addEventListener("click", () => {
  const pin = prompt("Введите код автора для доступа к редактору:");
  if (pin === null) return;
  if (pin.trim() === AUTHOR_PIN) {
    showScreen("editor");
  } else {
    alert("Неверный код.");
  }
});

document.getElementById("btn-close-editor").addEventListener("click", () => showScreen("home"));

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

  if (shuffleQ) {
    list = shuffleArray(list);
  }
  if (limit > 0 && limit < list.length) {
    list = list.slice(0, limit);
  }
  return list;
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
    `;
    container.appendChild(card);
  });

  updateProgress();
  container.onchange = updateProgress;
}

function cleanLeadingNumber(text) {
  return text.replace(/^\d+\.\s*/, "");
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

// --- ПОДСЧЁТ И ВЫВОД РЕЗУЛЬТАТА ---
document.getElementById("btn-show-result").addEventListener("click", () => {
  const wrongItems = [];
  const correctItems = [];

  sessionQuestions.forEach((item, qIndex) => {
    const selected = Array.from(document.querySelectorAll(`[name="q_${qIndex}"]:checked`))
      .map((el) => parseInt(el.value, 10))
      .sort((a, b) => a - b);

    const expected = item.options
      .map((opt, idx) => (opt.isCorrect ? idx : -1))
      .filter((idx) => idx !== -1)
      .sort((a, b) => a - b);

    const isRight =
      selected.length === expected.length &&
      selected.every((val, i) => val === expected[i]);

    const userText = selected.length
      ? selected.map((idx) => item.options[idx].text).join(", ")
      : "Нет ответа";

    const rightText = expected.length
      ? expected.map((idx) => item.options[idx].text).join(", ")
      : "Ключ ответа не задан";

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
  if (subj) {
    recordTestAttempt(subj.id, subj.title, correctItems.length, sessionQuestions.length);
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

  // Сначала — неправильные ответы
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

  // В самом низу — правильные ответы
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


// --- АНОНИМНАЯ СТАТИСТИКА ПРОХОЖДЕНИЙ ---
const STATS_STORAGE_KEY = "formsquiz_stats_v1";

function loadStats() {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Ошибка чтения статистики:", e);
  }
  return { counts: {}, recent: [] };
}

function saveStats(stats) {
  localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
}

function recordTestAttempt(subjectId, subjectTitle, correctCount, totalCount) {
  const stats = loadStats();
  stats.counts[subjectId] = (stats.counts[subjectId] || 0) + 1;

  const now = new Date();
  const timeStr = now.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });

  stats.recent.unshift({
    subjectId,
    subjectTitle,
    correct: correctCount,
    total: totalCount,
    percent: totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0,
    time: timeStr
  });

  if (stats.recent.length > 30) {
    stats.recent = stats.recent.slice(0, 30);
  }
  saveStats(stats);
}

function renderAdminStats() {
  const stats = loadStats();
  const summaryEl = document.getElementById("admin-subject-stats");
  const logsEl = document.getElementById("admin-recent-logs");
  if (!summaryEl || !logsEl) return;

  summaryEl.innerHTML = Object.values(quizData)
    .map((subj) => {
      const count = stats.counts[subj.id] || 0;
      return `
        <div class="stat-box">
          <span>${escapeHtml(subj.title)}</span>
          <strong>${count} раз</strong>
        </div>
      `;
    })
    .join("");

  if (stats.recent.length === 0) {
    logsEl.innerHTML = `<div class="muted">Пока нет ни одного завершённого прохождения.</div>`;
    return;
  }

  logsEl.innerHTML = stats.recent
    .map(
      (item) => `
      <div class="log-row">
        <div>
          <strong>${escapeHtml(item.subjectTitle)}</strong>
          <div class="muted">Аноним • ${escapeHtml(item.time)}</div>
        </div>
        <div class="log-score">${item.correct} / ${item.total} (${item.percent}%)</div>
      </div>
    `
    )
    .join("");
}

const btnClearStats = document.getElementById("btn-clear-stats");
if (btnClearStats) {
  btnClearStats.addEventListener("click", () => {
    if (!confirm("Очистить всю статистику прохождений?")) return;
    localStorage.removeItem(STATS_STORAGE_KEY);
    renderAdminStats();
  });
}

// --- СКРЫТЫЙ РЕДАКТОР АВТОРА ---
const editorSelect = document.getElementById("editor-subject-select");
const apiKeyInput = document.getElementById("ai-api-key");
apiKeyInput.value = localStorage.getItem(API_KEY_STORAGE) || "";
apiKeyInput.addEventListener("input", () => {
  localStorage.setItem(API_KEY_STORAGE, apiKeyInput.value.trim());
});

function renderEditor() {
  renderAdminStats();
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
