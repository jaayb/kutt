const query = require("../queries");
const utils = require("../utils");
const env = require("../env");
const catalog = require("../queries/catalog.queries");

function isHTML(req, res, next) {
  const accepts = req.accepts(["json", "html"]);
  req.isHTML = accepts === "html";
  next();
}

function noLayout(req, res, next) {
  res.locals.layout = null;
  next();
}

function viewTemplate(template) {
  return function (req, res, next) {
    req.viewTemplate = template;
    next();
  }
}

function config(req, res, next) {
  res.locals.default_domain = env.DEFAULT_DOMAIN;
  res.locals.default_short_base = utils.getShortURL("").url;
  res.locals.site_name = env.SITE_NAME;
  res.locals.contact_email = env.CONTACT_EMAIL;
  res.locals.server_ip_address = env.SERVER_IP_ADDRESS;
  res.locals.server_cname_address = env.SERVER_CNAME_ADDRESS;
  res.locals.disallow_registration = env.DISALLOW_REGISTRATION;
  res.locals.disallow_login_form = env.DISALLOW_LOGIN_FORM;
  res.locals.google_enabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  res.locals.oidc_enabled = env.OIDC_ENABLED;
  res.locals.oidc_button_text = env.OIDC_BUTTON_TEXT;
  res.locals.mail_enabled = env.MAIL_ENABLED;
  res.locals.report_email = env.REPORT_EMAIL;
  res.locals.custom_styles = utils.getCustomCSSFileNames();
  next();
}

async function user(req, res, next) {
  const user = req.user;
  res.locals.user = user;
  if (user) {
    const domains = await query.domain.get({ user_id: user.id });
    res.locals.domains = domains.map(domain => ({
      ...utils.sanitize.domain(domain),
      shortBase: utils.getShortURL("", domain.address).url,
      isLinkDefault: !domain.banned && domain.address === user.default_link_domain
    }));
    res.locals.selected_link_domain = domains.find(domain => !domain.banned && domain.address === user.default_link_domain)?.address;
  }
  next();
}

function newPassword(req, res, next) {
  res.locals.reset_password_token = req.body.reset_password_token;
  next();
}

async function createLink(req, res, next) {
  res.locals.show_advanced = !!req.body.show_advanced;
  if (typeof req.body.duplicate_link_source === "string") {
    res.locals.duplicate_link_source = req.body.duplicate_link_source;
    if (req.isHTML && req.user && req.body.duplicate_link_source && req.body.duplicate_page === "1") {
      res.locals.duplicatePage = true;
      res.set("Cache-Control", "private, no-store");
    }
  }
  if (req.isHTML && req.user) {
    res.locals.catalog = await catalog.options(req.user.id);
    return user(req, res, next);
  }
  next();
}

async function editLink(req, res, next) {
  res.locals.id = req.params.id;
  res.locals.class = "no-animation";
  const editorPage = req.isHTML && req.body.editor_page === "1";
  if (editorPage) {
    req.viewTemplate = "partials/links/edit_page_form";
    res.locals.editorPage = true;
    res.set("Cache-Control", "private, no-store");
  }
  if (req.isHTML && (editorPage || req.body.folder !== undefined || req.body.tags !== undefined)) {
    const link = await query.link.find({
      uuid: req.params.id,
      ...(!(editorPage && req.user.admin) && { user_id: req.user.id })
    });
    if (link) {
      const [organized] = await catalog.attachTags([link]);
      if (editorPage) {
        Object.assign(res.locals, utils.sanitize.link_html(organized), {
          shortBase: utils.getShortURL("", link.domain).url
        });
      }
      if (link.user_id === req.user.id) {
        Object.assign(res.locals, await catalog.editFields(req.user.id, organized));
      }
    }
  }
  next();
}

function protected(req, res, next) {
  res.locals.id = req.params.id;
  next();
}

function adminTable(req, res, next) {
  res.locals.query = {
    anonymous: req.query.anonymous,
    banned: req.query.banned,
    owner: req.query.owner,
    domain: req.query.domain,
    domains: req.query.domains,
    links: req.query.links,
    role: req.query.role,
    search: req.query.search,
    user: req.query.user,
    verified: req.query.verified,
  };
  next();
}

module.exports = {
  adminTable,
  config,
  createLink,
  editLink,
  isHTML,
  newPassword,
  noLayout,
  protected,
  user,
  viewTemplate,
}