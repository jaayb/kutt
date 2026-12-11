const query = require("./queries");
const utils = require("./utils");

// check and delete links 30 secoonds
setInterval(function () {
  query.link.batchRemove({ expire_in: ["<", utils.dateToUTC(new Date())] }).catch();
}, 30_000);

const { removeExpired } = require("./queries/click.queries");

function purgeClicks() {
  removeExpired().catch(() => console.error("Could not expire old click details."));
}

purgeClicks();
setInterval(purgeClicks, 3_600_000);
