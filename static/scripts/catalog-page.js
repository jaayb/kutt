const catalogSearch = document.getElementById("catalog-search");
const catalogEntries = [...document.querySelectorAll("[data-catalog-entry]")];
const catalogNoMatches = document.querySelector("[data-catalog-no-matches]");

catalogSearch.addEventListener("input", () => {
  const search = catalogSearch.value.trim().toLowerCase();
  for (const row of catalogEntries) {
    row.hidden = !row.dataset.catalogEntry.toLowerCase().includes(search);
  }
  catalogNoMatches.hidden = !catalogEntries.length || catalogEntries.some(row => !row.hidden);
});

if (location.hash === "#conversion-setup") document.getElementById("conversion-setup")?.setAttribute("open", "");
