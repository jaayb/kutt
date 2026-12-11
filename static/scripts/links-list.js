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
  page.addEventListener("click", event => {
    const action = event.target.closest(".link-actions-menu :is(a, button)");
    if (action) action.closest("[popover]").hidePopover();
  });

  function position(popover) {
    const trigger = page.querySelector(`[popovertarget="${CSS.escape(popover.id)}"]`);
    if (!trigger) return;
    const anchor = trigger.getBoundingClientRect();
    const panel = popover.getBoundingClientRect();
    const margin = 8;
    const horizontal = popover === folderMenu ? anchor.left : anchor.right - panel.width;
    popover.style.left = Math.max(margin, Math.min(horizontal, innerWidth - panel.width - margin)) + "px";
    const above = anchor.top - panel.height - margin;
    const below = anchor.bottom + margin;
    popover.style.top = (below + panel.height > innerHeight && above >= margin ? above
      : Math.max(margin, Math.min(below, innerHeight - panel.height - margin))) + "px";
  }
  page.addEventListener("toggle", event => {
    if (event.newState === "open" && event.target.matches("[data-links-popover]")) position(event.target);
  }, true);
  function reposition() {
    const open = page.querySelector("[data-links-popover]:popover-open");
    if (open) position(open);
  }
  window.addEventListener("resize", reposition);
  window.addEventListener("scroll", reposition, { capture: true, passive: true });
  updateFolder();
})();
