const knex = require("../knex");
const catalog = require("../queries/catalog.queries");
const { CustomError } = require("../utils");

async function page(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const [options, managedTags] = await Promise.all([catalog.options(req.user.id), catalog.tagUsage(req.user.id)]);
  return res.render("catalog", { title: "Link organization", ...options, managedTags });
}

async function save(req, res) {
  const { kind, action, id, name } = req.body;
  const table = { folder: "link_folders", preset: "utm_presets" }[kind];
  if ((!["link_folders", "utm_presets"].includes(table) && kind !== "tag") || !["save", "delete"].includes(action)) {
    throw new CustomError("Choose a valid catalog action.", 400);
  }
  if (id && (!/^[1-9]\d{0,9}$/.test(String(id)) || Number(id) > 2147483647)) {
    throw new CustomError("Invalid entry ID.", 400);
  }
  const user_id = req.user.id;
  const owned = () => knex(table).where({ user_id, id: id || 0 });
  try {
    if (kind === "tag") {
      await catalog.saveTag(user_id, { action, name, oldName: req.body.oldName });
    } else if (action === "delete") {
      if (!await owned().delete()) throw new CustomError("Entry not found.", 404);
    } else {
      if (typeof name !== "string" || !name.trim() || name.trim().length > 80) {
        throw new CustomError("Enter an entry name of up to 80 characters.", 400);
      }
      const values = { name: name.trim() };
      if (kind === "preset") {
        for (const field of catalog.utmFields) {
          const value = req.body[field] ?? "";
          if (typeof value !== "string" || value.trim().length > 255) throw new CustomError("UTM values must be 255 characters or fewer.", 400);
          values[field] = value.trim() || null;
        }
        if (catalog.utmFields.every(field => !values[field])) throw new CustomError("Enter at least one UTM value.", 400);
      }
      if (id) {
        if (!await owned().update(values)) throw new CustomError("Entry not found.", 404);
      } else {
        await knex(table).insert({ user_id, ...values });
      }
    }
  } catch (error) {
    if (["23505", "SQLITE_CONSTRAINT_UNIQUE", "ER_DUP_ENTRY"].includes(error.code)) {
      throw new CustomError("An entry with that name already exists.", 409);
    }
    throw error;
  }
  if (req.isHTML) return res.set("HX-Redirect", "/manage/links").end();
  return res.json(await catalog.options(user_id));
}

async function tags(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  return res.json({ tags: (await catalog.tagNames(req.user.id)).map(row => row.name) });
}

async function folders(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  return res.json({ folders: await catalog.foldersFor(req.user.id).select("id", "name") });
}

module.exports = { page, save, tags, folders };
