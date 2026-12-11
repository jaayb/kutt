(() => {
  const dialog = document.getElementById("link-qr-editor");
  const form = dialog.querySelector("form");
  const canvas = dialog.querySelector("canvas");
  const status = dialog.querySelector("[data-qr-status]");
  const download = dialog.querySelector("[data-qr-download]");
  const copy = dialog.querySelector("[data-qr-copy]");
  const save = dialog.querySelector("[data-qr-save]");
  const options = {
    dots: ["square", "rounded", "circle"],
    border: ["square", "rounded"],
    center: ["square", "circle"]
  };
  let url;
  let matrix;

  function style() {
    return Object.fromEntries(new FormData(form));
  }

  function contrast(color) {
    const channels = color.slice(1).match(/../g).map(hex => parseInt(hex, 16) / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 1.05 / (0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2] + 0.05);
  }

  function shape(context, x, y, size, kind, radius) {
    if (kind === "square") {
      context.fillRect(x, y, size, size);
      return;
    }
    context.beginPath();
    if (kind === "circle") context.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    else context.roundRect(x, y, size, size, radius);
    context.fill();
  }

  function renderCode(canvas, matrix, { dots, border, center, dotColor, markerColor }) {
    const context = canvas.getContext("2d");
    const cell = 12;
    const quiet = 4 * cell;
    const count = matrix.getModuleCount();
    const dimension = count * cell + 2 * quiet;
    canvas.width = dimension;
    canvas.height = dimension;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, dimension, dimension);
    context.fillStyle = dotColor;

    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (!matrix.isDark(row, col)) continue;
        const finder = (row < 7 && (col < 7 || col >= count - 7)) || (col < 7 && row >= count - 7);
        if (!finder) shape(context, quiet + col * cell, quiet + row * cell, cell, dots, cell * 0.2);
      }
    }

    for (const [col, row] of [[0, 0], [count - 7, 0], [0, count - 7]]) {
      const x = quiet + col * cell;
      const y = quiet + row * cell;
      context.fillStyle = markerColor;
      shape(context, x, y, 7 * cell, border, 1.25 * cell);
      context.fillStyle = "#fff";
      shape(context, x + cell, y + cell, 5 * cell, border, cell * 0.6);
      context.fillStyle = markerColor;
      shape(context, x + 2 * cell, y + 2 * cell, 3 * cell, center);
    }

  }

  function draw() {
    const styles = style();
    renderCode(canvas, matrix, styles);
    const readable = contrast(styles.dotColor) >= 4.5 && contrast(styles.markerColor) >= 4.5;
    status.textContent = readable ? "" : "Choose darker colors to keep the QR code readable.";
    download.disabled = copy.disabled = save.disabled = !readable;
  }

  function open(button) {
    form.reset();
    url = button.dataset.url;
    const link = dialog.querySelector("[data-qr-link]");
    link.href = url;
    link.textContent = url;
    for (const [key, value] of Object.entries(savedStyle(url))) form.elements[key].value = value;
    matrix = makeMatrix(url);
    draw();
    dialog.showModal();
  }

  function makeMatrix(url) {
    return new QRCode(document.createElement("div"), { text: url, correctLevel: QRCode.CorrectLevel.H })._oQRCode;
  }

  function savedStyle(url) {
    const styles = {};
    try {
      const saved = JSON.parse(localStorage.getItem("kutt.qr:" + url) || "{}");
      for (const [key, values] of Object.entries(options)) {
        if (values.includes(saved[key])) styles[key] = saved[key];
      }
      for (const key of ["dotColor", "markerColor"]) {
        if (/^#[0-9a-f]{6}$/i.test(saved[key])) styles[key] = saved[key];
      }
    } catch {
      // Defaults remain available when browser storage is unavailable.
    }
    return styles;
  }

  function updateThumbnail(thumbnail) {
    const styles = savedStyle(thumbnail.dataset.url);
    if (!Object.keys(styles).length) return;
    const preview = document.createElement("canvas");
    renderCode(preview, makeMatrix(thumbnail.dataset.url), {
      dots: "square", border: "square", center: "square",
      dotColor: "#000000", markerColor: "#000000", ...styles
    });
    preview.style.width = "128px";
    preview.style.height = "128px";
    thumbnail.replaceChildren(preview);
  }

  document.addEventListener("qr:preview", event => updateThumbnail(event.target));
  document.addEventListener("click", event => {
    const opener = event.target.closest("[data-qr-editor]");
    if (!opener) return;
    const menu = opener.closest("[popover]");
    const trigger = menu ? document.querySelector(`[popovertarget="${CSS.escape(menu.id)}"]`) : opener;
    open(opener);
    dialog.addEventListener("close", () => trigger?.focus(), { once: true });
  });
  dialog.addEventListener("click", event => {
    if (event.target.closest("[data-qr-close]")) dialog.close();
    if (event.target.closest("[data-qr-reset]")) {
      form.reset();
      draw();
    }
  });
  form.addEventListener("input", draw);
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (save.disabled) return;
    try {
      localStorage.setItem("kutt.qr:" + url, JSON.stringify(style()));
      for (const thumbnail of document.querySelectorAll("[data-preview-qr][data-url]")) {
        if (thumbnail.dataset.url === url) updateThumbnail(thumbnail);
      }
      dialog.close();
    } catch {
      status.textContent = "This browser could not save the style. You can still download the QR code.";
    }
  });
  download.addEventListener("click", () => {
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `qr-${new URL(url).pathname.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "") || "link"}.png`;
    link.click();
  });
  copy.addEventListener("click", async () => {
    try {
      const blob = new Promise(resolve => canvas.toBlob(resolve));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      status.textContent = "QR image copied.";
    } catch {
      status.textContent = "This browser could not copy the image. Use Download PNG.";
    }
  });
})();
