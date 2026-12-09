const knex = require("../knex");
const { CustomError } = require("../utils");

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

async function options(userId) {
  const [folders, tags, presets] = await Promise.all([
    knex("link_folders").where({ user_id: userId }).orderBy("name"),
    knex("link_tags as t").join("links as l", "l.id", "t.link_id")
      .where("l.user_id", userId).distinct("t.name").orderBy("t.name"),
    knex("utm_presets").where({ user_id: userId }).orderBy("name")
  ]);
  return { folders, tags, presets };
}

async function attachTags(links) {
  if (!links.length) return links;
  const rows = await knex("link_tags").whereIn("link_id", links.map(link => link.id)).orderBy("name");
  const byLink = new Map();
  for (const row of rows) {
    if (!byLink.has(row.link_id)) byLink.set(row.link_id, []);
    byLink.get(row.link_id).push(row.name);
  }
  return links.map(link => {
    const tags = byLink.get(link.id) || [];
    return {
      ...link, tags,
      tagLinks: tags.map(name => ({ name, href: "/?" + new URLSearchParams({ tag: name }) }))
    };
  });
}

async function replaceTags(trx, linkId, tags) {
  await trx("link_tags").where("link_id", linkId).delete();
  if (tags.length) await trx("link_tags").insert(tags.map(name => ({ link_id: linkId, name })));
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

module.exports = { normalizeTags, folderFor, folderByName, filterTag, scopeLinks, options, attachTags, replaceTags, linkFields, editFields, utmFields };
