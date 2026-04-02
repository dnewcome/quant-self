function toLocalDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Renders a GitHub-style contribution heatmap into a container element.
// entriesByDay: { 'YYYY-MM-DD': count, ... }
export function renderHeatmap(container, entriesByDay) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Start from the Sunday 52 weeks ago
  const start = new Date(today);
  start.setDate(start.getDate() - 364);
  start.setDate(start.getDate() - start.getDay()); // back to Sunday

  const maxCount = Math.max(1, ...Object.values(entriesByDay));

  const grid = document.createElement('div');
  grid.className = 'heatmap-grid';

  // Day-of-week labels column
  const dayLabels = ['', 'Mon', '', 'Wed', '', 'Fri', ''];
  const labelCol = document.createElement('div');
  labelCol.className = 'heatmap-day-labels';
  dayLabels.forEach(label => {
    const el = document.createElement('span');
    el.textContent = label;
    labelCol.appendChild(el);
  });
  grid.appendChild(labelCol);

  const weeksContainer = document.createElement('div');
  weeksContainer.className = 'heatmap-weeks';

  let current = new Date(start);
  let monthLabels = [];

  while (current <= today) {
    const col = document.createElement('div');
    col.className = 'heatmap-week';

    // Track month label position for this week column
    if (current.getDate() <= 7) {
      monthLabels.push({ index: weeksContainer.children.length, label: current.toLocaleString('default', { month: 'short' }) });
    }

    for (let d = 0; d < 7; d++) {
      const cell = document.createElement('div');
      cell.className = 'heatmap-cell';

      if (current > today) {
        cell.classList.add('heatmap-cell--empty');
      } else {
        const key = toLocalDateStr(current);
        const count = entriesByDay[key] || 0;
        const level = count === 0 ? 0 : Math.ceil((count / maxCount) * 4);
        cell.dataset.level = level;
        cell.dataset.date = key;
        cell.title = `${key}: ${count} entr${count === 1 ? 'y' : 'ies'}`;
      }

      col.appendChild(cell);
      current.setDate(current.getDate() + 1);
    }

    weeksContainer.appendChild(col);
  }

  grid.appendChild(weeksContainer);

  // Month labels row (rendered above the grid via CSS)
  const monthRow = document.createElement('div');
  monthRow.className = 'heatmap-month-labels';
  monthLabels.forEach(({ index, label }) => {
    const el = document.createElement('span');
    el.textContent = label;
    el.style.gridColumn = index + 1;
    monthRow.appendChild(el);
  });

  container.innerHTML = '';
  container.appendChild(monthRow);
  container.appendChild(grid);
}
