(() => {
  const form = document.querySelector("#link-csv-import");
  if (!form) return;
  const file = form.querySelector("#link-import-file");
  const status = form.querySelector("#link-import-status");
  const list = form.querySelector("#link-import-results");
  const previewButton = form.querySelector('[value="preview"]');
  const importButton = form.querySelector('[value="import"]');
  let previewed = false;

  file.addEventListener("change", () => {
    previewed = false;
    importButton.disabled = true;
    status.textContent = "";
    list.replaceChildren();
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const dryRun = event.submitter?.value !== "import";
    const selected = file.files[0];
    if (!selected || (!dryRun && !previewed)) return;
    if (selected.size > 64 * 1024) {
      status.textContent = "Choose a CSV file under 64 KiB.";
      return;
    }

    previewed = false;
    file.disabled = previewButton.disabled = importButton.disabled = true;
    list.replaceChildren();
    status.textContent = dryRun ? "Checking the file…" : "Importing links…";
    try {
      const response = await fetch("/api/v2/links/import", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ csv: await selected.text(), dryRun })
      });
      const output = await response.json();
      if (!response.ok) throw new Error(output.error || "Import failed.");

      const completed = output.results.filter(row => row.status === (dryRun ? "ready" : "imported")).length;
      status.textContent = dryRun
        ? `${completed} ready; ${output.results.length - completed} will be skipped.`
        : `${completed} imported; ${output.results.length - completed} skipped.`;
      previewed = dryRun && completed > 0;
      for (const row of output.results) {
        const item = document.createElement("li");
        const detail = row.message || row.status.replaceAll("_", " ");
        item.textContent = `Row ${row.row}${row.shortUrl ? " · " + row.shortUrl : ""}: ${detail}${row.destination ? " → " + row.destination : ""}`;
        list.append(item);
      }
      if (!dryRun && completed) htmx.trigger("body", "reloadMainTable");
    } catch (error) {
      status.textContent = error.message;
    } finally {
      file.disabled = previewButton.disabled = false;
      importButton.disabled = !previewed;
    }
  });
})();
