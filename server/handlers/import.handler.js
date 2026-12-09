const catalog = require("../queries/catalog.queries");
const { parse } = require("csv-parse/sync");
const { validationResult } = require("express-validator");
const validators = require("./validators.handler");
const query = require("../queries");
const utils = require("../utils");

function field(row, ...names) {
  for (const name of names) {
    if (row[name]) return row[name];
  }
  return "";
}

function readRows(csv) {
  if (typeof csv !== "string" || Buffer.byteLength(csv) > 64 * 1024) {
    throw new utils.CustomError("Choose a CSV file under 64 KiB.", 400);
  }

  let parsed;
  try {
    parsed = parse(csv, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      columns(headers) {
        const keys = headers.map(header => header.toLowerCase().replace(/[_-]/g, " ").trim());
        if (!keys.some(key => ["original url", "destination url", "target"].includes(key))) {
          throw new Error("A destination URL column is required.");
        }
        if (!keys.some(key => ["short url", "link slug", "slug"].includes(key))) {
          throw new Error("A Short URL or Link slug column is required.");
        }
        const named = keys.filter(Boolean);
        if (new Set(named).size !== named.length) throw new Error("CSV column names must be unique.");
        return keys.map(key => key || false);
      }
    });
  } catch (error) {
    throw new utils.CustomError(error.code ? "The CSV could not be parsed. Check the headers and quoting." : error.message, 400);
  }

  if (parsed.length < 1 || parsed.length > 250) {
    throw new utils.CustomError("Import between 1 and 250 links at a time.", 400);
  }
  return parsed;
}

function linkInput(row) {
  const target = field(row, "original url", "destination url", "target");
  let domain = field(row, "domain") || undefined;
  let customurl = field(row, "link slug", "slug");
  const short = field(row, "short url");
  try {
    const destination = new URL(target);
    if (!["http:", "https:"].includes(destination.protocol) || destination.username || destination.password) {
      throw new Error();
    }
  } catch {
    throw new utils.CustomError("Destination must be an HTTP or HTTPS URL without credentials.", 400);
  }

  if (short) {
    try {
      const source = new URL(short);
      if (!["http:", "https:"].includes(source.protocol) || source.username || source.password ||
          source.search || source.hash || !/^\/[a-zA-Z0-9_-]{1,64}$/.test(source.pathname)) {
        throw new Error();
      }
      if ((domain && domain.toLowerCase() !== source.host) || (customurl && customurl !== source.pathname.slice(1))) {
        throw new Error();
      }
      domain = source.host;
      customurl = source.pathname.slice(1);
    } catch {
      throw new utils.CustomError("Short URL must be a full URL with one path segment and match the domain and slug columns, if present.", 400);
    }
  }

  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(customurl) || utils.preservedURLs.includes(customurl.toLowerCase())) {
    throw new utils.CustomError("Enter a valid, non-reserved short-link slug.", 400);
  }
  const tags = field(row, "tags");
  const title = field(row, "title", "link title", "description");
  const description = [title, tags && !row["conversion tracking"] && "Tags: " + tags]
    .filter(Boolean).join("\n");
  if (description.length > 255) throw new utils.CustomError("The title and tags must fit in 255 characters.", 400);
  return { target, customurl, domain, description, tags: tags ? catalog.normalizeTags(tags) : [],
    folderName: field(row, "folder"), track_conversions: field(row, "conversion tracking") === "on" };
}

async function importLinks(req, res) {
  const rows = readRows(req.body?.csv);
  const preview = req.body.dryRun !== false;
  const seen = new Set();
  const results = [];

  for (const [index, row] of rows.entries()) {
    const item = { row: index + 2 };
    try {
      const body = linkInput(row);
      const candidate = { body, user: req.user };
      for (const check of validators.createLink) await check.run(candidate);
      const validation = validationResult(candidate);
      if (!validation.isEmpty()) throw new utils.CustomError(validation.array()[0].msg, 400);
      if (body.fetched_domain?.banned) throw new utils.CustomError("You can't use this domain.", 400);
      const folder = body.folderName && await catalog.folderByName(req.user.id, body.folderName);
      if (body.folderName && !folder) throw new utils.CustomError("Create the named folder before importing links into it.", 400);
      const domainId = body.fetched_domain?.id ?? null;
      item.shortUrl = utils.getShortURL(body.customurl, body.fetched_domain?.address).url;
      item.destination = body.target;
      if (seen.has(item.shortUrl)) {
        item.status = "duplicate";
      } else {
        seen.add(item.shortUrl);
        const existing = await query.link.find({ address: body.customurl, domain_id: domainId });
        if (existing) {
          item.status = existing.user_id === req.user.id && existing.target === body.target && !existing.banned
            ? "already_exists" : "conflict";
        } else {
          const hostname = utils.removeWww(new URL(body.target).hostname);
          await Promise.all([validators.bannedDomain(hostname), validators.bannedHost(hostname)]);
          if (!preview) {
            await query.link.create({
              address: body.customurl, domain_id: domainId, user_id: req.user.id,
              description: body.description, target: body.target, tags: body.tags,
              folder_id: folder?.id, track_conversions: body.track_conversions
            });
          }
          item.status = preview ? "ready" : "imported";
        }
      }
    } catch (error) {
      if (!(error instanceof utils.CustomError)) throw error;
      item.status = "invalid";
      item.message = error.message;
    }
    results.push(item);
  }

  return res.json({ preview, results });
}

module.exports = { importLinks };
