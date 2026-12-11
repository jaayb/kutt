(() => {
  const canvas = document.getElementById("dashboard-visit-chart");
  if (!canvas) return;

  const intervals = JSON.parse(canvas.dataset.series);
  const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", timeZone: "UTC" });
  const countFormat = new Intl.NumberFormat("en-US");
  const tickFormat = new Intl.NumberFormat("en-US", { notation: "compact" });
  const countLabel = count => countFormat.format(count) + (count === 1 ? " visit" : " visits");
  const styles = getComputedStyle(canvas);
  const muted = styles.getPropertyValue("--workspace-muted").trim();
  const stroke = styles.getPropertyValue("--workspace-chart-stroke").trim();
  const rgb = styles.getPropertyValue("--workspace-chart-rgb").trim();
  const chart = new Chart(canvas, {
    type: "line",
    data: {
      labels: intervals.map(interval => interval.intervalLabel),
      datasets: [{
        data: intervals.map(interval => interval.total),
        borderColor: stroke,
        backgroundColor: `rgba(${rgb}, 0.14)`,
        borderWidth: 2,
        fill: "origin",
        pointRadius: intervals.length === 1 ? 4 : 0,
        pointHoverRadius: 4
      }]
    },
    options: {
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      layout: { padding: { top: 4, right: 6 } },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: items => items[0].label + " UTC",
            label: item => countLabel(item.parsed.y)
          }
        }
      },
      scales: {
        x: {
          offset: intervals.length === 1,
          grid: { display: false },
          afterBuildTicks(axis) {
            const last = axis.ticks.length - 1;
            if (last < 1) return;
            const segments = Math.min(last, 6, Math.max(1, Math.floor(axis.width / 80)));
            axis.ticks = Array.from({ length: segments + 1 }, (_, index) =>
              axis.ticks[Math.round(index * last / segments)]
            );
          },
          ticks: {
            color: muted,
            autoSkip: false,
            maxRotation: 0,
            callback(value) {
              if (value === 0) return canvas.dataset.startLabel;
              if (value === intervals.length - 1) return canvas.dataset.endLabel;
              return dateFormat.format(new Date(intervals[value].date));
            }
          }
        },
        y: {
          min: 0,
          max: Number(canvas.dataset.max),
          ticks: {
            color: muted,
            stepSize: Number(canvas.dataset.step),
            callback: value => tickFormat.format(value)
          }
        }
      }
    }
  });

  const reading = canvas.parentElement.querySelector(".chart-reading");
  let index;
  canvas.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const direction = event.key === "ArrowLeft" ? -1 : 1;
    if (index === undefined) index = direction === 1 ? 0 : intervals.length - 1;
    else index = Math.max(0, Math.min(intervals.length - 1, index + direction));

    const active = [{ datasetIndex: 0, index }];
    const point = chart.getDatasetMeta(0).data[index];
    chart.setActiveElements(active);
    chart.tooltip.setActiveElements(active, { x: point.x, y: point.y });
    chart.update("none");
    const { intervalLabel, total } = intervals[index];
    reading.textContent = intervalLabel + " UTC, " + countLabel(total);
  });
  canvas.addEventListener("blur", () => {
    index = undefined;
    chart.setActiveElements([]);
    chart.tooltip.setActiveElements([], { x: 0, y: 0 });
    chart.update("none");
    reading.textContent = "";
  });
})();
