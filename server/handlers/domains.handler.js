const { Resolver } = require("node:dns/promises");
const { isIP } = require("node:net");
const domainConnect = require("../utils/domain-connect");

const { CustomError, sanitize } = require("../utils");
const query = require("../queries");
const redis = require("../redis");
const utils = require("../utils");
const env = require("../env");

async function add(req, res) {
  const { address, homepage } = req.body;

  const domain = await query.domain.add({
    address,
    homepage,
    user_id: req.user.id
  });

  if (req.isHTML) {
    const domains = (await query.domain.get({ user_id: req.user.id })).map(sanitize.domain);
    res.setHeader("HX-Reswap", "none");
    res.render("partials/settings/domain/table", {
      domains
    });
    return;
  }
  
  return res.status(200).send(sanitize.domain(domain));
};

async function addAdmin(req, res) {
  const { address, banned, homepage } = req.body;

  const domain = await query.domain.add({
    address,
    homepage,
    banned,
    ...(banned && { banned_by_id: req.user.id })
  });

  if (req.isHTML) {
    res.setHeader("HX-Trigger", "reloadMainTable");
    res.render("partials/admin/dialog/add_domain_success", {
      address: domain.address,
    });
    return;
  }
  
  return res.status(200).send({ message: "The domain has been added successfully." });
};

async function remove(req, res) {
  const domain = await query.domain.find({
    uuid: req.params.id,
    user_id: req.user.id
  });

  if (!domain) {
    throw new CustomError("Could not delete the domain.", 400);
  }
  
  const [updatedDomain] = await query.domain.update(
    { id: domain.id },
    { user_id: null }
  );

  if (!updatedDomain) {
    throw new CustomError("Could not delete the domain.", 500);
  }

  if (env.REDIS_ENABLED) {
    redis.remove.domain(updatedDomain);
  }

  if (req.isHTML) {
    const domains = (await query.domain.get({ user_id: req.user.id })).map(sanitize.domain);
    res.setHeader("HX-Reswap", "outerHTML");
    res.render("partials/settings/domain/delete_success", {
      domains,
      address: domain.address,
    });
    return;
  }

  return res.status(200).send({ message: "Domain deleted successfully" });
};

async function removeAdmin(req, res) {
  const id = req.params.id;
  const links = req.query.links

  const domain = await query.domain.find({ id });

  if (!domain) {
    throw new CustomError("Could not find the domain.", 400);
  }

  if (links) {
    await query.link.batchRemove({ domain_id: id });
  }
  
  await query.domain.remove(domain);

  if (req.isHTML) {
    res.setHeader("HX-Reswap", "outerHTML");
    res.setHeader("HX-Trigger", "reloadMainTable");
    res.render("partials/admin/dialog/delete_domain_success", {
      address: domain.address,
    });
    return;
  }

  return res.status(200).send({ message: "Domain deleted successfully" });
}

async function getAdmin(req, res) {
  const { limit, skip } = req.context;
  const search = req.query.search;
  const user = req.query.user;
  const banned = utils.parseBooleanQuery(req.query.banned);
  const owner = utils.parseBooleanQuery(req.query.owner);
  const links = utils.parseBooleanQuery(req.query.links);

  const match = {
    ...(banned !== undefined && { banned }),
    ...(owner !== undefined && { user_id: [owner ? "is not" : "is", null] }),
  };

  const [data, total] = await Promise.all([
    query.domain.getAdmin(match, { limit, search, user, links, skip }),
    query.domain.totalAdmin(match, { search, user, links })
  ]);

  if (req.isHTML) {
    const newSkip = !data.length && skip > 0 && limit > 0 ? Math.max(0, Math.floor((total - 1) / limit) * limit) : skip;
    const page = newSkip !== skip && total
      ? await query.domain.getAdmin(match, { limit, search, user, links, skip: newSkip })
      : data;
    res.render("partials/admin/domains/table", {
      total,
      total_formatted: total.toLocaleString("en-US"),
      limit,
      skip: newSkip,
      table_domains: page.map(utils.sanitize.domain_admin),
    })
    return;
  }

  return res.send({
    total,
    limit,
    skip,
    data: data.map(utils.sanitize.domain_admin),
  });
}

async function ban(req, res) {
  const { id } = req.params;

  const update = {
    banned_by_id: req.user.id,
    banned: true
  };

  // 1. check if domain exists
  const domain = await query.domain.find({ id });

  if (!domain) {
    throw new CustomError("No domain has been found.", 400);
  }

  if (domain.banned) {
    throw new CustomError("Domain has been banned already.", 400);
  }

  const tasks = [];

  // 2. ban domain
  tasks.push(query.domain.update({ id }, update));
  
  // 3. ban user
  if (req.body.user && domain.user_id) {
    tasks.push(query.user.update({ id: domain.user_id }, update));
  }
  
  // 4. ban links
  if (req.body.links) {
    tasks.push(query.link.update({ domain_id: id }, update));
  }
  
  // 5. wait for all tasks to finish
  await Promise.all(tasks).catch((err) => {
    throw new CustomError("Couldn't ban entries.");
  });

  // 6. send response
  if (req.isHTML) {
    res.setHeader("HX-Reswap", "outerHTML");
    res.setHeader("HX-Trigger", "reloadMainTable");
    res.render("partials/admin/dialog/ban_domain_success", {
      address: domain.address,
    });
    return;
  }

  return res.status(200).send({ message: "Banned domain successfully." });
}

async function addAdminPage(req, res) {
  const address = req.body.address.toLowerCase();
  const homepage = redirectUrl(req.body.homepage || "", address);
  const missing_redirect = redirectUrl(req.body.missing_redirect || "", address);
  const domain = await query.domain.add({ address, homepage, missing_redirect, user_id: req.user.id });
  return res.redirect(303, detailsPath(domain));
}

function detailsPath(domain) {
  return "/admin/domains/" + domain.uuid;
}

async function findDomain(req) {
  if (!/^[a-f0-9-]{36}$/i.test(req.params.id)) return;
  return query.domain.find({ uuid: req.params.id });
}

async function checkDns(address) {
  if (!domainConnect.hostName.test(address)) return { message: "DNS checks require a hostname." };
  const resolver = new Resolver({ timeout: 1500, tries: 1 });
  const queries = [
    ["CNAME", resolver.resolveCname(address)],
    ["A", resolver.resolve4(address)],
    ["AAAA", resolver.resolve6(address)]
  ];
  const results = await Promise.allSettled(queries.map(([, answer]) => answer));
  const records = results.flatMap((result, index) => result.status === "fulfilled"
    ? result.value.map(value => ({ type: queries[index][0], value })) : []);
  const normalize = name => name.toLowerCase().replace(/\.$/, "");
  const matches = records.some(({ type, value }) => type === "CNAME"
    ? normalize(value) === normalize(env.SERVER_CNAME_ADDRESS)
    : value === env.SERVER_IP_ADDRESS);
  return {
    records,
    message: matches ? "DNS points to the configured target."
      : records.length ? "DNS resolves. The configured target could not be confirmed."
      : "No DNS records were returned by this resolver."
  };
}

async function details(req, res) {
  const domain = await findDomain(req);
  if (!domain) return res.status(404).render("404", { title: "Domain not found" });
  return renderDetails(req, res, domain);
}

async function renderDetails(req, res, domain, error) {
  res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "same-origin" });
  let connect;
  try { connect = !domain.banned && domainConnect.config(); } catch { /* Manual setup remains available. */ }
  const record = domainConnect.hostName.test(env.SERVER_CNAME_ADDRESS)
    ? { type: "CNAME", target: env.SERVER_CNAME_ADDRESS }
    : isIP(env.SERVER_IP_ADDRESS) ? { type: isIP(env.SERVER_IP_ADDRESS) === 6 ? "AAAA" : "A", target: env.SERVER_IP_ADDRESS } : null;
  return res.render("domain_settings", {
    title: "Domain settings", domain, path: detailsPath(domain), record, error,
    inheritHomepage: domain.missing_redirect === null,
    saved: req.query.saved === "1",
    renamed: req.query.renamed === "1",
    connect: Boolean(connect),
    zone: domain.address.split(".").slice(1).join("."),
    dns: req.query.check === "1" ? await checkDns(domain.address) : null
  });
}

function redirectUrl(value, address) {
  if (typeof value !== "string") throw new CustomError("Enter a valid redirect URL.", 400);
  const input = value.trim();
  if (!input) return "";
  if (input.length > 2040 || !utils.isWebURL(input)) throw new CustomError("Use a full HTTP or HTTPS URL.", 400);
  const url = new URL(input);
  if (url.href.length > 2040 || url.username || url.password || utils.removeWww(url.hostname) === utils.removeWww(address)) {
    throw new CustomError("Choose a redirect destination on a different hostname without credentials.", 400);
  }
  return url.href;
}

function domainForm(req, res, next) {
  res.set("Referrer-Policy", "same-origin");
  const origin = new URL(env.BETTER_AUTH_URL || utils.getSiteURL()).origin;
  if (req.get("origin") !== origin) return res.sendStatus(403);
  next();
}

async function saveSettings(req, res) {
  const domain = await findDomain(req);
  if (!domain || domain.banned) return res.sendStatus(404);
  let homepage;
  let missing_redirect;
  try {
    homepage = redirectUrl(req.body.homepage ?? "", domain.address);
    missing_redirect = req.body.inherit_homepage === "on" ? null :
      redirectUrl(req.body.missing_redirect ?? "", domain.address);
  } catch (error) {
    return renderDetails(req, res.status(400), {
      ...domain,
      homepage: typeof req.body.homepage === "string" ? req.body.homepage : "",
      missing_redirect: req.body.inherit_homepage === "on" ? null :
        typeof req.body.missing_redirect === "string" ? req.body.missing_redirect : ""
    }, error.message);
  }
  const [saved] = await query.domain.update({ id: domain.id, banned: false }, { homepage, missing_redirect });
  if (!saved) return res.sendStatus(404);
  return res.redirect(303, detailsPath(domain) + "?saved=1");
}

async function renameDomain(req, res) {
  const domain = await findDomain(req);
  if (!domain || domain.banned) return res.sendStatus(404);
  const address = typeof req.body.address === "string" && req.body.address.trim().toLowerCase().replace(/^www\./, "");
  const instanceHost = new URL(env.BETTER_AUTH_URL || utils.getSiteURL()).hostname;
  if (!address || !domainConnect.hostName.test(address) || address === instanceHost ||
      address === new URL(utils.getSiteURL()).hostname) {
    return renderDetails(req, res.status(400), domain, "Enter a valid custom hostname.");
  }
  try {
    await query.domain.rename(domain.id, address);
  } catch (error) {
    if (!(error instanceof CustomError)) throw error;
    return renderDetails(req, res.status(error.statusCode), domain, error.message);
  }
  return res.redirect(303, detailsPath(domain) + "?renamed=1");
}

async function connectDomain(req, res) {
  const domain = await findDomain(req);
  if (!domain || domain.banned) return res.sendStatus(404);
  let settings;
  try { settings = domainConnect.config(); } catch { return res.sendStatus(503); }
  if (!settings) return res.sendStatus(503);
  const zone = typeof req.body.zone === "string" ? req.body.zone.trim().toLowerCase() : "";
  const origin = new URL(env.BETTER_AUTH_URL || utils.getSiteURL()).origin;
  const url = domainConnect.applyUrl(settings, domain.address, zone, origin + detailsPath(domain) + "?check=1");
  if (!url) throw new CustomError("Enter the DNS zone that contains this subdomain.", 400);
  return res.redirect(303, url);
}

module.exports = {
  details, domainForm, saveSettings, connectDomain, addAdminPage, renameDomain,
  add,
  addAdmin,
  ban,
  getAdmin,
  remove,
  removeAdmin,
}