const fs = require("node:fs");
const path = require("node:path");
const handlebars = require("handlebars").create();

const viewDirs = [path.join(__dirname, "../custom/views"), path.join(__dirname, "views")];
const layout = viewDirs.map(dir => path.join(dir, "layout.hbs")).find(file => fs.existsSync(file));
const templates = new Map();

function template(file, cache) {
  if (cache && templates.has(file)) return templates.get(file);
  const compiled = handlebars.compile(fs.readFileSync(file, "utf8"));
  if (cache) templates.set(file, compiled);
  return compiled;
}

function render(file, locals, done) {
  let html;
  try {
    const context = { ...locals };
    const cache = process.env.NODE_ENV === "production";
    const body = template(file, cache)(context);
    context.body = body;
    html = locals.layout === null || locals.layout === false ? body : template(layout, cache)(context);
  } catch (error) {
    return done(error);
  }
  return done(null, html);
}

function registerPartials() {
  for (const viewDir of [...viewDirs].reverse()) {
    const partials = path.join(viewDir, "partials");
    if (!fs.existsSync(partials)) continue;
    for (const file of fs.readdirSync(partials, { recursive: true, withFileTypes: true })) {
      if (!file.isFile() || path.extname(file.name) !== ".hbs") continue;
      const fullPath = path.join(file.parentPath, file.name);
      const name = path.relative(partials, fullPath).split(path.sep).join("/").slice(0, -4);
      handlebars.registerPartial(name, fs.readFileSync(fullPath, "utf8"));
    }
  }
}

module.exports = { handlebars, viewDirs, render, registerPartials };
