const query = require("../queries");
const clicks = require("../queries/click.queries");
const utils = require("../utils");
const { reportRange, dayMs } = require("../utils/report-range");
const env = require("../env");

/** 
*
* PAGES
*
**/

async function homepage(req, res) {
  if (env.DISALLOW_ANONYMOUS_LINKS && !req.user) {
    res.redirect("/login");
    return;
  }
  res.render("homepage", {
    title: "Free modern URL shortener",
  });
}

async function login(req, res) {
  if (req.user) {
    res.redirect("/stats");
    return;
  }
  
  res.render("login", {
    title: "Log in or sign up"
  });
}

function logout(req, res) {
  utils.deleteCurrentToken(res);
  res.render("logout", {
    title: "Logging out.."
  });
}

async function createAdmin(req, res) {
  const isThereAUser = await query.user.findAny();
  if (isThereAUser) {
    res.redirect("/login");
    return;
  }
  res.render("create_admin", {
    title: "Create admin account"
  });
}

function notFound(req, res) {
  res.status(404).render("404", {
    title: "404 - Not found"
  });
}

function settings(req, res) {
  res.render("settings", {
    title: "Settings"
  });
}

function admin(req, res) {
  res.render("admin", {
    title: "Admin"
  });
}

async function reportingDomain(userId, uuid) {
  if (uuid === undefined || uuid === "") return;
  if (typeof uuid !== "string" || !/^[a-f0-9-]{36}$/i.test(uuid)) {
    throw new utils.CustomError("Domain could not be found.", 404);
  }
  const domain = await query.domain.find({ uuid, user_id: userId });
  if (!domain) throw new utils.CustomError("Domain could not be found.", 404);
  return domain;
}

async function statsOverview(req, res) {
  const domain = await reportingDomain(req.user.id, req.query.domain);
  const range = reportRange(req.query);
  const [data, historical, domains] = await Promise.all([
    clicks.overview(req.user.id, domain?.id, range),
    query.visit.overview(req.user.id, domain?.id, range),
    query.domain.get({ user_id: req.user.id }).select("uuid", "address").orderBy("address")
  ]);
  const streamFilters = { view: "clicks", ...range.params, ...(domain && { domain: domain.uuid }) };
  const streamUrl = "/stats?" + new URLSearchParams(streamFilters);
  const breakdowns = data.reports.map(report => ({
    ...report,
    rows: report.rows.map(row => ({
      ...row,
      href: "/stats?" + new URLSearchParams({
        ...streamFilters, dimension: report.column, value: row.value, visitor: "browser"
      })
    }))
  }));
  const trackedReports = [
    { label: "Top links", rows: historical.topLinks },
    ...Object.entries({
      referrer: "Top referrers", country: "Top countries", browser: "Top browsers", os: "Top operating systems"
    }).map(([key, label]) => ({
      label,
      rows: historical.stats[key].filter(row => row.value > 0).slice(0, 10).map(row => ({
        value: key === "country" && row.name.length === 2 ? row.name.toUpperCase() : row.name,
        total: row.value
      }))
    }))
  ];
  const observed = [...historical.activity.keys()].sort();
  const first = range.start ?? (observed.length ? Date.parse(observed[0]) : range.end - dayMs);
  const estimatedDays = Math.max(1, Math.ceil((range.end - first) / dayMs));
  const stepDays = estimatedDays > 62 ? Math.ceil(estimatedDays / 45) : 1;
  const buckets = Array.from({ length: Math.ceil(estimatedDays / stepDays) }, (_, index) => ({
    date: new Date(first + index * stepDays * dayMs).toISOString().slice(0, 10), total: 0
  }));
  for (const [date, total] of historical.activity) {
    const index = Math.floor((Date.parse(date) - first) / (stepDays * dayMs));
    if (buckets[index]) buckets[index].total += total;
  }
  const peak = Math.max(1, ...buckets.map(bucket => bucket.total));
  const activity = buckets.map(bucket => ({ ...bucket, height: bucket.total / peak * 100 }));
  const endDate = new Date(range.end - dayMs).toISOString().slice(0, 10);
  res.setHeader("Cache-Control", "private, no-store");
  return res.render("stats_overview", {
    title: "Traffic overview", ...data, breakdowns, trackedReports, streamUrl, activity,
    lifetimeTotal: historical.lifetimeTotal, recentTotal: historical.recentTotal,
    range: range.fields, startDate: activity[0].date, endDate, bucketDays: stepDays > 1 && stepDays,
    retentionDays: clicks.retentionDays,
    domains: domains.map(item => ({ ...item, selected: item.uuid === domain?.uuid }))
  });
}

async function clickStream(req, res) {
  const { link, domain, dimension, value, visitor, page } = req.query;
  const range = reportRange(req.query);
  const selectedDomain = await reportingDomain(req.user.id, domain);
  const dimensions = clicks.dimensions.map(item => ({
    ...item, selected: dimension === item.column
  }));
  if ((dimension && !dimensions.some(item => item.selected)) ||
      (dimension && (typeof value !== "string" || !value.trim() || value.length > 255)) ||
      (visitor && !["browser", "bot"].includes(visitor))) {
    throw new utils.CustomError("Choose a valid click stream filter.", 400);
  }
  let selectedLink;
  if (link !== undefined) {
    if (typeof link !== "string" || !/^[a-f0-9-]{36}$/i.test(link)) {
      throw new utils.CustomError("Link could not be found.", 404);
    }
    selectedLink = await query.link.find({ uuid: link, user_id: req.user.id });
    if (!selectedLink) throw new utils.CustomError("Link could not be found.", 404);
  }
  const number = page === undefined ? 1 : Number(page);
  if (!Number.isInteger(number) || number < 1 || number > 10_000) {
    throw new utils.CustomError("Choose a valid page.", 400);
  }
  const { rows, hasNext } = await clicks.stream(req.user.id, {
    linkId: selectedLink?.id, domainId: selectedDomain?.id, dimension,
    value: dimension ? value.trim() : undefined, visitor, page: number, range
  });
  const filters = new URLSearchParams({ view: "clicks", ...range.params });
  if (link) filters.set("link", link);
  if (selectedDomain) filters.set("domain", selectedDomain.uuid);
  if (dimension) {
    filters.set("dimension", dimension);
    filters.set("value", value);
  }
  if (visitor) filters.set("visitor", visitor);
  const pageLink = n => "/stats?" + new URLSearchParams({ ...Object.fromEntries(filters), page: n });
  res.setHeader("Cache-Control", "private, no-store");
  return res.render("clicks", {
    title: "Click stream",
    range: range.fields,
    retentionDays: clicks.retentionDays,
    recentClicks: rows,
    showLink: true,
    linkUuid: link,
    domainUuid: selectedDomain?.uuid,
    domainLabel: selectedDomain?.address,
    linkLabel: selectedLink && utils.getShortURL(selectedLink.address, selectedLink.domain).link,
    dimensions,
    value: dimension ? value : "",
    browserSelected: visitor === "browser",
    botSelected: visitor === "bot",
    previousUrl: number > 1 && pageLink(number - 1),
    nextUrl: hasNext && number < 10_000 && pageLink(number + 1)
  });
}

async function stats(req, res) {
  if (req.query.view === "clicks") return clickStream(req, res);
  if (req.query.id === undefined) return statsOverview(req, res);
  res.render("stats", {
    title: "Stats"
  });
}

async function banned(req, res) {
  res.render("banned", {
    title: "Banned link",
  });
}

async function report(req, res) {
  if (!env.REPORT_EMAIL) {
    res.redirect("/");
    return;
  }
  res.render("report", {
    title: "Report abuse",
  });
}

async function resetPassword(req, res) {
  res.render("reset_password", {
    title: "Reset password",
  });
}

async function resetPasswordSetNewPassword(req, res) {
  const reset_password_token = req.params.resetPasswordToken;
  
  if (reset_password_token) {
    const user = await query.user.find(
      {
        reset_password_token,
        reset_password_expires: [">", utils.dateToUTC(new Date())]
      }
    );
    if (user) {
      res.locals.token_verified = true;
    }
  }

  
  res.render("reset_password_set_new_password", {
    title: "Reset password",
    ...(res.locals.token_verified && { reset_password_token }),
  });
}

async function verifyChangeEmail(req, res) {
  res.render("verify_change_email", {
    title: "Verifying email",
  });
}

async function verify(req, res) {
  res.render("verify", {
    title: "Verify",
  });
}

async function terms(req, res) {
  res.render("terms", {
    title: "Terms of Service",
  });
}

/**
*
* PARTIALS
*
**/

async function confirmLinkDelete(req, res) {
  const link = await query.link.find({
    uuid: req.query.id,
    ...(!req.user.admin && { user_id: req.user.id })
  });
  if (!link) {
    return res.render("partials/links/dialog/message", {
      layout: false,
      message: "Could not find the link."
    });
  }
  res.render("partials/links/dialog/delete", {
    layout: false,
    link: utils.getShortURL(link.address, link.domain).link,
    id: link.uuid
  });
}

async function confirmLinkBan(req, res) {
  const link = await query.link.find({
    uuid: req.query.id,
    ...(!req.user.admin && { user_id: req.user.id })
  });
  if (!link) {
    return res.render("partials/links/dialog/message", {
      message: "Could not find the link."
    });
  }
  res.render("partials/links/dialog/ban", {
    link: utils.getShortURL(link.address, link.domain).link,
    id: link.uuid
  });
}

async function confirmUserDelete(req, res) {
  const user = await query.user.find({ id: req.query.id });
  if (!user) {
    return res.render("partials/admin/dialog/message", {
      layout: false,
      message: "Could not find the user."
    });
  }
  res.render("partials/admin/dialog/delete_user", {
    layout: false,
    email: user.email,
    id: user.id
  });
}

async function confirmUserBan(req, res) {
  const user = await query.user.find({ id: req.query.id });
  if (!user) {
    return res.render("partials/admin/dialog/message", {
      layout: false,
      message: "Could not find the user."
    });
  }
  res.render("partials/admin/dialog/ban_user", {
    layout: false,
    email: user.email,
    id: user.id
  });
}

async function createUser(req, res) {
  res.render("partials/admin/dialog/create_user", {
    layout: false,
  });
}

async function addDomainAdmin(req, res) {
  res.render("partials/admin/dialog/add_domain", {
    layout: false,
  });
}

async function addDomainForm(req, res) {
  res.render("partials/settings/domain/add_form");
}

async function confirmDomainDelete(req, res) {
  const domain = await query.domain.find({
    uuid: req.query.id,
    user_id: req.user.id
  });
  if (!domain) {
    throw new utils.CustomError("Could not find the domain.", 400);
  }
  res.render("partials/settings/domain/delete", {
    ...utils.sanitize.domain(domain)
  });
}

async function confirmDomainBan(req, res) {
  const domain = await query.domain.find({
    id: req.query.id
  });
  if (!domain) {
    throw new utils.CustomError("Could not find the domain.", 400);
  }
  const hasUser = !!domain.user_id;
  const hasLink = await query.link.find({ domain_id: domain.id });
  res.render("partials/admin/dialog/ban_domain", {
    id: domain.id,
    address: domain.address,
    hasUser,
    hasLink,
  });
}

async function confirmDomainDeleteAdmin(req, res) {
  const domain = await query.domain.find({
    id: req.query.id
  });
  if (!domain) {
    throw new utils.CustomError("Could not find the domain.", 400);
  }
  const hasLink = await query.link.find({ domain_id: domain.id });
  res.render("partials/admin/dialog/delete_domain", {
    id: domain.id,
    address: domain.address,
    hasLink,
  });
}

async function getReportEmail(req, res) {
  if (!env.REPORT_EMAIL) {
    throw new utils.CustomError("No report email is available.", 400);
  }
  res.render("partials/report/email", {
    report_email_address: env.REPORT_EMAIL.replace("@", "[at]")
  });
}

async function getSupportEmail(req, res) {
  if (!env.CONTACT_EMAIL) {
    throw new utils.CustomError("No support email is available.", 400);
  }
  await utils.sleep(500);
  res.render("partials/support_email", {
    email: env.CONTACT_EMAIL,
  });
}

async function linkEdit(req, res) {
  const link = await query.link.find({
    uuid: req.params.id,
    ...(!req.user.admin && { user_id: req.user.id })
  });
  res.render("partials/links/edit", {
    ...(link && utils.sanitize.link_html(link)),
    domain: link.domain || env.DEFAULT_DOMAIN,
  });
}

async function linkEditAdmin(req, res) {
  const link = await query.link.find({
    uuid: req.params.id,
  });
  res.render("partials/admin/links/edit", {
    ...(link && utils.sanitize.link_html(link)),
    domain: link.domain || env.DEFAULT_DOMAIN,
  });
}

module.exports = {
  addDomainAdmin,
  addDomainForm,
  admin,
  banned,
  confirmDomainBan,
  confirmDomainDelete,
  confirmDomainDeleteAdmin,
  confirmLinkBan,
  confirmLinkDelete,
  confirmUserBan,
  confirmUserDelete,
  createAdmin,
  createUser,
  getReportEmail,
  getSupportEmail,
  homepage,
  linkEdit,
  linkEditAdmin,
  login,
  logout,
  notFound,
  report,
  resetPassword,
  resetPasswordSetNewPassword,
  settings,
  stats,
  terms,
  verifyChangeEmail,
  verify,
}
