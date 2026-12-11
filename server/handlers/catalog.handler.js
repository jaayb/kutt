const knex = require("../knex");
const catalog = require("../queries/catalog.queries");
const { CustomError } = require("../utils");

const sections = {
  folder: { route: "folders", title: "Folders", label: "folder", removePrompt: "Remove this folder? Its links will remain available." },
  tag: { route: "tags", title: "Tags", label: "tag", removePrompt: "Remove this tag from the library and all links that use it?" },
  preset: { route: "utm-templates", title: "UTM Templates", label: "template", removePrompt: "Remove this template? Existing links will keep their UTMs." }
};

async function page(req, res) {
  const section = req.params.section || "tags";
  const kind = Object.keys(sections).find(key => sections[key].route === section);
  if (!kind) return res.sendStatus(404);

  res.setHeader("Cache-Control", "private, no-store");
  const userId = req.user.id;
  let entries;
  if (kind === "tag") {
    entries = await catalog.tagUsage(userId);
  } else if (kind === "folder") {
    const [folders, totals] = await Promise.all([
      catalog.foldersFor(userId).select("id", "name"),
      knex("links").where({ user_id: userId }).whereNotNull("folder_id")
        .select("folder_id").count({ total: "*" }).groupBy("folder_id")
    ]);
    const countByFolder = new Map(totals.map(row => [row.folder_id, Number(row.total)]));
    entries = folders.map(folder => ({
      ...folder, total: countByFolder.get(folder.id) || 0, href: `/dashboard/links?folder=${folder.id}`
    }));
  } else {
    entries = await knex("utm_presets").where({ user_id: userId }).orderBy("name");
  }

  return res.render("catalog", { ...sections[kind], entries, kind, tagColors: catalog.tagColors });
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
      await catalog.saveTag(user_id, { action, name, oldName: req.body.oldName, color: req.body.color });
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
    if (["23505", "SQLITE_CONSTRAINT_UNIQUE", "SQLITE_CONSTRAINT_PRIMARYKEY", "ER_DUP_ENTRY"].includes(error.code)) {
      throw new CustomError("An entry with that name already exists.", 409);
    }
    throw error;
  }
  if (req.isHTML) return res.set("HX-Redirect", "/manage/links/" + sections[kind].route).end();
  return res.json(await catalog.options(user_id));
}

async function tags(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const tagOptions = await catalog.tagOptions(req.user.id);
  return res.json({ tags: tagOptions.map(row => row.name), tagOptions });
}

async function folders(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  return res.json({ folders: await catalog.foldersFor(req.user.id).select("id", "name") });
}

module.exports = { page, save, tags, folders };
