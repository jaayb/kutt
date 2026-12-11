const { Router } = require("express");
const cors = require("cors");

const validators = require("../handlers/validators.handler");
const helpers = require("../handlers/helpers.handler");
const asyncHandler = require("../utils/asyncHandler");
const locals = require("../handlers/locals.handler");
const link = require("../handlers/links.handler");
const catalog = require("../handlers/catalog.handler");
const auth = require("../handlers/auth.handler");
const { importLinks } = require("../handlers/import.handler");
const env = require("../env");
const preview = require("../handlers/link-preview.handler");

const router = Router();

router.get(
  "/",
  locals.viewTemplate("partials/links/table"),
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  helpers.parseQuery,
  asyncHandler(link.get)
);

router.get(
  "/export",
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  helpers.parseQuery,
  asyncHandler(link.exportLinks)
);

router.get(
  "/admin",
  locals.viewTemplate("partials/admin/links/table"),
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  asyncHandler(auth.admin),
  helpers.parseQuery,
  locals.adminTable,
  asyncHandler(link.getAdmin)
);

router.post(
  "/",
  cors(),
  locals.viewTemplate("partials/shortener"),
  asyncHandler(auth.apikey),
  asyncHandler(env.DISALLOW_ANONYMOUS_LINKS ? auth.session : auth.sessionLoose),
  asyncHandler(locals.createLink),
  validators.createLink,
  asyncHandler(helpers.verify),
  asyncHandler(link.create)
);

router.get(
  "/draft-slug",
  asyncHandler(auth.session),
  asyncHandler(link.draftSlug)
);

router.post(
  "/preview",
  asyncHandler(auth.session),
  helpers.rateLimit({ window: 60, limit: 30 }),
  asyncHandler(preview.preview)
);

router.post(
  "/import",
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  helpers.rateLimit({ window: 60, limit: 5 }),
  asyncHandler(importLinks)
);

router.get(
  "/tags",
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  asyncHandler(catalog.tags)
);

router.get(
  "/folders",
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  asyncHandler(catalog.folders)
);

router.post(
  "/catalog",
  locals.viewTemplate("partials/links/catalog_error"),
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  asyncHandler(catalog.save)
);

router.patch(
  "/:id",
  locals.viewTemplate("partials/links/edit"),
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  asyncHandler(locals.editLink),
  validators.editLink,
  asyncHandler(helpers.verify),
  asyncHandler(link.edit)
);

router.patch(
  "/admin/:id",
  locals.viewTemplate("partials/links/edit"),
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  asyncHandler(auth.admin),
  asyncHandler(locals.editLink),
  validators.editLink,
  asyncHandler(helpers.verify),
  asyncHandler(link.editAdmin)
);

router.delete(
  "/:id",
  locals.viewTemplate("partials/links/dialog/delete"),
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  validators.deleteLink,
  asyncHandler(helpers.verify),
  asyncHandler(link.remove)
);

router.post(
  "/admin/ban/:id",
  locals.viewTemplate("partials/links/dialog/ban"),
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  asyncHandler(auth.admin),
  validators.banLink,
  asyncHandler(helpers.verify),
  asyncHandler(link.ban)
);

router.get(
  "/:id/stats",
  locals.viewTemplate("partials/stats"),
  asyncHandler(auth.apikey),
  asyncHandler(auth.session),
  validators.getStats,
  asyncHandler(helpers.verify),
  asyncHandler(link.stats)
);

router.post(
  "/:id/protected",
  locals.viewTemplate("partials/protected/form"),
  locals.protected,
  helpers.rateLimit({ window: 60, limit: 10 }),
  validators.redirectProtected,
  asyncHandler(helpers.verify),
  asyncHandler(link.redirectProtected)
);

router.post(
  "/report",
  locals.viewTemplate("partials/report/form"),
  auth.featureAccess([env.MAIL_ENABLED]),
  validators.reportLink,
  asyncHandler(helpers.verify),
  asyncHandler(link.report)
);


module.exports = router;
