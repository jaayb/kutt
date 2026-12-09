import { createAuthClient } from "better-auth/client";
import { passkeyClient } from "@better-auth/passkey/client";

const auth = createAuthClient({
  baseURL: location.origin,
  basePath: "/api/session",
  plugins: [passkeyClient()]
});

const browserCanUsePasskeys = Boolean(window.isSecureContext && window.PublicKeyCredential);
const signin = document.querySelector("[data-auth-methods]");
const settings = document.querySelector("[data-passkey-settings]");

async function run(button, status, work) {
  button.disabled = true;
  status.textContent = "";
  try {
    await work();
  } catch (error) {
    status.textContent = error.message || "Something went wrong. Try again.";
  } finally {
    button.disabled = false;
  }
}

function requireSuccess(result, message) {
  if (result.error) throw new Error(result.error.message || message);
  return result.data;
}

if (signin) {
  const status = signin.querySelector("[data-auth-status]");
  const passkey = signin.querySelector("[data-passkey-signin]");
  passkey.disabled = !browserCanUsePasskeys;
  passkey.title = browserCanUsePasskeys ? "" : "Passkeys require a compatible browser and a secure connection.";
  passkey.addEventListener("click", () => run(passkey, status, async () => {
    requireSuccess(await auth.signIn.passkey(), "Passkey sign-in failed.");
    location.assign("/stats");
  }));

  for (const button of signin.querySelectorAll("[data-auth-provider]")) {
    button.addEventListener("click", () => run(button, status, async () => {
      const options = { callbackURL: "/stats", errorCallbackURL: "/login?auth_error=provider", disableRedirect: true };
      const result = await auth.signIn.social({ ...options, provider: button.dataset.authProvider });
      const data = requireSuccess(result, "Could not start provider sign-in.");
      if (data?.url) location.assign(data.url);
    }));
  }
}

if (settings) {
  const list = settings.querySelector("[data-passkey-list]");
  const status = settings.querySelector("[data-passkey-status]");
  const form = settings.querySelector("[data-passkey-form]");
  const add = form.querySelector("button");
  add.disabled = !browserCanUsePasskeys;
  if (!browserCanUsePasskeys) status.textContent = "Adding a passkey requires a compatible browser and a secure connection.";

  async function showPasskeys() {
    const rows = requireSuccess(await auth.$fetch("/passkey/list-user-passkeys", { method: "GET" }), "Could not load your passkeys.");
    list.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement("li");
      empty.textContent = "No passkeys registered.";
      list.append(empty);
      return;
    }

    for (const item of rows) {
      const row = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = item.name || "Passkey";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + name.textContent);
      remove.addEventListener("click", () => {
        if (!window.confirm("Remove this passkey from your Kutt account?")) return;
        run(remove, status, async () => {
          requireSuccess(await auth.$fetch("/passkey/delete-passkey", {
            method: "POST", body: { id: item.id }
          }), "Could not remove the passkey.");
          await showPasskeys();
          status.textContent = "Passkey removed.";
        });
      });
      row.append(name, remove);
      list.append(row);
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!browserCanUsePasskeys) return;
    run(add, status, async () => {
      const name = form.elements.name.value.trim();
      requireSuccess(await auth.passkey.addPasskey({ name: name || "Passkey" }), "Could not add the passkey.");
      form.reset();
      await showPasskeys();
      status.textContent = "Passkey added.";
    });
  });
  showPasskeys().catch(error => { status.textContent = error.message; });
}
