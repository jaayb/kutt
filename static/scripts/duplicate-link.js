const duplicateDialog = document.getElementById("duplicate-link-dialog");
const duplicateForm = document.getElementById("duplicate-link-form");
const duplicateResult = duplicateDialog.querySelector(".duplicate-result");
const duplicateError = duplicateDialog.querySelector(".duplicate-error");
const duplicateSubmit = duplicateForm.querySelector("button[type=submit]");

document.getElementById("main-table-wrapper").addEventListener("click", event => {
  const button = event.target.closest("[data-duplicate-link]");
  if (!button) return;

  duplicateForm.reset();
  duplicateForm.elements.target.value = button.dataset.target;
  duplicateForm.elements.description.value = JSON.parse(button.dataset.description || "null") ?? "";
  duplicateForm.elements.domain.value = button.dataset.domain || "";
  const needsPassword = button.dataset.protected === "true";
  const password = duplicateForm.elements.password;
  password.disabled = !needsPassword;
  password.required = needsPassword;
  password.closest("label").hidden = !needsPassword;
  duplicateForm.hidden = false;
  duplicateError.hidden = true;
  duplicateResult.hidden = true;
  duplicateDialog.showModal();
});

duplicateDialog.addEventListener("click", event => {
  if (event.target.closest("[data-close-duplicate]") && !duplicateSubmit.disabled) duplicateDialog.close();
});
duplicateDialog.addEventListener("cancel", event => {
  if (duplicateSubmit.disabled) event.preventDefault();
});

duplicateForm.addEventListener("submit", async event => {
  event.preventDefault();
  duplicateError.hidden = true;
  duplicateSubmit.disabled = true;
  const payload = Object.fromEntries([...new FormData(duplicateForm)].filter(([, value]) => value !== ""));
  try {
    const response = await fetch("/api/v2/links", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Kutt couldn't create the duplicate.");

    duplicateForm.reset();
    duplicateForm.hidden = true;
    const link = duplicateResult.querySelector("a");
    link.href = result.link;
    link.textContent = result.link;
    duplicateResult.hidden = false;
    duplicateResult.querySelector("button").focus();
    htmx.trigger("body", "reloadMainTable");
  } catch (error) {
    duplicateError.textContent = error.message || "Kutt couldn't create the duplicate.";
    duplicateError.hidden = false;
  } finally {
    duplicateSubmit.disabled = false;
  }
});
