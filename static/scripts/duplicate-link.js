const linksPage = document.querySelector(".links-page");

function setCopyPassword(form, needsPassword) {
  form.elements.password.required = needsPassword;
  form.querySelector("#duplicate-password-hint").hidden = !needsPassword;
  if (needsPassword) form.querySelector("#creator-password").open = true;
}

linksPage.addEventListener("click", event => {
  const duplicate = event.target.closest("[data-duplicate-link]");
  const cancel = event.target.closest("[data-cancel-duplicate]");
  if (!duplicate && !cancel) return;

  const form = document.getElementById("shortener-form");
  const source = form.elements.duplicate_link_source;
  const status = form.querySelector(".duplicate-status");
  const advanced = form.querySelector("#advanced-options");
  const fields = form.elements;

  if (duplicate) {
    fields.target.value = duplicate.dataset.target;
    fields.description.value = JSON.parse(duplicate.dataset.description || "null") ?? "";
    const domain = duplicate.dataset.domain || "";
    if ([...fields.domain.options].some(option => option.value === domain)) fields.domain.value = domain;
    fields.customurl.value = "";
    fields.password.value = "";
    fields.expire_in.value = "";
    fields.show_advanced.checked = true;
    advanced.classList.remove("hidden");
    setCopyPassword(form, duplicate.dataset.protected === "true");
    source.value = duplicate.dataset.duplicateLink;
    status.hidden = false;
  } else {
    form.reset();
    source.value = "";
    status.hidden = true;
    setCopyPassword(form, false);
    advanced.classList.toggle("hidden", !fields.show_advanced.checked);
  }

  fields.domain.dispatchEvent(new Event("change"));
  const dialog = form.closest("dialog");
  if (dialog && !dialog.open) dialog.showModal();
  if (duplicate) form.dispatchEvent(new Event("creator:suggest-slug", { bubbles: true }));
  form.scrollIntoView({ block: "nearest" });
  fields.target.focus({ preventScroll: true });
});
