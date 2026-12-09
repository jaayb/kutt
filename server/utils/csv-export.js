const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");

function csvCell(value) {
  const text = value == null ? "" : String(value);
  // Spreadsheet apps may interpret external referrers and user-entered tags as formulas.
  const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

async function sendCsv(res, filename, headings, rows) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.attachment(filename);
  async function* body() {
    yield headings.map(csvCell).join(",") + "\r\n";
    for await (const row of rows) yield row.map(csvCell).join(",") + "\r\n";
  }
  return pipeline(Readable.from(body()), res);
}

module.exports = { sendCsv };
