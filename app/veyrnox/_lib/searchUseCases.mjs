export function searchUseCases(groups, query) {
  const DASHES = /[-\u2010-\u2015]/g;
  const MARKS = /\p{M}/gu;

  const fold = (value) =>
    typeof value === "string"
      ? value.normalize("NFD").replace(MARKS, "").toLowerCase()
      : "";

  const searchable = (...parts) => {
    const text = parts.map(fold).join(" ");
    return `${text} ${text.replace(DASHES, "")}`;
  };

  const terms = fold(typeof query === "string" ? query : "")
    .split(/\s+/)
    .filter((term) => term.length > 0)
    .map((term) => ({ raw: term, joined: term.replace(DASHES, "") }))
    .filter((term) => term.joined.length > 0);

  const matchesAll = (text) =>
    terms.every(({ raw, joined }) => text.includes(raw) || text.includes(joined));

  if (!Array.isArray(groups)) return [];

  return groups
    .filter((group) => group && typeof group === "object")
    .map((group) => {
      const items = Array.isArray(group.items) ? group.items : [];
      const matched = items
        .filter((item) => item && typeof item === "object")
        .filter((item) => matchesAll(searchable(group.title, item.name, item.keywords)))
        .map((item) => ({ ...item }));
      return { ...group, items: matched };
    })
    .filter((group) => group.items.length > 0);
}
