const { Router } = require("express");

const helpers = require("../handlers/helpers.handler");
const renders = require("../handlers/renders.handler");
const catalog = require("../handlers/catalog.handler");
const asyncHandler = require("../utils/asyncHandler");
const locals = require("../handlers/locals.handler");
const auth = require("../handlers/auth.handler");
const env = require("../env");
const domains = require("../handlers/domains.handler");
const validators = require("../handlers/validators.handler");

const router = Router();

// pages
router.get(
  "/",
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(helpers.adminSetup),
  asyncHandler(locals.user), 
  asyncHandler(renders.homepage)
);

router.get(
  "/dashboard/links",
  asyncHandler(auth.sessionPage),
  asyncHandler(locals.user),
  asyncHandler(renders.linksPage)
);

router.get(
  "/login", 
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(helpers.adminSetup),
  asyncHandler(renders.login)
);

router.get("/login/oidc", (req, res) => res.redirect("/login"));

router.get("/logout", asyncHandler(renders.logout));

router.get(
  "/create-admin", 
  asyncHandler(renders.createAdmin)
);

router.get(
  "/404", 
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(locals.user),
  asyncHandler(renders.notFound)
);

router.get(
  "/manage/links/:section?",
  asyncHandler(auth.sessionPage),
  asyncHandler(locals.user),
  asyncHandler(catalog.page)
);

router.get(
  "/settings",
  asyncHandler(auth.sessionPage),
  asyncHandler(locals.user),
  asyncHandler(renders.settings)
);

router.get(
  "/admin",
  asyncHandler(auth.sessionPage),
  asyncHandler(auth.admin),
  asyncHandler(locals.user),
  asyncHandler(renders.admin)
);

router.get("/admin/domains",
  asyncHandler(auth.sessionPage), asyncHandler(auth.admin), asyncHandler(locals.user),
  (req, res) => res.set("Referrer-Policy", "same-origin").render("admin", { title: "Domains", showDomains: true })
);
router.get("/admin/domains/help",
  asyncHandler(auth.sessionPage), asyncHandler(auth.admin), asyncHandler(locals.user),
  (req, res) => res.render("domain_help", { title: "Domains help" })
);
router.get("/admin/domains/new",
  asyncHandler(auth.sessionPage), asyncHandler(auth.admin), asyncHandler(locals.user),
  (req, res) => res.set("Referrer-Policy", "same-origin").render("admin", { title: "Domains", showDomains: true, openDomainAdd: true })
);
router.post("/admin/domains/new",
  asyncHandler(auth.sessionPage), asyncHandler(auth.admin), asyncHandler(locals.user),
  domains.domainForm, locals.viewTemplate("admin"), validators.addDomainAdmin,
  (req, res, next) => {
    Object.assign(res.locals, {
      title: "Domains", showDomains: true, openDomainAdd: true,
      address: req.body.address, homepage: req.body.homepage, missing_redirect: req.body.missing_redirect
    });
    next();
  },
  asyncHandler(helpers.verify), asyncHandler(domains.addAdminPage)
);
router.get("/admin/domains/:id",
  asyncHandler(auth.sessionPage), asyncHandler(auth.admin), asyncHandler(locals.user),
  helpers.rateLimit({ window: 60, limit: 30 }), asyncHandler(domains.details)
);
router.post("/admin/domains/:id",
  asyncHandler(auth.sessionPage), asyncHandler(auth.admin), domains.domainForm,
  asyncHandler(domains.saveSettings)
);
router.post("/admin/domains/:id/hostname",
  asyncHandler(auth.sessionPage), asyncHandler(auth.admin), domains.domainForm,
  asyncHandler(domains.renameDomain)
);
router.post("/admin/domains/:id/connect",
  asyncHandler(auth.sessionPage), asyncHandler(auth.admin), domains.domainForm,
  helpers.rateLimit({ window: 60, limit: 10 }), asyncHandler(domains.connectDomain)
);

router.get(
  "/stats",
  asyncHandler(auth.sessionPage),
  asyncHandler(locals.user),
  asyncHandler(renders.stats)
);

router.get(
  "/banned",
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(locals.user),
  asyncHandler(renders.banned)
);

router.get(
  "/report",
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(locals.user),
  asyncHandler(renders.report)
);

router.get(
  "/reset-password",
  auth.featureAccessPage([env.MAIL_ENABLED]),
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(locals.user),
  asyncHandler(renders.resetPassword)
);

router.get(
  "/reset-password/:resetPasswordToken",
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(locals.user),
  asyncHandler(renders.resetPasswordSetNewPassword)
);

router.get(
  "/verify-email/:changeEmailToken",
  asyncHandler(auth.changeEmail),
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(locals.user),
  asyncHandler(renders.verifyChangeEmail)
);

router.get(
  "/verify/:verificationToken",
  asyncHandler(auth.verify),
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(locals.user),
  asyncHandler(renders.verify)
);

router.get(
  "/terms",
  asyncHandler(auth.sessionLoosePage),
  asyncHandler(locals.user),
  asyncHandler(renders.terms)
);

// partial renders
router.get(
  "/confirm-link-delete", 
  locals.noLayout,
  asyncHandler(auth.session),
  asyncHandler(renders.confirmLinkDelete)
);

router.get(
  "/confirm-link-ban", 
  locals.noLayout,
  locals.viewTemplate("partials/links/dialog/message"),
  asyncHandler(auth.session),
  asyncHandler(auth.admin), 
  asyncHandler(renders.confirmLinkBan)
);

router.get(
  "/confirm-user-delete", 
  locals.noLayout,
  asyncHandler(auth.session),
  asyncHandler(auth.admin), 
  asyncHandler(renders.confirmUserDelete)
);

router.get(
  "/confirm-user-ban", 
  locals.noLayout,
  asyncHandler(auth.session),
  asyncHandler(auth.admin), 
  asyncHandler(renders.confirmUserBan)
);

router.get(
  "/create-user", 
  locals.noLayout,
  asyncHandler(auth.session),
  asyncHandler(auth.admin), 
  asyncHandler(renders.createUser)
);

router.get(
  "/add-domain", 
  locals.noLayout,
  asyncHandler(auth.session),
  asyncHandler(auth.admin), 
  asyncHandler(renders.addDomainAdmin)
);


router.get(
  "/confirm-domain-ban", 
  locals.noLayout,
  asyncHandler(auth.session),
  asyncHandler(auth.admin), 
  asyncHandler(renders.confirmDomainBan)
);


router.get(
  "/confirm-domain-delete-admin", 
  locals.noLayout,
  asyncHandler(auth.session),
  asyncHandler(auth.admin), 
  asyncHandler(renders.confirmDomainDeleteAdmin)
);

router.get(
  "/link/edit/:id",
  asyncHandler(auth.sessionPage),
  asyncHandler(locals.user),
  asyncHandler(renders.linkEdit)
);

router.get(
  "/link/duplicate/:id",
  asyncHandler(auth.sessionPage),
  asyncHandler(locals.user),
  asyncHandler(renders.linkDuplicate)
);

router.get(
  "/admin/link/edit/:id",
  locals.noLayout,
  asyncHandler(auth.session),
  asyncHandler(auth.admin), 
  asyncHandler(renders.linkEditAdmin)
);

router.get(
  "/add-domain-form", 
  locals.noLayout,
  asyncHandler(auth.session),
  asyncHandler(renders.addDomainForm)
);

router.get(
  "/confirm-domain-delete", 
  locals.noLayout,
  locals.viewTemplate("partials/settings/domain/delete"),
  asyncHandler(auth.session),
  asyncHandler(renders.confirmDomainDelete)
);

router.get(
  "/get-report-email", 
  locals.noLayout,
  locals.viewTemplate("partials/report/email"),
  asyncHandler(renders.getReportEmail)
);

router.get(
  "/get-support-email", 
  locals.noLayout,
  locals.viewTemplate("partials/support_email"),
  asyncHandler(renders.getSupportEmail)
);

module.exports = router;
