const env = require("./env");

const cookieParser = require("cookie-parser");
const express = require("express");
const helmet = require("helmet");
const views = require("./views-engine");

const helpers = require("./handlers/helpers.handler");
const renders = require("./handlers/renders.handler");
const asyncHandler = require("./utils/asyncHandler");
const locals = require("./handlers/locals.handler");
const links = require("./handlers/links.handler");
const routes = require("./routes");
const utils = require("./utils");
const authentication = require("./authentication");


// run the cron jobs
// the app might be running in cluster mode (multiple instances) so run the cron job only on one cluster (the first one)
// NODE_APP_INSTANCE variable is added by pm2 automatically, if you're using something else to cluster your app, then make sure to set this variable
if (env.NODE_APP_INSTANCE === 0) {
  require("./cron");
}

// create express app
const app = express();

// this tells the express app that it's running behind a proxy server
// and thus it should get the IP address from the proxy server
if (env.TRUST_PROXY) {
  app.set("trust proxy", true);
}

app.use(helmet({ contentSecurityPolicy: false }));
// Mount auth before Express consumes the request body.
app.use(asyncHandler((req, res, next) =>
  req.path.startsWith("/api/session/") ? authentication.mount(req, res, next) : next()
));
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// serve static
app.use("/images", express.static("custom/images"));
app.use("/css", express.static("custom/css", { extensions: ["css"] }));
app.use(express.static("static"));

app.use(locals.isHTML);
app.use(locals.config);

// template engine / serve html

app.engine("hbs", views.render);
app.set("view engine", "hbs");
app.set("views", views.viewDirs);
utils.registerHandlebarsHelpers();

// if is custom domain, redirect to the set homepage
app.use(asyncHandler(links.redirectCustomDomainHomepage));

// render html pages
app.use("/", routes.render);

// handle api requests
app.use("/api/v2", routes.api);
app.use("/api", routes.api);

// finally, redirect the short link to the target
const protectedLinkLimit = helpers.rateLimit({ window: 60, limit: 10 });
app.get("/:id", (req, res, next) => {
  if (/^basic\s/i.test(req.get("Authorization") || "")) return protectedLinkLimit(req, res, next);
  return next();
}, asyncHandler(links.redirect));

// 404 pages that don't exist
app.get("*", asyncHandler(links.redirectMissingPath), renders.notFound);

// handle errors coming from above routes
app.use(helpers.error);
  
authentication.load().then(async ({ auth }) => {
  await auth.$context;
  app.listen(env.PORT, () => {
    console.log(`> Ready on http://localhost:${env.PORT}`);
  });
}).catch(error => {
  console.error("Failed to start Kutt authentication:", error.message);
  process.exit(1);
});
