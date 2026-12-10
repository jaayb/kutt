const { CustomError } = require("./index");

const sizes = [10, 20, 50];
const maxPage = 10_000;

function readClickPage({ page, limit }) {
  const number = page === undefined ? 1 : Number(page);
  const size = limit === undefined ? sizes[0] : Number(limit);
  if (!Number.isInteger(number) || number < 1 || number > maxPage) throw new CustomError("Choose a valid page.", 400);
  if (!sizes.includes(size)) throw new CustomError("Choose a valid page size.", 400);
  return { number, size };
}

function clickPager({ number, size }, hasNext, link) {
  return {
    pageSizes: sizes.map(option => ({ size: option, selected: option === size, ...link(1, option) })),
    previousPage: number > 1 && link(number - 1, size),
    nextPage: hasNext && number < maxPage && link(number + 1, size)
  };
}

module.exports = { readClickPage, clickPager };
