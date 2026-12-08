(() => {
  const section = document.querySelector('[data-tryhackme-endpoint]');
  if (!section) return;

  const content = section.querySelector('[data-tryhackme-content]');
  const status = section.querySelector('[data-tryhackme-status]');
  const link = section.querySelector('[data-tryhackme-profile]');
  const number = new Intl.NumberFormat();
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const time = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  function element(tag, className = '', text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function history(title, result) {
    const entries = result.data?.recent;
    if (!entries?.length) return null;
    const panel = element('div', 'activity-panel');
    panel.append(element('h3', '', title));
    const list = element('ul');
    for (const entry of entries) {
      const item = element('li', '', entry.name + ' ');
      const completed = element('time', 'activity-meta', date.format(new Date(entry.date)));
      completed.dateTime = entry.date;
      item.append(completed);
      list.append(item);
    }
    panel.append(list);
    return panel;
  }

  async function load() {
    status.textContent = 'Loading TryHackMe activity.';
    try {
      const response = await fetch(section.dataset.tryhackmeEndpoint, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Activity unavailable');
      const result = await response.json();
      if (result.username) {
        link.href = result.profileUrl;
        link.hidden = false;
      }
      if (!result.updatedAt) {
        status.textContent = result.status === 'disabled'
          ? 'A TryHackMe profile has not been configured.'
          : 'TryHackMe activity is temporarily unavailable.';
        return;
      }

      const profile = result.profile.data ?? {};
      if (profile.topPercentage != null || profile.learningPath) {
        const highlight = element('div', 'activity-panel exploit-tryhackme-highlight');
        if (profile.topPercentage != null) {
          highlight.append(element('span', 'activity-meta', 'GLOBAL STANDING'),
            element('strong', '', 'Top ' + number.format(profile.topPercentage) + '%'));
        }
        if (profile.learningPath) {
          highlight.append(element('p', 'activity-meta', 'Current learning path'),
            element('p', '', profile.learningPath));
        }
        content.append(highlight);
      }
      const metrics = element('dl', 'activity-metrics');
      for (const [name, value, suffix = ''] of [
        ['Global rank', profile.rank],
        ['Points', profile.points],
        ['Rooms completed', profile.roomsCompleted ?? result.rooms.data?.total],
        ['Badges', profile.badgeCount ?? result.badges.data?.total],
        ['Current streak', profile.streak || undefined, ' days'],
        ['Level', profile.level],
        ['Percentile', profile.percentile, '%'],
      ]) {
        if (value == null) continue;
        const item = element('div', 'activity-metric');
        const formatted = typeof value === 'number' ? number.format(value) + suffix : value;
        item.append(element('dt', '', name), element('dd', '', formatted));
        metrics.append(item);
      }
      if (metrics.childElementCount) content.append(metrics);
      const recent = element('div', 'exploit-tryhackme-history');
      for (const panel of [history('Recently earned badges', result.badges), history('Recently completed rooms', result.rooms)]) {
        if (panel) recent.append(panel);
      }
      if (recent.childElementCount) content.append(recent);
      const updated = element('time', '', time.format(new Date(result.updatedAt)));
      updated.dateTime = result.updatedAt;
      const sources = [result.profile.status, result.rooms.status, result.badges.status];
      const snapshotOnly = sources.includes('snapshot') && !sources.some((source) => ['ok', 'stale'].includes(source));
      status.replaceChildren(snapshotOnly ? 'Snapshot updated ' : 'Last successful sync ', updated);
      if (result.status === 'partial') status.append(' · Some data is cached or unavailable.');
    } catch {
      status.textContent = 'TryHackMe activity is temporarily unavailable.';
    }
  }

  load();
})();
