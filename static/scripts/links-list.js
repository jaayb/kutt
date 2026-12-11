(() => {
  const page = document.querySelector(".links-page");
  const folder = document.getElementById("links-folder-filter");
  const folderMenu = document.getElementById("links-folder-menu");
  const folderSearch = folderMenu.querySelector("[data-folder-search]");
  const choices = [...folderMenu.querySelectorAll("[data-folder-choice]")];

  function updateFolder() {
    page.querySelector("[data-current-folder]").textContent = folder.selectedOptions[0]?.textContent || "All folders";
    for (const button of choices) button.setAttribute("aria-pressed", button.dataset.folderChoice === folder.value);
  }

  folderSearch.addEventListener("input", () => {
    const search = folderSearch.value.trim().toLowerCase();
    for (const button of choices) button.hidden = !button.textContent.toLowerCase().includes(search);
    folderMenu.querySelector("[data-no-folders]").hidden = choices.some(button => !button.hidden);
  });
  folderMenu.addEventListener("click", event => {
    const button = event.target.closest("[data-folder-choice]");
    if (!button) return;
    if (folder.value !== button.dataset.folderChoice) {
      folder.value = button.dataset.folderChoice;
      folder.dispatchEvent(new Event("change", { bubbles: true }));
      updateFolder();
    }
    folderMenu.hidePopover();
  });
  updateFolder();
})();
