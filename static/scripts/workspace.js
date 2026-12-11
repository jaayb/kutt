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
