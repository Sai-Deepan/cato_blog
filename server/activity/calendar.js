const DAY = 86_400_000;
const dateKey = (date) => date.toISOString().slice(0, 10);
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

function annualWindow(now) {
  const end = Date.parse(dateKey(now));
  const days = Array.from({ length: 365 }, (_, i) => dateKey(new Date(end - (364 - i) * DAY)));
  return { days, from: days[0], to: days.at(-1) };
}

function summarize(days) {
  let total = 0;
  let active = 0;
  let longest = 0;
  let current = 0;
  for (const [index, day] of days.entries()) {
    total += day.count;
    if (day.count > 0) {
      active++;
      current++;
      longest = Math.max(longest, current);
    } else if (index < days.length - 1) {
      // An unfinished UTC day does not break yesterday's streak.
      current = 0;
    }
  }
  return { total, active, longest, current };
}

async function graphql(url, query, variables, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(6500),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Activity provider returned an HTTP error');
  const result = await response.json();
  if (!result.data) throw new Error('Activity provider returned no data');
  return result.data;
}

module.exports = { DAY, annualWindow, dateKey, isCount, summarize, graphql };
