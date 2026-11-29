/**
 * ИНСТРУКЦИЯ ПО НАСТРОЙКЕ ОБЛАЧНОГО СБОРА СТАТИСТИКИ (ЗАЙМЁТ 2 МИНУТЫ):
 * 1. Создай новую пустую Google Таблицу (sheets.new).
 * 2. В меню сверху нажми: Расширения -> Apps Script.
 * 3. Удали весь код в редакторе и вставь этот файл целиком.
 * 4. Нажми "Начать развёртывание" (Deploy) -> "Новое развёртывание" (New deployment).
 * 5. Выбери тип: "Веб-приложение" (Web app).
 *    - Выполнять от имени: "Меня" (Me).
 *    - У кого есть доступ: "Все" (Anyone) — это нужно, чтобы сайт на GitHub мог отправлять результаты без логина.
 * 6. Нажми "Развернуть", разреши доступ и скопируй URL веб-приложения (вида https://script.google.com/macros/s/.../exec).
 * 7. Вставь этот URL в админ-панели сайта (и/или в config.js для всех устройств).
 */

const SHEET_NAME = "Logs";

function getOrCreateSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(["Timestamp", "SubjectId", "SubjectTitle", "Correct", "Total", "Percent", "WrongQuestionsJson"]);
  }
  return sheet;
}

function doPost(e) {
  try {
    const raw = e.postData ? e.postData.contents : "{}";
    const data = JSON.parse(raw);
    const sheet = getOrCreateSheet();

    sheet.appendRow([
      new Date().toISOString(),
      data.subjectId || "",
      data.subjectTitle || "",
      Number(data.correct || 0),
      Number(data.total || 0),
      Number(data.percent || 0),
      JSON.stringify(data.wrongQuestions || [])
    ]);

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || "stats";
    const sheet = getOrCreateSheet();

    if (action === "clear") {
      const lastRow = sheet.getLastRow();
      if (lastRow > 1) {
        sheet.deleteRows(2, lastRow - 1);
      }
      return ContentService
        .createTextOutput(JSON.stringify({ ok: true }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const values = sheet.getDataRange().getValues();
    const rows = values.slice(1).map((r) => {
      let wrongQuestions = [];
      try {
        wrongQuestions = JSON.parse(r[6] || "[]");
      } catch (err) {}
      return {
        timestamp: r[0],
        subjectId: r[1],
        subjectTitle: r[2],
        correct: Number(r[3] || 0),
        total: Number(r[4] || 0),
        percent: Number(r[5] || 0),
        wrongQuestions: wrongQuestions
      };
    });

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, attempts: rows }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
