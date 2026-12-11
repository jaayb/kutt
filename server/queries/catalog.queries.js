const knex = require("../knex");
const { CustomError } = require("../utils");

const tagColors = ["gray", "blue", "green", "yellow", "red", "purple", "brown"];
const utmFields = ["source", "medium", "campaign", "content", "term"];

function normalizeTags(value) {
  if (typeof value !== "string" || value.length > 1200) throw new CustomError("Enter comma-separated tags.", 400);
  const tags = [...new Set(value.split(/[,;]/).map(tag => tag.trim().toLowerCase()).filter(Boolean))];
  if (tags.length > 20 || tags.some(tag => tag.length > 48 || /[\u0000-\u001f]/.test(tag))) {
    throw new CustomError("Use up to 20 tags of 48 characters each.", 400);
  }
  return tags;
}

async function folderFor(userId, value) {
  if (value === undefined || value === "") return;
  if (!["number", "string"].includes(typeof value) || !/^[1-9]\d{0,9}$/.test(String(value)) || Number(value) > 2147483647) {
    throw new CustomError("Folder not found.", 404);
  }
  const folder = await knex("link_folders").where({ user_id: userId, id: value }).first();
  if (!folder) throw new CustomError("Folder not found.", 404);
  return folder;
}

function folderByName(userId, name) {
  return knex("link_folders").where({ user_id: userId, name }).first();
}

function filterTag(value) {
  if (value === undefined || value === "") return;
  const tags = normalizeTags(value);
  if (tags.length !== 1) throw new CustomError("Choose one tag to filter by.", 400);
  return tags[0];
}

function scopeLinks(query, table, { folderId, tag } = {}) {
  if (folderId !== undefined) query.where(table + ".folder_id", folderId);
  if (tag) {
    query.whereExists(knex("link_tags").select(knex.raw("1"))
      .whereColumn("link_tags.link_id", table + ".id").where("link_tags.name", tag));
  }
  return query;
}

function foldersFor(userId) {
  return knex("link_folders").where({ user_id: userId }).orderBy("name");
}

async function options(userId) {
  const [folders, tags, presets] = await Promise.all([
    foldersFor(userId),
    tagOptions(userId),
    knex("utm_presets").where({ user_id: userId }).orderBy("name")
  ]);
  return { folders, tags, presets };
}

async function attachTags(links) {
  if (!links.length) return links;
  const rows = await knex("link_tags as t")
    .join("links as l", "t.link_id", "l.id")
    .leftJoin("saved_link_tags as saved", function () {
      this.on("saved.user_id", "=", "l.user_id").andOn("saved.name", "=", "t.name");
    })
    .whereIn("t.link_id", links.map(link => link.id)).select("t.link_id", "t.name", "saved.color").orderBy("t.name");
  const byLink = new Map();
  for (const row of rows) {
    if (!byLink.has(row.link_id)) byLink.set(row.link_id, []);
    byLink.get(row.link_id).push(row);
  }
  return links.map(link => {
    const tags = byLink.get(link.id) || [];
    return {
      ...link, tags: tags.map(tag => tag.name),
      tagLinks: tags.map(({ name, color }) => ({
        name, color: color || "gray", href: "/dashboard/links?" + new URLSearchParams({ tag: name })
      }))
    };
  });
}

function tagNames(userId) {
  const assigned = knex("link_tags as t").join("links as l", "l.id", "t.link_id")
    .where("l.user_id", userId).select("t.name");
  return knex("saved_link_tags").where({ user_id: userId }).select("name").union([assigned]).orderBy("name");
}

function tagOptions(userId) {
  const saved = knex("saved_link_tags").where({ user_id: userId }).select("name", "color").as("saved");
  return knex.from(tagNames(userId).as("tags")).leftJoin(saved, "tags.name", "saved.name")
    .select("tags.name", "saved.color").orderBy("tags.name");
}

async function tagUsage(userId) {
  const usage = knex("link_tags as t").join("links as l", "l.id", "t.link_id")
    .where("l.user_id", userId).select("t.name").count("* as total").groupBy("t.name").as("usage");
  const saved = knex("saved_link_tags").where({ user_id: userId }).select("name", "color").as("saved");
  const rows = await knex.from(tagNames(userId).as("s"))
    .leftJoin(usage, "s.name", "usage.name").leftJoin(saved, "s.name", "saved.name")
    .select("s.name", "usage.total", "saved.color").orderBy("s.name");
  return rows.map(row => ({
    name: row.name, color: row.color || "gray", total: Number(row.total || 0), href: "/dashboard/links?" + new URLSearchParams({ tag: row.name })
  }));
}

// Lock the owner first so that a rename or removal cannot race tag assignments.
function lockTagOwner(trx, userId) {
  return trx("users").where({ id: userId }).select("id").forUpdate().first();
}

async function replaceTags(trx, userId, linkId, tags) {
  // Include assignments made by an older pod during a rolling upgrade.
  const previous = await trx("link_tags").where("link_id", linkId).pluck("name");
  const names = [...new Set([...previous, ...tags])];
  if (names.length) {
    await trx("saved_link_tags").insert(names.map(name => ({ user_id: userId, name })))
      .onConflict(["user_id", "name"]).ignore();
  }
  await trx("link_tags").where("link_id", linkId).delete();
  if (tags.length) await trx("link_tags").insert(tags.map(name => ({ link_id: linkId, name })));
}

function singleTag(value) {
  const tags = normalizeTags(value);
  if (tags.length !== 1 || /[,;]/.test(value)) throw new CustomError("Enter a single tag without commas or semicolons.", 400);
  return tags[0];
}

async function saveTag(userId, { action, name, oldName, color }) {
  if (color !== undefined && !tagColors.includes(color)) {
    throw new CustomError("Choose one of the available tag colors.", 400);
  }
  const from = oldName === undefined ? undefined : singleTag(oldName);
  const to = action === "save" ? singleTag(name) : undefined;
  await knex.transaction(async trx => {
    await lockTagOwner(trx, userId);
    const saved = () => trx("saved_link_tags").where({ user_id: userId, name: from });
    const assignments = () => trx("link_tags").where({ name: from })
      .whereIn("link_id", trx("links").where({ user_id: userId }).select("id"));
    if (from && !await saved().first()) {
      if (!await assignments().first()) throw new CustomError("Tag not found.", 404);
      await trx("saved_link_tags").insert({ user_id: userId, name: from });
    }
    if (action === "delete") {
      if (!from) throw new CustomError("Tag not found.", 404);
      await assignments().delete();
      await saved().delete();
    } else if (from) {
      if (from !== to || color !== undefined) await saved().update({ name: to, ...(color !== undefined && { color }) });
      if (from !== to) await assignments().update({ name: to });
    } else {
      await trx("saved_link_tags").insert({ user_id: userId, name: to, ...(color !== undefined && { color }) });
    }
  });
}

async function linkFields(userId, body) {
  const folder = await folderFor(userId, body.folder);
  const tags = body.tags === undefined ? undefined : normalizeTags(body.tags);
  return {
    ...(body.folder !== undefined && { folder_id: folder?.id ?? null }),
    ...(tags !== undefined && { tags }),
    ...(body.track_conversions !== undefined && { track_conversions: body.track_conversions === "on" || body.track_conversions === true })
  };
}

async function editFields(userId, link) {
  const data = await options(userId);
  return {
    catalogEnabled: true,
    ...data,
    folders: data.folders.map(folder => ({ ...folder, selected: folder.id === link.folder_id })),
    tagInput: (link.tags || []).join(", ")
  };
}

module.exports = { normalizeTags, folderFor, folderByName, foldersFor, filterTag, scopeLinks, options, tagNames, tagOptions, tagUsage, saveTag, attachTags, lockTagOwner, replaceTags, linkFields, editFields, tagColors, utmFields };
