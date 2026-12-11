(() => {
  const editors = new WeakMap();
  let refreshId = 0;

  function splitTags(value) {
    return value.split(/[,;]/).map(tag => tag.trim().toLowerCase()).filter(Boolean);
  }

  function initialize(editor) {
    const existing = editors.get(editor);
    if (existing) return existing;

    const value = editor.querySelector("[data-tag-value]");
    const entry = editor.querySelector("[data-tag-entry]");
    const menu = editor.querySelector("[data-tag-popover]");
    const trigger = editor.querySelector("[data-tag-trigger]");
    const pills = editor.querySelector("[data-tag-pills]");
    const picker = editor.querySelector("[data-tag-picker]");
    const suggestions = editor.querySelector("[data-tag-suggestions]");
    const error = editor.querySelector("[data-tag-error]");
    const placeholder = editor.querySelector("[data-tag-placeholder]");
    const tagIcon = editor.querySelector("[data-tag-icon]");
    const available = new Map([...picker.options].map(option => [option.value, option.dataset.color]));
    const initialTags = [...new Set(splitTags(value.value))];
    let tags = initialTags;

    function render() {
      value.value = tags.join(", ");
      pills.replaceChildren();
      if (placeholder) placeholder.hidden = tags.length > 0;
      for (const tag of tags) {
        const pill = document.createElement("span");
        pill.className = "tag-token";
        if (menu) {
          pill.dataset.tagColor = available.get(tag) || "gray";
          pill.textContent = tag;
          pills.append(pill);
          continue;
        }
        pill.setAttribute("role", "listitem");
        const text = document.createElement("span");
        text.textContent = tag;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.setAttribute("aria-label", "Remove tag " + tag);
        remove.textContent = "×";
        remove.addEventListener("click", () => {
          tags = tags.filter(item => item !== tag);
          error.hidden = true;
          render();
          (trigger || entry).focus();
        });
        pill.append(text, remove);
        pills.append(pill);
      }

      if (!suggestions.hidden) renderSuggestions();
    }

    function renderSuggestions() {
      const term = entry.value.trim().toLowerCase();
      const buttons = [];
      function option(label, name, toggle) {
        const button = document.createElement("button");
        button.type = "button";
        if (menu && toggle) {
          const selected = tags.includes(name);
          button.setAttribute("aria-pressed", selected);
          const check = document.createElement("span");
          check.className = "tag-choice-check";
          check.setAttribute("aria-hidden", "true");
          check.textContent = selected ? "✓" : "";
          const icon = tagIcon.content.firstElementChild.cloneNode(true);
          icon.dataset.tagColor = available.get(name) || "gray";
          button.append(check, icon);
        }
        const nameLabel = document.createElement("span");
        nameLabel.textContent = label;
        button.append(nameLabel);
        button.addEventListener("click", () => {
          if (menu && tags.includes(name)) {
            tags = tags.filter(item => item !== name);
            error.hidden = true;
            render();
          } else if (!add(name)) return;
          entry.value = "";
          entry.focus();
          if (menu) showSuggestions();
          else suggestions.hidden = true;
        });
        buttons.push(button);
      }
      const names = new Set(menu ? [...available.keys(), ...tags] : available.keys());
      for (const name of names) {
        if ((menu || !tags.includes(name)) && name.includes(term)) option(name, name, true);
      }
      if (term && !names.has(term) && !tags.includes(term) && term.length <= 48 && !/[,;]/.test(term)) {
        option(`Add “${term}”`, term, false);
      }
      if (!buttons.length) {
        const empty = document.createElement("p");
        empty.textContent = term ? "No matching tags" : "No more saved tags";
        suggestions.replaceChildren(empty);
      } else {
        suggestions.replaceChildren(...buttons);
      }
    }

    function add(valueToAdd) {
      const next = [...new Set([...tags, ...splitTags(valueToAdd)])];
      if (next.length > 20 || next.some(tag => tag.length > 48 || /[\u0000-\u001f]/.test(tag))) {
        error.textContent = "Use up to 20 tags of 48 characters each.";
        error.hidden = false;
        return false;
      }

      tags = next;
      error.hidden = true;
      render();
      return true;
    }

    function commit() {
      if (!add(entry.value)) return false;
      entry.value = "";
      if (!suggestions.hidden) renderSuggestions();
      return true;
    }

    function showSuggestions() {
      suggestions.hidden = false;
      renderSuggestions();
      if (menu?.matches(":popover-open")) positionWorkspacePopover(menu);
    }

    menu?.addEventListener("toggle", event => {
      if (event.newState === "open") {
        showSuggestions();
        entry.focus();
      } else {
        entry.value = "";
        error.hidden = true;
      }
    });

    editor.addEventListener("keydown", event => {
      if (event.isComposing) return;
      if (event.key === "Escape" && menu?.matches(":popover-open")) {
        event.preventDefault();
        event.stopPropagation();
        menu.hidePopover();
        trigger.focus();
      } else if (event.key === "Escape" && !menu && !suggestions.hidden) {
        event.preventDefault();
        event.stopPropagation();
        entry.focus();
        suggestions.hidden = true;
      }
      if (["ArrowDown", "ArrowUp"].includes(event.key) && !suggestions.hidden &&
          (event.target === entry || suggestions.contains(event.target))) {
        const options = [...suggestions.querySelectorAll("button")];
        if (!options.length) return;
        event.preventDefault();
        const index = options.indexOf(event.target);
        if (event.key === "ArrowDown") options[index + 1]?.focus();
        else if (index <= 0) entry.focus();
        else options[index - 1].focus();
      }
    });
    editor.addEventListener("focusout", event => {
      if (!menu && !editor.contains(event.relatedTarget)) suggestions.hidden = true;
    });
    entry.addEventListener("focus", showSuggestions);
    entry.addEventListener("click", showSuggestions);
    entry.addEventListener("keydown", event => {
      if (event.isComposing || !["Enter", ",", ";"].includes(event.key)) return;
      if (event.key === "Enter" && !entry.value.trim()) return;
      event.preventDefault();
      if (commit()) showSuggestions();
    });
    entry.addEventListener("input", event => {
      if (event.isComposing) return;
      if (/[;,]/.test(entry.value)) commit();
      else error.hidden = true;
      showSuggestions();
    });

    value.type = "hidden";
    editor.querySelector("[data-tag-label]").htmlFor = (trigger || entry).id;
    editor.querySelector("[data-tag-controls]").hidden = false;
    const state = {
      commit: menu ? () => true : commit,
      focus: () => (trigger || entry).focus(),
      refresh(options) {
        available.clear();
        for (const { name, color } of options) available.set(name, color);
        render();
      },
      reset() {
        tags = initialTags;
        entry.value = "";
        suggestions.hidden = true;
        if (menu?.matches(":popover-open")) menu.hidePopover();
        error.hidden = true;
        render();
      }
    };
    editors.set(editor, state);
    render();
    return state;
  }

  function initializeAll() {
    document.querySelectorAll("[data-tag-editor]").forEach(initialize);
  }

  async function refresh() {
    const current = ++refreshId;
    try {
      const response = await fetch("/api/v2/links/tags", { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const { tags, tagOptions = tags.map(name => ({ name })) } = await response.json();
      if (current !== refreshId) return;
      document.querySelectorAll("[data-tag-editor]").forEach(editor => initialize(editor).refresh(tagOptions));
      const filter = document.getElementById("links-tag-filter");
      if (filter) {
        const selected = filter.value;
        filter.replaceChildren(new Option("All tags", ""));
        for (const name of tags) filter.add(new Option(name, name));
        if (tags.includes(selected)) filter.value = selected;
      }
    } catch {
      // Previously loaded tags are still available when the refresh fails.
    }
  }

  document.addEventListener("submit", event => {
    for (const editor of event.target.querySelectorAll("[data-tag-editor]")) {
      const state = initialize(editor);
      if (state.commit()) continue;
      event.preventDefault();
      event.stopPropagation();
      state.focus();
      break;
    }
  }, true);
  document.addEventListener("reset", event => {
    const target = event.target;
    queueMicrotask(() => target.querySelectorAll("[data-tag-editor]").forEach(editor => initialize(editor).reset()));
  });
  document.body.addEventListener("htmx:afterSettle", initializeAll);
  document.body.addEventListener("reloadMainTable", refresh);
  document.body.addEventListener("refreshTagCatalog", refresh);
  initializeAll();
})();
