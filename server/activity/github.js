const { graphql, isCount, summarize } = require('./calendar');

const query = `query Activity($login: String!, $from: DateTime!, $to: DateTime!, $merged: String!) {
  user(login: $login) {
    login
    repositories(privacy: PUBLIC, ownerAffiliations: OWNER, first: 1) { totalCount }
    contributionsCollection(from: $from, to: $to) {
      contributionCalendar { weeks { contributionDays {
        date contributionCount contributionLevel
      } } }
    }
  }
  search(query: $merged, type: ISSUE, first: 1) { issueCount }
}`;

const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];

async function github(login, token, window, now) {
  const { from, to } = window;
  const data = await graphql('https://api.github.com/graphql', query, {
    login,
    from: `${from}T00:00:00Z`,
    to: now.toISOString(),
    merged: `is:pr is:merged is:public author:${login} merged:${from}..${to}`,
  }, { Authorization: `Bearer ${token}`, 'User-Agent': 'portfolio-activity' });

  const user = data.user;
  const weeks = user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!Array.isArray(weeks)) throw new Error('GitHub calendar unavailable');
  const calendar = new Map(weeks.flatMap((week) => week.contributionDays).map((day) => [day.date, day]));
  const days = window.days.map((date) => {
    const day = calendar.get(date);
    if (!isCount(day?.contributionCount)) throw new Error('GitHub calendar incomplete');
    const level = levels.indexOf(day.contributionLevel);
    return { date, count: day.contributionCount, level: level < 0 ? (day.contributionCount > 0 ? 1 : 0) : level };
  });
  return {
    username: user.login,
    from,
    to,
    days,
    ...summarize(days),
    merged: isCount(data.search?.issueCount) ? data.search.issueCount : null,
    repositories: isCount(user.repositories?.totalCount) ? user.repositories.totalCount : null,
  };
}

module.exports = github;
