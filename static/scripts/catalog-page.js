const catalogPage = document.querySelector(".catalog-page");
const catalogSearch = catalogPage.querySelector("#catalog-search");
const catalogEntries = [...catalogPage.querySelectorAll("[data-catalog-entry]")];
const pageSize = 12;
let pageIndex = 0;

function renderCatalogPage() {
  const term = catalogSearch.value.trim().toLowerCase();
  const matches = catalogEntries.filter(entry => entry.dataset.catalogEntry.toLowerCase().includes(term));
  const offset = pageIndex * pageSize;
  const shown = new Set(matches.slice(offset, offset + pageSize));
  for (const entry of catalogEntries) entry.hidden = !shown.has(entry);
  const list = catalogPage.querySelector(".catalog-table-wrap, .catalog-folders");
  if (list) list.hidden = !shown.size;
  catalogPage.querySelector("[data-catalog-no-matches]").hidden = !catalogEntries.length || !!shown.size;
  catalogPage.querySelector(".catalog-pagination").hidden = !shown.size;
  catalogPage.querySelector("[data-catalog-count]").textContent = shown.size
    ? `Showing ${offset + 1}–${offset + shown.size} of ${matches.length}` : "";
  catalogPage.querySelector("[data-catalog-previous]").disabled = pageIndex === 0;
  catalogPage.querySelector("[data-catalog-next]").disabled = offset + pageSize >= matches.length;
}

catalogSearch.addEventListener("input", () => {
  pageIndex = 0;
  renderCatalogPage();
});
catalogPage.querySelector("[data-catalog-previous]").addEventListener("click", () => {
  pageIndex--;
  renderCatalogPage();
});
catalogPage.querySelector("[data-catalog-next]").addEventListener("click", () => {
  pageIndex++;
  renderCatalogPage();
});

catalogPage.addEventListener("click", event => {
  const open = event.target.closest("[data-catalog-open]");
  if (open) document.getElementById(open.dataset.catalogOpen).showModal();
  const close = event.target.closest("[data-catalog-close]");
  if (close) close.closest("dialog").close();
});

for (const dialog of catalogPage.querySelectorAll("dialog")) {
  dialog.addEventListener("close", () => {
    dialog.querySelector("form").reset();
    dialog.querySelector("[data-catalog-error]").replaceChildren();
  });
}

if (location.hash === "#conversion-setup") {
  const setup = document.getElementById("conversion-setup");
  if (setup) {
    setup.hidden = false;
    setup.open = true;
    setup.scrollIntoView();
  }
}
renderCatalogPage();

if (new URLSearchParams(location.search).get("create") === "1") {
  document.getElementById("catalog-create").showModal();
}
