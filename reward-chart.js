/* Dependency-free plot of saved, completed training-game rewards. */
(() => {
  const format = value => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(Math.abs(value) < 0.005 ? 0 : value);

  class RewardChart {
    constructor(container) {
      this.container = container;
      this.rows = [];
      this.signature = null;
      this.width = 0;
      container.innerHTML = `
        <p class="reward-chart-empty">Complete a training game to see its reward here.</p>
        <svg class="reward-chart-svg" role="img" aria-label="Game rewards plotted against games played" hidden></svg>
        <p class="reward-chart-readout" aria-live="polite"></p>
        <details class="reward-chart-data" hidden><summary>View reward data</summary><div class="reward-table-scroll"><table><caption class="visually-hidden">Saved rewards for completed training games</caption><thead><tr><th scope="col">Game</th><th scope="col">Total reward</th></tr></thead><tbody></tbody></table></div></details>`;
      this.svg = container.querySelector('svg');
      this.readout = container.querySelector('.reward-chart-readout');
      this.empty = container.querySelector('.reward-chart-empty');
      this.details = container.querySelector('details');
      this.table = container.querySelector('tbody');
      this.observer = new ResizeObserver(entries => {
        const width = Math.round(entries[0].contentRect.width);
        if (width > 0 && width !== this.width) { this.width = width; this.draw(); }
      });
      this.observer.observe(this.svg);
    }

    update(recent) {
      const rows = recent.filter(row => Number.isSafeInteger(row.episode) && row.episode >= 1 && Number.isFinite(row.reward))
        .map(({ episode, reward }) => ({ episode, reward })).sort((a, b) => a.episode - b.episode).slice(-100);
      const signature = JSON.stringify(rows);
      // Training also updates the interface between moves; redraw only on new data.
      if (signature === this.signature) return;
      this.signature = signature;
      this.rows = rows;
      this.empty.hidden = rows.length > 0;
      this.svg.toggleAttribute('hidden', !rows.length);
      this.details.hidden = !rows.length;
      this.table.replaceChildren();
      for (const row of rows) {
        const tr = document.createElement('tr');
        for (const value of [row.episode, row.reward]) {
          const cell = document.createElement('td'); cell.textContent = format(value); tr.append(cell);
        }
        this.table.append(tr);
      }
      this.draw();
    }

    draw() {
      if (!this.rows.length) { this.svg.replaceChildren(); this.readout.textContent = 'Completed training games · up to the latest 100'; return; }
      const width = Math.max(240, this.width || Math.round(this.svg.getBoundingClientRect().width) || 600), height = 240;
      const left = 62, right = width - 16, top = 18, bottom = height - 48;
      const first = this.rows[0].episode, last = this.rows.at(-1).episode;
      const xMin = first === last ? Math.max(0, first - 1) : first, xMax = first === last ? last + 1 : last;
      const values = this.rows.map(row => row.reward);
      const low = Math.min(0, ...values), high = Math.max(0, ...values);
      const range = high - low || 2;
      const rawStep = range / 4, magnitude = 10 ** Math.floor(Math.log10(rawStep));
      const unit = rawStep / magnitude;
      const step = (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * magnitude;
      let yMin = Math.floor(low / step) * step, yMax = Math.ceil(high / step) * step;
      if (yMin === yMax) { yMin = -1; yMax = 1; }
      const x = episode => left + (episode - xMin) / (xMax - xMin) * (right - left);
      const y = reward => bottom - (reward - yMin) / (yMax - yMin) * (bottom - top);
      const ns = 'http://www.w3.org/2000/svg';
      const add = (tag, attributes, text) => {
        const node = document.createElementNS(ns, tag);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        if (text !== undefined) node.textContent = text;
        this.svg.append(node); return node;
      };
      this.svg.replaceChildren();
      this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      this.svg.setAttribute('aria-label', `${this.rows.length} completed training ${this.rows.length === 1 ? 'game' : 'games'}. Games played on the horizontal axis, total reward on the vertical axis. Game ${first} to ${last}; rewards ${format(Math.min(...values))} to ${format(Math.max(...values))}. Values are also available in View reward data.`);
      add('title', {}, 'Game rewards vs games played');
      const tickCount = Math.round((yMax - yMin) / step);
      for (let i = 0; i <= Math.min(tickCount, 10); i++) {
        const tick = yMin + i * step;
        add('line', { x1: left, x2: right, y1: y(tick), y2: y(tick), class: Math.abs(tick) < step / 100 ? 'reward-zero' : 'reward-grid' });
        add('text', { x: left - 9, y: y(tick) + 4, 'text-anchor': 'end', class: 'reward-tick' }, format(tick));
      }
      const xTicks = first === last ? [first] : Array.from({ length: width < 400 ? 3 : 5 }, (_, i) => i);
      // Use actual game numbers, including checkpoints that start after game 1.
      const episodes = first === last ? xTicks : xTicks.map((_, i) => Math.round(first + (last - first) * i / (xTicks.length - 1)));
      for (const tick of new Set(episodes)) add('text', { x: x(tick), y: bottom + 22, 'text-anchor': 'middle', class: 'reward-tick' }, format(tick));
      add('text', { x: (left + right) / 2, y: height - 5, 'text-anchor': 'middle', class: 'reward-axis-title' }, 'Games played');
      add('text', { x: 14, y: (top + bottom) / 2, transform: `rotate(-90 14 ${(top + bottom) / 2})`, 'text-anchor': 'middle', class: 'reward-axis-title' }, 'Total reward');
      const points = this.rows.map(row => ({ ...row, x: x(row.episode), y: y(row.reward) }));
      add('path', { d: points.map((point, i) => `${i ? 'L' : 'M'}${point.x},${point.y}`).join(' '), class: 'reward-line', fill: 'none' });
      const guide = add('line', { x1: points.at(-1).x, x2: points.at(-1).x, y1: top, y2: bottom, class: 'reward-guide' });
      const highlight = point => {
        guide.setAttribute('x1', point.x); guide.setAttribute('x2', point.x);
        this.readout.textContent = `Game ${format(point.episode)} · total reward ${format(point.reward)}`;
      };
      for (const point of points) {
        const dot = add('circle', { cx: point.x, cy: point.y, r: this.rows.length > 40 ? 2 : 3.5, tabindex: 0, class: 'reward-point', 'aria-label': `Game ${point.episode}, total reward ${format(point.reward)}` });
        const title = document.createElementNS(ns, 'title'); title.textContent = `Game ${point.episode}: ${format(point.reward)}`; dot.append(title);
        for (const event of ['mouseenter','focus','click']) dot.addEventListener(event, () => highlight(point));
      }
      highlight(points.at(-1));
    }

    destroy() { this.observer.disconnect(); }
  }
  globalThis.RewardChart = RewardChart;
})();
