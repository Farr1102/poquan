const filters = document.querySelector(".filters");
const query = document.querySelector("#query");
const domain = document.querySelector("#domain");
const count = document.querySelector("#count");
const empty = document.querySelector("#no-results");
const cards = Array.from(document.querySelectorAll(".card"), (element) => ({
  element,
  keywords: element.dataset.keywords.normalize("NFKC").toLowerCase(),
  domains: JSON.parse(element.dataset.domains),
}));

function filter() {
  const words = query.value.normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean);
  let matches = 0;
  for (const card of cards) {
    const visible = (!domain.value || card.domains.includes(domain.value))
      && words.every((word) => card.keywords.includes(word));
    card.element.hidden = !visible;
    if (visible) matches += 1;
  }
  count.value = `${matches} 个词条`;
  empty.hidden = matches !== 0;
}

filters.addEventListener("submit", (event) => event.preventDefault());
query.addEventListener("input", filter);
domain.addEventListener("change", filter);
filter();
filters.hidden = false;
