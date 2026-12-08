// LeetCode's public profile GraphQL schema is unofficial. Keep it within this adapter.
const { DAY, dateKey, graphql, isCount, summarize } = require('./calendar');

const query = `query Activity($username: String!, $startYear: Int!, $endYear: Int!) {
  allQuestionsCount { difficulty count }
  matchedUser(username: $username) {
    username
    submitStatsGlobal { acSubmissionNum { difficulty count } }
    start: userCalendar(year: $startYear) { submissionCalendar }
    end: userCalendar(year: $endYear) { submissionCalendar }
  }
  userContestRanking(username: $username) {
    attendedContestsCount rating topPercentage
  }
}`;

function calendarDays(window, calendars) {
  const counts = new Map();
  for (const { year, calendar } of calendars) {
    const entries = JSON.parse(calendar?.submissionCalendar);
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
      throw new Error('Invalid LeetCode calendar');
    }
    for (const [timestamp, count] of Object.entries(entries)) {
      const seconds = Number(timestamp);
      if (!Number.isSafeInteger(seconds) || !isCount(count)) throw new Error('Invalid LeetCode calendar entry');
      const day = dateKey(new Date(Math.floor(seconds * 1000 / DAY) * DAY));
      if (day.startsWith(year)) counts.set(day, (counts.get(day) ?? 0) + count);
    }
  }
  return window.days.map((date) => {
    const count = counts.get(date) ?? 0;
    const level = count === 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : count < 10 ? 3 : 4;
    return { date, count, level };
  });
}

async function leetcode(username, window) {
  const startYear = Number(window.from.slice(0, 4));
  const endYear = Number(window.to.slice(0, 4));
  const data = await graphql('https://leetcode.com/graphql/', query, { username, startYear, endYear });
  const user = data.matchedUser;
  if (!user?.username) throw new Error('LeetCode profile unavailable');

  const solved = user.submitStatsGlobal?.acSubmissionNum;
  const countFor = (items, difficulty) => {
    const count = items?.find((item) => item.difficulty === difficulty)?.count;
    return isCount(count) ? count : null;
  };
  const contest = data.userContestRanking;
  let days = null;
  try {
    const calendars = [{ year: startYear, calendar: user.start }];
    if (endYear !== startYear) calendars.push({ year: endYear, calendar: user.end });
    days = calendarDays(window, calendars);
  } catch {
    // A calendar schema change should leave solved counts and contest data usable.
  }
  const activity = days ? summarize(days) : null;
  const totalSolved = countFor(solved, 'All');
  if (totalSolved === null && !days && !contest) throw new Error('LeetCode activity unavailable');
  return {
    username: user.username,
    from: window.from,
    to: window.to,
    days,
    activity,
    solved: totalSolved,
    difficulty: ['Easy', 'Medium', 'Hard'].map((label) => ({
      label,
      solved: countFor(solved, label),
      available: countFor(data.allQuestionsCount, label),
    })),
    attended: isCount(contest?.attendedContestsCount) ? contest.attendedContestsCount : null,
    rating: Number.isFinite(contest?.rating) && contest.rating > 0 ? Math.round(contest.rating) : null,
    topPercentage: contest?.attendedContestsCount > 0 &&
      Number.isFinite(contest.topPercentage) && contest.topPercentage >= 0 && contest.topPercentage <= 100
      ? contest.topPercentage : null,
  };
}

module.exports = leetcode;
