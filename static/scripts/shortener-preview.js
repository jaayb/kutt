(() => {
  const formSelector = "#shortener-form, #link-edit-page-form";
  const previews = new WeakMap();
  const suggestions = new WeakSet();
  function webUrl(input) {
    const value = input.trim();
    if (!value) return;
    try {
      const url = new URL(/^(\w+:|\/\/)/.test(value) ? value : "http://" + value);
      if (/^https?:$/.test(url.protocol) && !url.username && !url.password &&
          !/\s/u.test(value) && url.hostname.includes(".")) {
        return url;
      }
    } catch {
      // The form can contain an incomplete URL while the user types.
    }
  }

  function setText(panel, attribute, value) {
    const element = panel.querySelector(attribute);
    element.textContent = value;
    element.hidden = !value;
  }

  function updateDestination(panel, destination) {
    const url = destination?.href;
    if (previews.get(panel)?.url === url) return;
    const previous = previews.get(panel);
    if (previous) {
      clearTimeout(previous.timer);
      previous.controller.abort();
    }
    const picture = panel.querySelector("[data-preview-image]");
    picture.hidden = true;
    picture.removeAttribute("src");
    const browserPreview = panel.hasAttribute("data-browser-preview");
    if (browserPreview) setText(panel, "[data-preview-status]", url ? "Capturing page…" : "");
    else {
      setText(panel, "[data-preview-title]", "");
      setText(panel, "[data-preview-site-description]", "");
    }
    const controller = new AbortController();
    const state = { url, controller };
    previews.set(panel, state);
    if (!url) return;
    state.timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/v2/links/preview", {
          method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ url, ...(browserPreview && { render: "browser" }) }), signal: controller.signal
        });
        if (!response.ok) return;
        const details = await response.json();
        if (previews.get(panel) !== state) return;
        if (!browserPreview) {
          setText(panel, "[data-preview-title]", details.title || "");
          setText(panel, "[data-preview-site-description]", details.description || "");
        }
        if (details.image) {
          picture.src = details.image;
          await picture.decode();
          if (previews.get(panel) === state) {
            picture.hidden = false;
            if (browserPreview) setText(panel, "[data-preview-status]", "");
          }
        }
      } catch {
        // The destination link remains available if the preview cannot be loaded.
      } finally {
        if (browserPreview && picture.hidden && previews.get(panel) === state) {
          setText(panel, "[data-preview-status]", "Screenshot unavailable.");
        }
      }
    }, browserPreview ? 900 : 400);
  }

  async function suggestSlug(form) {
    const field = form.elements.customurl;
    if (field.value || suggestions.has(form)) return;
    suggestions.add(form);
    try {
      const query = new URLSearchParams({ domain: form.elements.domain.value });
      const response = await fetch("/api/v2/links/draft-slug?" + query, { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const { slug } = await response.json();
      if (!field.value && form.closest("dialog")?.open) {
        field.value = slug;
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
    } catch {
      // The server can still assign a slug when the user submits the form.
    } finally {
      suggestions.delete(form);
    }
  }

  function update(form, changed) {
    const panel = form.querySelector("[data-shortener-previews]");
    if (!panel) return;
    const { target, domain, customurl, address, description } = form.elements;
    if (changed && changed !== "description") {
      delete panel.dataset.createdUrl;
      delete panel.dataset.createdTarget;
    }
    if (changed) delete panel.dataset.createdDescription;

    const created = panel.dataset.createdUrl;
    const destination = webUrl(panel.dataset.createdTarget || target.value);
    panel.querySelector(".shortener-preview-card").hidden = !destination;
    panel.querySelector("[data-preview-empty]").hidden = !!destination;

    const slug = (customurl || address).value.trim();
    const base = domain?.selectedOptions[0]?.dataset.shortBase || form.dataset.shortBase;
    const draft = base && /^[\w-]{1,64}$/.test(slug) ? base + slug : "";
    const shortUrl = created || draft;
    if (!address) {
      setText(panel, "[data-preview-host]", destination?.hostname || "");
      setText(panel, "[data-preview-target]", destination?.href || "");
      setText(panel, "[data-preview-description]", panel.dataset.createdDescription || description.value.trim());
      setText(panel, "[data-preview-short-url]", shortUrl);
    }
    const targetLink = panel.querySelector("[data-preview-target]");
    if (destination) targetLink.href = destination.href;
    else targetLink.removeAttribute("href");
    if (address || form.closest("dialog")?.open) updateDestination(panel, destination);

    const qr = panel.querySelector("[data-preview-qr]");
    if ((qr.dataset.url || "") !== shortUrl) {
      qr.replaceChildren();
      delete qr.dataset.url;
      if (shortUrl) {
        new QRCode(qr, {
          text: shortUrl, width: 128, height: 128, correctLevel: QRCode.CorrectLevel.M
        });
        qr.dataset.url = shortUrl;
        if (address) qr.dispatchEvent(new CustomEvent("qr:preview", { bubbles: true }));
      }
    }

    qr.hidden = !shortUrl;
    const editQr = panel.querySelector(".qr-preview-edit");
    if (editQr) editQr.disabled = !shortUrl || shortUrl !== panel.dataset.savedUrl;
    const qrNote = created || (shortUrl && shortUrl === panel.dataset.savedUrl) ? "" :
      shortUrl ? "Draft. Save the link before sharing." : "Enter a short-link slug to preview its QR code.";
    setText(panel, "[data-preview-qr-note]", qrNote);
  }

  function fieldChanged(event) {
    const field = event.target;
    if (field.form?.matches(formSelector) && ["target", "domain", "customurl", "address", "description"].includes(field.name)) {
      update(field.form, field.name);
    }
  }

  function refresh() {
    document.querySelectorAll(formSelector).forEach(form => update(form));
  }

  const dialog = document.getElementById("link-creator");
  document.querySelector("[data-open-link-creator]")?.addEventListener("click", () => {
    dialog.showModal();
    const form = dialog.querySelector("form");
    update(form);
    suggestSlug(form);
  });
  dialog?.addEventListener("creator:suggest-slug", event => suggestSlug(event.target));
  dialog?.addEventListener("click", event => {
    if (event.target.closest("[data-close-link-creator]")) dialog.close();
    const option = event.target.closest("[data-creator-option]");
    if (!option) return;
    const details = document.getElementById(option.dataset.creatorOption);
    details.open = !details.open;
    if (details.open) {
      details.scrollIntoView({ block: "nearest" });
      details.querySelector("input, select")?.focus({ preventScroll: true });
    }
  });
  dialog?.addEventListener("close", () => {
    const form = dialog.querySelector("form");
    const panel = form.querySelector("[data-shortener-previews]");
    updateDestination(panel, undefined);
    if (!panel.dataset.createdUrl) return;
    form.reset();
    dialog.querySelector("#shorturl").replaceChildren();
    update(form, "target");
  });

  document.addEventListener("input", fieldChanged);
  document.addEventListener("change", fieldChanged, true);
  document.addEventListener("htmx:afterSettle", refresh);
  refresh();
})();
