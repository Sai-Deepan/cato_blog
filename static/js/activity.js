(() => {
  const dashboard = document.querySelector('[data-activity-endpoint]');
  if (!dashboard) return;

  const content = dashboard.querySelector('[data-activity-content]');
  const status = dashboard.querySelector('[data-activity-status]');
  const number = new Intl.NumberFormat();
  const exactDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: 'UTC' });
  const monthName = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' });
  const dateRange = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
  const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const dayDate = (date) => new Date(date + 'T00:00:00Z');
  const daysUnit = (value) => value === 1 ? ' day' : ' days';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function metricList(metrics, className) {
    const list = element('dl', className);
    for (const [label, value, unit = '', detail] of metrics) {
      if (!Number.isFinite(value)) continue;
      const item = element('div', 'activity-metric');
      const amount = element('dd', '', number.format(value) + unit);
      if (className === 'activity-metrics') {
        amount.dataset.total = value;
        amount.dataset.unit = unit;
      }
      if (detail) amount.append(element('span', 'activity-meta', detail));
      item.append(element('dt', '', label), amount);
      list.append(item);
    }
    return list;
  }

  function place(node, column, row) {
    node.style.gridColumn = column;
    node.style.gridRow = row;
  }

  function bindCalendar(grid, cells, offset, tooltip) {
    let tabbable = cells[0];
    const show = (cell) => {
      const box = cell.getBoundingClientRect();
      const label = cell.getAttribute('aria-label');
      if (tooltip.textContent !== label) tooltip.textContent = label;
      tooltip.hidden = false;
      const width = tooltip.offsetWidth;
      const height = tooltip.offsetHeight;
      const left = box.left + (box.width - width) / 2;
      tooltip.style.left = Math.max(8, Math.min(left, document.documentElement.clientWidth - width - 8)) + 'px';
      tooltip.style.top = (box.top > height + 8 ? box.top - height - 6 : box.bottom + 6) + 'px';
    };
    const hide = () => { tooltip.hidden = true; };
    grid.addEventListener('focusin', ({ target }) => {
      tabbable.tabIndex = -1;
      tabbable = target;
      target.tabIndex = 0;
      show(target);
    });
    grid.addEventListener('focusout', hide);
    for (const name of ['pointerover', 'click']) {
      grid.addEventListener(name, ({ target }) => {
        if (target.matches('button')) show(target);
      });
    }
    grid.addEventListener('pointerout', ({ target, relatedTarget }) => {
      if (!target.matches('button') || relatedTarget?.matches?.('button.activity-cell')) return;
      if (grid.contains(document.activeElement)) show(document.activeElement);
      else hide();
    });
    grid.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') hide();
      const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const index = Number(event.target.dataset.index);
      const weekday = (index + offset) % 7;
      if ((step === -1 && weekday === 0) || (step === 1 && weekday === 6)) return;
      cells[index + step]?.focus();
    });
    let pending;
    const reposition = () => {
      if (tooltip.hidden) return;
      pending ??= requestAnimationFrame(() => {
        pending = null;
        if (tooltip.hidden) return;
        const active = document.activeElement;
        if (grid.contains(active)) show(active);
        else hide();
      });
    };
    window.addEventListener('scroll', reposition, { capture: true, passive: true });
    window.addEventListener('resize', reposition, { passive: true });
  }

  function heatmap(days, title, unit, theme) {
    const figure = element('figure', 'activity-heatmap ' + theme);
    const scroll = element('div', 'activity-scroll');
    scroll.setAttribute('role', 'group');
    scroll.setAttribute('aria-label', title + '. Use the arrow keys to explore daily totals.');
    const grid = element('div', 'activity-grid');
    const offset = dayDate(days[0].date).getUTCDay();
    grid.style.setProperty('--weeks', Math.ceil((days.length + offset) / 7));
    for (const [label, row] of [['Mon', 3], ['Wed', 5], ['Fri', 7]]) {
      const day = element('span', 'activity-axis', label);
      day.setAttribute('aria-hidden', 'true');
      place(day, 1, row);
      grid.append(day);
    }
    let lastMonthColumn = -3;
    const cells = days.map(({ date, count, level }, index) => {
      const position = index + offset;
      const column = Math.floor(position / 7) + 2;
      const row = position % 7 + 2;
      const parsed = dayDate(date);
      const startsVisibleMonth = index === 0 && dayDate(days[14].date).getUTCMonth() === parsed.getUTCMonth();
      if ((startsVisibleMonth || parsed.getUTCDate() === 1) && column - lastMonthColumn >= 3) {
        const month = element('span', 'activity-axis activity-month', monthName.format(parsed));
        month.setAttribute('aria-hidden', 'true');
        place(month, column, 1);
        grid.append(month);
        lastMonthColumn = column;
      }
      const cell = element('button', 'activity-cell');
      cell.type = 'button';
      cell.tabIndex = index === 0 ? 0 : -1;
      cell.dataset.level = level;
      cell.dataset.index = index;
      cell.setAttribute('aria-label', exactDate.format(parsed) + ' · ' + number.format(count) + ' ' + unit + (count === 1 ? '' : 's'));
      place(cell, column, row);
      grid.append(cell);
      return cell;
    });

    const tooltip = element('div', 'activity-tooltip');
    tooltip.setAttribute('aria-hidden', 'true');
    tooltip.hidden = true;
    bindCalendar(grid, cells, offset, tooltip);
    const legend = element('figcaption', 'activity-legend activity-meta');
    legend.append('Less');
    for (let level = 0; level <= 4; level++) {
      const sample = element('span', 'activity-cell');
      sample.dataset.level = level;
      sample.setAttribute('aria-hidden', 'true');
      legend.append(sample);
    }
    legend.append('More');
    scroll.append(grid);
    figure.append(scroll, legend, tooltip);
    return figure;
  }

  function panel(name, result, profile) {
    const card = element('article', 'activity-panel activity-card');
    const header = element('header', 'activity-header');
    header.append(element('h3', '', name));
    const username = result.data?.username ?? result.username;
    if (username) {
      const link = element('a', 'activity-meta', '@' + username + ' ↗');
      link.href = profile + encodeURIComponent(username);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      header.append(link);
    }
    card.append(header);
    if (!result.data) card.append(element('p', 'activity-meta', name + ' activity is temporarily unavailable.'));
    return card;
  }

  function updateNote(result) {
    const updated = new Date(result.data.updatedAt);
    const stale = result.status === 'stale' || Date.now() - updated.getTime() > 3_600_000;
    const note = element('p', 'activity-meta activity-update');
    const time = element('time', '', timestamp.format(updated));
    time.dateTime = result.data.updatedAt;
    note.append(stale ? 'Data may be outdated · Last updated ' : 'Updated ', time);
    return note;
  }

  function period(data) {
    return element('p', 'activity-meta activity-period',
      dateRange.formatRange(dayDate(data.from), dayDate(data.to)) + ' · UTC dates');
  }

  function githubCard(result) {
    const card = panel('GitHub', result, 'https://github.com/');
    const data = result.data;
    if (!data) return card;
    card.append(period(data), heatmap(data.days, 'GitHub contributions', 'contribution', 'activity-green'));
    card.append(metricList([
      ['Current streak', data.current, daysUnit(data.current), 'Within the past 365 days'],
      ['Public repositories', data.repositories],
    ], 'activity-inline-metrics'), updateNote(result));
    return card;
  }

  function difficultyBreakdown(entries) {
    const difficulty = element('div', 'activity-difficulty');
    for (const entry of entries) {
      if (!Number.isFinite(entry.solved)) continue;
      const label = element('div', 'activity-difficulty-label');
      label.append(element('span', '', entry.label), element('span', 'activity-meta',
        number.format(entry.solved) + (entry.available > 0 ? ' / ' + number.format(entry.available) : '')));
      difficulty.append(label);
      if (entry.available > 0) {
        const progress = element('progress', 'activity-progress');
        progress.max = entry.available;
        progress.value = entry.solved;
        progress.setAttribute('aria-label', entry.label + ' problems solved');
        difficulty.append(progress);
      }
    }
    return difficulty;
  }

  function leetcodeCard(result) {
    const card = panel('LeetCode', result, 'https://leetcode.com/u/');
    const data = result.data;
    if (!data) return card;
    const body = element('div', 'activity-leetcode');
    const calendar = element('div');
    calendar.append(period(data), data.days
      ? heatmap(data.days, 'LeetCode submissions', 'submission', 'activity-amber')
      : element('p', 'activity-meta', 'Submission history is temporarily unavailable.'));
    const difficulty = difficultyBreakdown(data.difficulty);
    body.append(calendar);
    if (difficulty.children.length) body.append(difficulty);
    const metrics = metricList([
      ['Contest rating', data.rating],
      ['Global contest ranking', data.topPercentage, '%', 'Top share of ranked users'],
      ['Contests attended', data.attended],
      ['Active days · 365 days', data.activity?.active],
      ['Longest submission streak · 365 days', data.activity?.longest, daysUnit(data.activity?.longest)],
    ], 'activity-inline-metrics');
    card.append(body);
    if (metrics.children.length) card.append(metrics);
    card.append(updateNote(result));
    return card;
  }

  async function load() {
    status.textContent = 'Loading developer activity.';
    try {
      const response = await fetch(dashboard.dataset.activityEndpoint, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok && response.status !== 503) throw new Error('Activity unavailable');
      const { github, leetcode } = await response.json();
      const data = github.data;
      const metrics = metricList([
        ['GitHub contributions', data?.total, '', 'Past 365 days'],
        ['Merged pull requests', data?.merged, '', 'Public · past 365 days'],
        ['Longest GitHub streak', data?.longest, daysUnit(data?.longest), 'Past 365 days'],
        ['LeetCode problems solved', leetcode.data?.solved, '', 'All time'],
      ], 'activity-metrics');
      const cards = [githubCard(github)];
      if (leetcode.status !== 'disabled') cards.push(leetcodeCard(leetcode));
      if (metrics.children.length) cards.unshift(metrics);
      content.replaceChildren(...cards);
      window.portfolioMotion?.count(metrics);
      status.textContent = data || leetcode.data ? 'Developer activity loaded.' : 'Developer activity is temporarily unavailable.';
    } catch {
      content.replaceChildren(element('p', 'activity-panel activity-meta', 'Developer activity is temporarily unavailable.'));
      status.textContent = 'Developer activity is temporarily unavailable.';
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  load();
})();
