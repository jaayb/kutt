const { CustomError } = require("./utils");

const dayMs = 86_400_000;
const choices = [
  ["last", "Last N days"],
  ["today", "Today"],
  ["week", "This week"],
  ["month", "This month"],
  ["custom", "Custom dates"],
  ["all", "All available"]
];

function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value ? +date : NaN;
}

function reportRange(query, now = Date.now()) {
  const { period = "last", days = "30", from = "", to = "" } = query;
  if (!choices.some(([value]) => value === period)) throw new CustomError("Choose a valid date range.", 400);
  const today = Math.floor(now / dayMs) * dayMs;
  const date = new Date(today);
  const lastDays = Number(days);
  let start;
  let end = today + dayMs;
  const params = { period };

  if (period === "last") {
    if (typeof days !== "string" || !/^\d{1,7}$/.test(days) || lastDays < 1 || lastDays > today / dayMs) {
      throw new CustomError("Enter a valid number of days.", 400);
    }
    start = today - (lastDays - 1) * dayMs;
    params.days = days;
  } else if (period === "today") {
    start = today;
  } else if (period === "week") {
    start = today - ((date.getUTCDay() + 6) % 7) * dayMs;
  } else if (period === "month") {
    date.setUTCDate(1);
    start = +date;
  } else if (period === "custom") {
    start = parseDate(from);
    end = parseDate(to) + dayMs;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      throw new CustomError("Enter a valid start and end date.", 400);
    }
    Object.assign(params, { from, to });
  }

  return {
    start,
    end,
    params,
    dayMs,
    fields: {
      days: period === "last" ? days : "30",
      from: params.from || "",
      to: params.to || "",
      choices: choices.map(([value, label]) => ({ value, label, selected: value === period }))
    }
  };
}

module.exports = { reportRange, dayMs };
