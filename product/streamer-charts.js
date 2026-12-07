'use strict';

(() => {
  const currencyTicks = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2
  });
  const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
  const typeface = '11px Arial, sans-serif';
  const timeSteps = [1, 2, 5, 10, 15, 20, 30, 60, 90, 120, 180, 240, 360, 720, 1440, 2880, 4320];

  function chartScale(points, duration) {
    const maximum = Math.max(0, ...points.map(point => point.value));
    if (!maximum) return { maximum: 0, ticks: [0] };
    const unit = duration ? 60_000 : 1;
    const rough = Math.max(1, maximum / (4 * unit));
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const multiple = [1, 2, 2.5, 5, 10].find(step => step * magnitude >= rough);
    const labelStep = duration ? timeSteps.find(value => value >= rough) : null;
    const step = (labelStep ?? Math.ceil(multiple * magnitude)) * unit;
    const count = Math.max(2, Math.ceil(maximum / step));
    return { maximum: count * step, ticks: Array.from({ length: count + 1 }, (_, index) => index * step) };
  }

  for (const chart of document.querySelectorAll('[data-stream-chart]')) {
    const canvas = chart.querySelector('canvas');
    const context = canvas.getContext('2d');
    if (!context) continue;
    const points = JSON.parse(chart.dataset.chartPoints);
    const duration = chart.dataset.streamChart === 'duration';
    const color = duration ? '#63c9f0' : '#8bd9bd';
    const scale = chartScale(points, duration);
    const tooltip = chart.querySelector('output');
    const tooltipLabel = tooltip.querySelector('b');
    const tooltipValue = tooltip.querySelector('span');
    const live = chart.querySelector('[data-chart-live]');
    let current = -1;
    let left = 0;
    let cell = 0;

    function label(value) {
      if (!duration) return currencyTicks.format(value / 100);
      const minutes = value / 60_000;
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      if (!hours) return number.format(minutes) + 'm';
      return hours + 'h' + (rest ? ' ' + rest + 'm' : '');
    }

    function draw() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const pixelRatio = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.font = typeface;
      const top = 12;
      const bottom = height - 29;
      left = Math.ceil(Math.max(...scale.ticks.map(tick => context.measureText(label(tick)).width))) + 13;
      const right = width - 9;
      cell = (right - left) / points.length;
      if (cell <= 0) return;
      const y = value => bottom - value / (scale.maximum || 1) * (bottom - top);
      const x = index => left + (index + .5) * cell;

      context.textAlign = 'right';
      context.textBaseline = 'middle';
      for (const tick of scale.ticks) {
        const row = y(tick);
        context.strokeStyle = tick === 0 ? '#3b5266' : '#25394b';
        context.beginPath();
        context.moveTo(left, row + .5);
        context.lineTo(right, row + .5);
        context.stroke();
        context.fillStyle = '#9fb4c8';
        context.fillText(label(tick), left - 8, row);
      }

      context.textAlign = 'center';
      context.textBaseline = 'top';
      const capacity = Math.max(2, Math.min(points.length, Math.floor((right - left) / 61)));
      for (let slot = 0; slot < capacity; slot++) {
        const index = Math.round(slot * (points.length - 1) / (capacity - 1));
        context.fillText(points[index].tick, Math.max(left + 18, Math.min(right - 18, x(index))), bottom + 10);
      }

      function trace() {
        for (const [index, point] of points.entries()) {
          if (index === 0) context.moveTo(x(index), y(point.value));
          else context.lineTo(x(index), y(point.value));
        }
      }
      if (scale.maximum && duration) {
        const fill = context.createLinearGradient(0, top, 0, bottom);
        fill.addColorStop(0, '#46b7ea56');
        fill.addColorStop(1, '#3ba4d200');
        context.beginPath();
        trace();
        context.lineTo(x(points.length - 1), bottom);
        context.lineTo(x(0), bottom);
        context.closePath();
        context.fillStyle = fill;
        context.fill();
        context.beginPath();
        trace();
        context.strokeStyle = color;
        context.lineWidth = 2;
        context.lineJoin = 'round';
        context.stroke();
        context.lineWidth = 1;
      } else if (scale.maximum) {
        const barWidth = Math.min(25, cell * .57);
        const fill = context.createLinearGradient(0, top, 0, bottom);
        fill.addColorStop(0, color);
        fill.addColorStop(1, '#418c90');
        for (const [index, point] of points.entries()) {
          if (!point.value) continue;
          const barTop = y(point.value);
          context.fillStyle = index === current ? '#c3f3de' : fill;
          context.beginPath();
          context.roundRect(x(index) - barWidth / 2, barTop, barWidth, bottom - barTop, [3, 3, 0, 0]);
          context.fill();
        }
      }

      if (current >= 0) {
        const column = x(current);
        context.strokeStyle = '#93b1c6';
        context.setLineDash([3, 4]);
        context.beginPath();
        context.moveTo(column, top);
        context.lineTo(column, bottom);
        context.stroke();
        context.setLineDash([]);
        if (duration || !points[current].value) {
          context.beginPath();
          context.arc(column, y(points[current].value), 4, 0, Math.PI * 2);
          context.fillStyle = color;
          context.fill();
          context.strokeStyle = '#0e1925';
          context.stroke();
        }
      }
    }

    function show(index, announce = false) {
      if (index === current) return;
      current = index;
      tooltip.hidden = index < 0;
      if (index >= 0) {
        const point = points[index];
        tooltip.classList.toggle('td-chart-tooltip-left', index >= points.length / 2);
        tooltipLabel.textContent = point.display;
        tooltipValue.textContent = point.label;
        if (announce) live.textContent = point.label + ', ' + point.display;
      }
      draw();
    }

    function selectPointer(event) {
      const x = event.clientX - canvas.getBoundingClientRect().left;
      if (cell > 0) show(Math.max(0, Math.min(points.length - 1, Math.floor((x - left) / cell))));
    }

    canvas.addEventListener('pointermove', selectPointer);
    canvas.addEventListener('pointerdown', selectPointer);
    canvas.addEventListener('pointerleave', () => show(-1));
    canvas.addEventListener('blur', () => show(-1));
    canvas.addEventListener('keydown', event => {
      const index = current < 0 ? points.length - 1 : current;
      const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: points.length - 1, Escape: -1 };
      if (!Object.hasOwn(next, event.key)) return;
      event.preventDefault();
      show(event.key === 'Escape' ? -1 : Math.max(0, Math.min(next[event.key], points.length - 1)), true);
    });

    new ResizeObserver(draw).observe(canvas);
    draw();
  }
})();
