const query = require("../queries");
const clicks = require("../queries/click.queries");
const catalog = require("../queries/catalog.queries");
const conversion = require("../queries/conversion.queries");
const mapLocations = require("../utils/map-locations");
const { readClickPage, clickPager } = require("../utils/click-pagination");
const { sendCsv } = require("../utils/csv-export");
const utils = require("../utils");
const { reportRange, dayMs } = require("../utils/report-range");
const env = require("../env");
const authentication = require("../authentication");

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", timeZone: "UTC" });

/** 
*
* PAGES
*
**/

function homepage(req, res) {
  if (req.user) return statsOverview(req, res);
  if (env.DISALLOW_ANONYMOUS_LINKS) return res.redirect("/login");
  return res.render("homepage", { title: "Free modern URL shortener" });
}

async function linksPage(req, res) {
  const [data, folder] = await Promise.all([
    catalog.options(req.user.id), catalog.folderFor(req.user.id, req.query.folder)
  ]);
  const tag = catalog.filterTag(req.query.tag);
  const linkCatalog = {
    ...data,
    folders: data.folders.map(item => ({ ...item, selected: item.id === folder?.id })),
    tags: data.tags.map(item => ({ ...item, selected: item.name === tag }))
  };
  return res.render("homepage", { title: "Links", catalog: linkCatalog });
}

async function login(req, res) {
  if (req.user) {
    res.redirect("/");
    return;
  }
  
  let totpSetup = false;
  if (!env.DISALLOW_LOGIN_FORM && req.query.totp === "setup") {
    const result = await authentication.session(req, res);
    if (result?.session.enrollmentOnly && result.user?.twoFactorEnabled) return res.redirect("/logout");
    totpSetup = Boolean(result?.session.enrollmentOnly);
  }
  res.set("Cache-Control", "no-store");
  res.render("login", {
    title: "Sign in",
    totpSetup,
    totpChallenge: !env.DISALLOW_LOGIN_FORM && req.query.totp === "verify",
    auth_error: req.query.auth_error === "provider"
  });
}

async function logout(req, res) {
  await authentication.logout(req, res);
  res.set("Cache-Control", "no-store");
  return res.redirect(env.DISALLOW_ANONYMOUS_LINKS ? "/login" : "/");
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
    title: "Settings",
    totpEnabled: req.user.twoFactorEnabled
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

async function reportingScope(req) {
  const userId = req.user.id;
  const { domain, folder, tag, link, dimension, value, visitor } = req.query;
  const range = reportRange(req.query);
  if ((dimension && !clicks.dimensions.some(item => item.column === dimension)) ||
      (dimension && (typeof value !== "string" || !value.trim() || value.length > 255)) ||
      (visitor && !clicks.visitorTypes.some(item => item.value === visitor))) {
    throw new utils.CustomError("Choose a valid report filter.", 400);
  }
  if (link && (typeof link !== "string" || !/^[a-f0-9-]{36}$/i.test(link))) {
    throw new utils.CustomError("Link could not be found.", 404);
  }
  const [selectedDomain, selectedFolder, selectedLink] = await Promise.all([
    reportingDomain(userId, domain), catalog.folderFor(userId, folder),
    link ? query.link.find({ uuid: link, user_id: userId }) : undefined
  ]);
  if (link && !selectedLink) throw new utils.CustomError("Link could not be found.", 404);
  const selectedTag = catalog.filterTag(tag);
  const scope = {
    domainId: selectedDomain?.id, folderId: selectedFolder?.id, tag: selectedTag,
    linkId: selectedLink?.id, dimension: dimension || undefined, value: dimension ? value.trim() : undefined,
    visitor: visitor || undefined, range
  };
  const params = {
    ...range.params,
    ...(selectedDomain && { domain: selectedDomain.uuid }),
    ...(selectedFolder && { folder: String(selectedFolder.id) }),
    ...(selectedTag && { tag: selectedTag }),
    ...(selectedLink && { link: selectedLink.uuid }),
    ...(scope.dimension && { dimension: scope.dimension, value: scope.value }),
    ...(scope.visitor && { visitor: scope.visitor })
  };
  return { scope, params, selectedLink, selectedDomain, selectedFolder };
}

function reportUrl(params, changes = {}) {
  return "/stats?" + new URLSearchParams({ ...params, ...changes });
}

async function reportFields(userId, filters) {
  const { scope, selectedLink, selectedDomain } = filters;
  const [domains, data] = await Promise.all([
    query.domain.get({ user_id: userId }).select("uuid", "address").orderBy("address"),
    catalog.options(userId)
  ]);
  return {
    range: scope.range.fields,
    retentionDays: clicks.retentionDays,
    linkUuid: selectedLink?.uuid,
    linkLabel: selectedLink && utils.getShortURL(selectedLink.address, selectedLink.domain).link,
    value: scope.value || "",
    domains: domains.map(item => ({ ...item, selected: item.uuid === selectedDomain?.uuid })),
    folders: data.folders.map(item => ({ ...item, selected: item.id === scope.folderId })),
    tags: data.tags.map(item => ({ ...item, selected: item.name === scope.tag })),
    dimensions: clicks.dimensions.map(item => ({ ...item, selected: item.column === scope.dimension })),
    visitorTypes: clicks.visitorTypes.map(item => ({ ...item, selected: item.value === scope.visitor }))
  };
}

async function statsOverview(req, res) {
  const userId = req.user.id;
  const filters = await reportingScope(req);
  const { scope, params } = filters;
  const { range } = scope;
  const structurallyFiltered = { ...scope, dimension: undefined, value: undefined, visitor: undefined };
  const previous = range.start === undefined ? undefined : {
    start: range.start - (range.end - range.start), end: range.start
  };
  const [data, historical, fields, conversions, previousTotal, changes, geographicRows] = await Promise.all([
    clicks.overview(userId, scope),
    query.visit.overview(userId, structurallyFiltered),
    reportFields(userId, filters),
    conversion.overview(userId, scope),
    previous && clicks.totals(userId, { ...scope, range: previous }),
    previous && clicks.linkChanges(userId, scope, previous),
    clicks.locations(userId, scope)
  ]);
  const streamUrl = reportUrl(params, { view: "clicks" });
  const breakdowns = data.reports.map(report => ({
    ...report,
    rows: report.rows.map(row => ({
      ...row,
      href: reportUrl(params, { view: "clicks", dimension: report.column, value: row.value })
    }))
  }));
  breakdowns.unshift(
    { column: "folder", label: "Top folders", rows: data.folders.map(row => ({
      ...row, href: reportUrl(params, { view: "clicks", folder: row.id })
    })) },
    { column: "tag", label: "Top tags", rows: data.tags.map(row => ({
      ...row, href: reportUrl(params, { view: "clicks", tag: row.value })
    })) }
  );
  const trackedReports = [
    { column: "link", label: "Top links", rows: historical.topLinks.map(row => ({
      ...row, href: reportUrl(params, { view: "clicks", link: row.linkUuid })
    })) },
    ...Object.entries({
      referrer: ["Top referrers", "referrer_host"], country: ["Top countries", "country"],
      browser: ["Top browsers", "browser"], os: ["Top operating systems", "os"]
    }).map(([key, [label, dimension]]) => ({
      column: dimension, label,
      rows: historical.stats[key].filter(row => row.value > 0).slice(0, 10).map(row => {
        const value = key === "country" && row.name.length === 2 ? row.name.toUpperCase() : row.name;
        return {
          value,
          total: row.value,
          href: value.toLowerCase() === "unknown" ? undefined : reportUrl(params, {
            view: "clicks", dimension,
            value: key === "referrer" && value.toLowerCase() === "direct" ? "(direct)" : value
          })
        };
      })
    }))
  ];
  const showHistorical = !scope.dimension && !scope.visitor;
  const recordedByDimension = new Map(breakdowns.map(report => [report.column, report]));
  const trackedByDimension = new Map(showHistorical ? trackedReports.map(report => [report.column, report]) : []);
  const dashboardCards = [
    ["links", "Link performance", [["link", "Short links"], ["folder", "Folders"], ["tag", "Tags"]]],
    ["sources", "Traffic sources", [
      ["referrer_host", "Referrers"], ["social_referrer", "Social"], ["utm_source", "UTM source"],
      ["utm_medium", "Medium"], ["utm_campaign", "Campaign"], ["utm_content", "Content"], ["utm_term", "Term"]
    ]],
    ["locations", "Locations", [["country", "Countries"], ["region", "States and regions"], ["city", "Cities"]]],
    ["technology", "Technology", [["browser", "Browsers"], ["os", "Operating systems"]]]
  ].map(([id, title, tabs]) => ({
    id, title, tabs: tabs.flatMap(([key, label]) => {
      const tracked = trackedByDimension.get(key);
      const recorded = recordedByDimension.get(key);
      const report = tracked || recorded;
      return report ? [{ key, label, metric: tracked ? "Tracked visits" : "Click stream", report }] : [];
    })
  }));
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
  const minimumStep = Math.max(1, Math.ceil(peak / 4));
  const magnitude = 10 ** Math.floor(Math.log10(minimumStep));
  const step = [1, 2, 5, 10].find(value => value * magnitude >= minimumStep) * magnitude;
  const activity = buckets.map(bucket => {
    const start = Date.parse(bucket.date);
    const last = Math.min(range.end, start + stepDays * dayMs) - dayMs;
    return {
      ...bucket,
      intervalLabel: last === start ? bucket.date :
        bucket.date + " to " + new Date(last).toISOString().slice(0, 10)
    };
  });
  const comparisons = previous && {
    total: previousTotal,
    delta: data.totalClicks - previousTotal,
    start: new Date(previous.start).toISOString().slice(0, 10),
    end: new Date(previous.end - dayMs).toISOString().slice(0, 10),
    links: changes.filter(row => row.delta).map(row => ({
      ...row, href: reportUrl(params, { view: "clicks", link: row.linkUuid })
    }))
  };
  const trafficTotals = [
    ["Logged redirects", data.totalClicks, params.visitor || ""],
    ["Browser-like", data.browserClicks, "browser"],
    ["Link previews", data.previewClicks, "preview"],
    ["Suspected bots", data.botClicks, "bot"],
    ["Unclassified", data.unknownClicks, "unknown"]
  ].map(([label, total, visitor]) => ({
    label, total,
    href: reportUrl(params, { view: "clicks", visitor })
  }));
  res.setHeader("Cache-Control", "private, no-store");
  return res.render("stats_overview", {
    ...fields, title: "Dashboard", dashboardCards, streamUrl, activity, axisMax: 4 * step, axisStep: step, comparisons,
    geographicPoints: mapLocations(geographicRows, (dimension, value) =>
      reportUrl(params, { view: "clicks", dimension, value })),
    trafficTotals, conversions, showHistorical,
    lifetimeTotal: historical.lifetimeTotal, recentTotal: historical.recentTotal,
    startLabel: shortDate.format(first), endLabel: shortDate.format(range.end - dayMs),
    bucketDays: stepDays > 1 && stepDays,
  });
}

async function clickStream(req, res) {
  const userId = req.user.id;
  const filters = await reportingScope(req);
  const { scope, params } = filters;
  if (req.query.export === "csv") {
    async function* rows() {
      for await (const row of clicks.exportRows(userId, scope)) {
        yield [row.shortLink, row.clicked_at, row.referrer, row.country, row.browser, row.os, row.method,
          row.trafficLabel, row.utm_source, row.utm_medium, row.utm_campaign, row.utm_content, row.utm_term, row.region, row.city];
      }
    }
    return sendCsv(res, "kutt-clicks.csv", [
      "Short link", "Time (UTC)", "Referrer", "Country", "Browser", "Operating system", "Method", "Visitor type",
      "UTM source", "UTM medium", "UTM campaign", "UTM content", "UTM term", "State / region", "City"
    ], rows());
  }
  const page = readClickPage(req.query);
  const [{ rows, hasNext }, fields] = await Promise.all([
    clicks.stream(userId, scope, page.number, page.size), reportFields(userId, filters)
  ]);
  const pageLink = (page, limit) => ({ href: reportUrl(params, { view: "clicks", page, limit }) });
  res.setHeader("Cache-Control", "private, no-store");
  return res.render("clicks", {
    ...fields, title: "Click stream", recentClicks: rows, showLink: true,
    overviewUrl: "/?" + new URLSearchParams(params),
    exportUrl: reportUrl(params, { view: "clicks", export: "csv" }),
    pageSize: page.size,
    ...clickPager(page, hasNext, pageLink, rows.length)
  });
}

async function stats(req, res) {
  if (req.query.view === "clicks") return clickStream(req, res);
  if (req.query.id === undefined) return statsOverview(req, res);
  const clickPage = readClickPage({ page: req.query.click_page, limit: req.query.click_limit });
  const params = new URLSearchParams({ click_page: clickPage.number, click_limit: clickPage.size });
  const id = typeof req.query.id === "string" ? req.query.id : "";
  const statsUrl = "/api/links/" + encodeURIComponent(id) + "/stats?" + params;
  res.render("stats", { title: "Stats", statsUrl });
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
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return res.sendStatus(404);
  }
  const link = await query.link.find({
    uuid: req.params.id,
    ...(!req.user.admin && { user_id: req.user.id })
  });
  if (!link) return res.sendStatus(404);
  const [organized] = await catalog.attachTags([link]);
  const fromAdmin = req.user.admin && req.query.from === "admin";
  res.set("Cache-Control", "private, no-store");
  res.render("link_edit_page", {
    title: "Edit link",
    editorPage: true,
    backUrl: fromAdmin ? "/admin" : "/dashboard/links",
    ...utils.sanitize.link_html(organized),
    shortBase: utils.getShortURL("", link.domain).url,
    ...(link.user_id === req.user.id && await catalog.editFields(req.user.id, organized)),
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
  linksPage,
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
