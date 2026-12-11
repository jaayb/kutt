document.addEventListener("change", event => {
  const input = event.target.closest("select[data-utm-preset]");
  if (!input?.value) return;
  const destination = input.form.elements.target;
  const status = input.parentElement.querySelector(".utm-preset-status");
  try {
    const url = new URL(destination.value);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    const preset = JSON.parse(input.value);
    for (const field of ["source", "medium", "campaign", "content", "term"]) {
      if (preset[field]) url.searchParams.set("utm_" + field, preset[field]);
    }
    destination.value = url.href;
    destination.dispatchEvent(new Event("input", { bubbles: true }));
    status.textContent = "UTM preset applied to the destination.";
  } catch {
    status.textContent = "Enter a full destination URL first.";
  }
  input.value = "";
});

const exportLinks = document.getElementById("export-links");
function updateExportUrl() {
  const filters = new URLSearchParams();
  for (const name of ["folder", "tag", "search"]) {
    const value = document.querySelector(".links-controls [name='" + name + "']")?.value;
    if (value) filters.set(name, value);
  }
  exportLinks.href = "/api/v2/links/export?" + filters;
}
if (exportLinks) {
  updateExportUrl();
  document.querySelector(".links-controls").addEventListener("change", updateExportUrl);
  document.querySelector(".links-controls").addEventListener("input", updateExportUrl);
}
