function initializeDashboardTabs(root) {
  for (const card of root.querySelectorAll("[data-dashboard-tabs]:not(.has-tabs)")) {
    const list = card.querySelector("[data-dashboard-tablist]");
    const tabs = [...list.querySelectorAll("button")];
    const panels = [...card.querySelectorAll("[data-dashboard-panel]")];

    function select(index) {
      tabs.forEach((tab, position) => {
        tab.setAttribute("aria-selected", position === index);
        tab.tabIndex = position === index ? 0 : -1;
        panels[position].hidden = position !== index;
      });
    }

    list.setAttribute("role", "tablist");
    list.setAttribute("aria-labelledby", card.getAttribute("aria-labelledby"));
    tabs.forEach((tab, index) => {
      tab.setAttribute("role", "tab");
      panels[index].setAttribute("role", "tabpanel");
      panels[index].setAttribute("aria-labelledby", tab.id);
      panels[index].tabIndex = 0;
      tab.addEventListener("click", () => select(index));
      tab.addEventListener("keydown", event => {
        const next = {
          ArrowRight: (index + 1) % tabs.length,
          ArrowLeft: (index + tabs.length - 1) % tabs.length,
          Home: 0,
          End: tabs.length - 1
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select(next);
        tabs[next].focus();
      });
    });

    select(0);
    card.classList.add("has-tabs");
    list.hidden = false;
  }
}

initializeDashboardTabs(document);
document.addEventListener("htmx:afterSwap", event => initializeDashboardTabs(event.detail.target));
