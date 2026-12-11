const workspace = document.querySelector(".workspace");
const sidebarToggle = workspace.querySelector(".workspace-toggle");
const compactScreen = window.matchMedia("(max-width: 720px)");
const sidebarPreference = "kutt.sidebar.collapsed";

try {
  workspace.classList.toggle("is-collapsed", localStorage.getItem(sidebarPreference) === "true");
} catch {
  // The toggle still works if browser storage is unavailable.
}

function updateSidebarToggle() {
  const mobile = compactScreen.matches;
  const expanded = mobile ? workspace.classList.contains("is-menu-open") : !workspace.classList.contains("is-collapsed");
  const label = mobile ? (expanded ? "Close menu" : "Open menu") : (expanded ? "Collapse sidebar" : "Expand sidebar");
  sidebarToggle.setAttribute("aria-expanded", expanded);
  sidebarToggle.setAttribute("aria-label", label);
  sidebarToggle.title = label;
}

sidebarToggle.addEventListener("click", () => {
  if (compactScreen.matches) {
    workspace.classList.toggle("is-menu-open");
  } else {
    const collapsed = workspace.classList.toggle("is-collapsed");
    try {
      localStorage.setItem(sidebarPreference, collapsed);
    } catch {
      // The current page still reflects the user's choice.
    }
  }
  updateSidebarToggle();
});
compactScreen.addEventListener("change", () => {
  workspace.classList.remove("is-menu-open");
  updateSidebarToggle();
});
updateSidebarToggle();

function updateNavigation() {
  const current = new URL(location.href);
  const linksPath = "/dashboard/links";
  let selected = current.pathname;
  if (selected === "/stats") {
    selected = current.searchParams.get("view") === "clicks" ? "/stats?view=clicks"
      : current.searchParams.has("id") ? linksPath : "/";
  }
  if (selected.startsWith("/link/edit/")) selected = current.searchParams.get("from") === "admin" ? "/admin" : linksPath;
  if (selected.startsWith("/link/duplicate/")) selected = linksPath;
  if (selected === "/manage/links") selected += "/tags";
  if (selected.startsWith("/admin/domains/") && selected !== "/admin/domains/new") selected = "/admin/domains";
  if (selected === linksPath && current.hash === "#csv-import") selected += current.hash;
  for (const link of workspace.querySelectorAll("#workspace-nav a")) {
    if (link.getAttribute("href") === selected) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (selected === linksPath + "#csv-import") {
    const importer = document.getElementById("csv-import");
    importer.open = true;
    requestAnimationFrame(() => importer.scrollIntoView({ block: "nearest" }));
  }
}
window.addEventListener("hashchange", () => {
  workspace.classList.remove("is-menu-open");
  updateSidebarToggle();
  updateNavigation();
});
updateNavigation();

const domainAddModal = document.getElementById("domain-add-modal");
if (domainAddModal) {
  workspace.addEventListener("click", event => {
    const open = event.target.closest("[data-open-domain]");
    if (open && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (!domainAddModal.open) domainAddModal.showModal();
    }
    if (event.target.closest("[data-close-domain]")) domainAddModal.close();
  });
  if (domainAddModal.hasAttribute("data-open-on-load")) domainAddModal.showModal();
  domainAddModal.addEventListener("close", () => {
    if (location.pathname === "/admin/domains/new") {
      history.replaceState(null, "", "/admin/domains");
      updateNavigation();
    }
  });
}

function positionWorkspacePopover(popover) {
  const trigger = workspace.querySelector(`[popovertarget="${CSS.escape(popover.id)}"]`);
  if (!trigger) return;
  const anchor = trigger.getBoundingClientRect();
  const margin = 8;
  if (popover.hasAttribute("data-match-trigger")) {
    popover.style.width = Math.min(anchor.width, innerWidth - 2 * margin) + "px";
    const available = Math.max(anchor.top, innerHeight - anchor.bottom) - 2 * margin;
    popover.style.maxHeight = Math.max(0, available) + "px";
  }
  const panel = popover.getBoundingClientRect();
  const horizontal = (popover.classList.contains("links-folder-menu") || popover.dataset.popoverAlign === "start") ? anchor.left : anchor.right - panel.width;
  popover.style.left = Math.max(margin, Math.min(horizontal, innerWidth - panel.width - margin)) + "px";
  const above = anchor.top - panel.height - margin;
  const below = anchor.bottom + margin;
  popover.style.top = (below + panel.height > innerHeight && above >= margin ? above
    : Math.max(margin, Math.min(below, innerHeight - panel.height - margin))) + "px";
}

workspace.addEventListener("toggle", event => {
  if (event.newState === "open" && event.target.matches("[data-workspace-popover]")) positionWorkspacePopover(event.target);
}, true);
workspace.addEventListener("click", event => {
  const action = event.target.closest(".link-actions-menu :is(a, button)");
  if (action) action.closest("[popover]:popover-open")?.hidePopover();
});
function repositionWorkspacePopover() {
  const open = workspace.querySelector("[data-workspace-popover]:popover-open");
  if (open) positionWorkspacePopover(open);
}
window.addEventListener("resize", repositionWorkspacePopover);
window.addEventListener("scroll", repositionWorkspacePopover, { capture: true, passive: true });

const rowDisplay = workspace.querySelector("[data-row-display]");
if (rowDisplay) {
  const key = "kutt.row-display." + rowDisplay.dataset.rowDisplay;
  let preferences = {};
  try {
    preferences = JSON.parse(localStorage.getItem(key) || "{}") || {};
  } catch {
    // Use the default field choices when browser storage is unavailable.
  }

  function applyRowDisplay() {
    for (const option of rowDisplay.querySelectorAll("[data-display-option]")) {
      if (typeof preferences[option.value] === "boolean") option.checked = preferences[option.value];
      for (const field of rowDisplay.querySelectorAll(`[data-display-field="${CSS.escape(option.value)}"]`)) {
        field.hidden = !option.checked;
      }
    }
  }

  rowDisplay.addEventListener("change", event => {
    if (!event.target.matches("[data-display-option]")) return;
    preferences = { ...preferences, [event.target.value]: event.target.checked };
    applyRowDisplay();
    try {
      localStorage.setItem(key, JSON.stringify(preferences));
    } catch {
      // The choices still apply to the current view.
    }
  });
  rowDisplay.addEventListener("htmx:afterSwap", applyRowDisplay);
  rowDisplay.addEventListener("htmx:oobAfterSwap", applyRowDisplay);
  applyRowDisplay();
}
