import dishes from "../twiggy_genie_v1/dishes.json" with { type: "json" };
// Local nearest-neighbour intent model. Only search preferences can be predicted.
const examples = {
  hot: [
    "very hot and fiery",
    "turn up the heat",
    "burn my tongue",
    "lots of chilli",
    "extra mirchi",
    "tez mirch wala",
    "fiery flavours",
  ],
  gentle: [
    "easy on the stomach",
    "go easy on the chilli",
    "keep the heat low",
    "no heat please",
    "nothing hot",
    "no chilli",
    "bina mirchi",
    "mirchi kam",
  ],
  sweet: [
    "sugar craving",
    "a sugary treat",
    "end on a sweet note",
    "mithai khani hai",
    "kuch meetha",
    "sweet tooth",
  ],
  fast: [
    "i am in a hurry",
    "as soon as possible",
    "deliver asap",
    "i am running late",
    "jaldi bhejo",
    "fatafat khana",
    "shortest delivery time",
  ],
  healthy: [
    "watching my calories",
    "low calorie meal",
    "high protein",
    "something nutritious",
    "gym diet",
    "balanced meal",
  ],
  cheap: [
    "easy on my wallet",
    "cheapest meal",
    "something affordable",
    "sasta khana",
    "cheap food",
    "save money",
    "budget friendly",
  ],
  browse: [
    "show options",
    "what is available",
    "what can i get",
    "show me the menu",
    "give me choices",
    "what do you have",
    "kya milega",
  ],
};
function tokens(text) {
  return new Set(
    text
      .toLowerCase()
      .split(/\W+/)
      .filter(
        (w) =>
          w.length > 1 &&
          !/^(a|an|the|to|my|on|i|am|and|me|please|something|food|khana|meal|for|kuch|in|is|of|wala)$/.test(
            w,
          ),
      ),
  );
}
const train = Object.entries(examples).flatMap(([label, rows]) =>
  rows.map((row) => ({ label, terms: tokens(row) })),
);
const names = [
  ...new Set(dishes.map((d) => d.name.split(" (")[0].toLowerCase())),
].sort((a, b) => b.length - a.length);
export function dishName(t) {
  return names.find((n) =>
    (" " + t.replace(/[^\w ]/g, " ") + " ").includes(" " + n + " "),
  );
}
export function predict(text) {
  const input = tokens(text);
  let scores = {};
  for (let { label, terms } of train) {
    let shared = [...terms].filter((w) => input.has(w)).length;
    let score = shared / Math.sqrt(Math.max(1, terms.size * input.size));
    scores[label] = Math.max(scores[label] || 0, score);
  }
  const [[label, best], [, next]] = Object.entries(scores).sort(
    (a, b) => b[1] - a[1],
  );
  return best >= 0.48 && best - next > 0.09 ? label : null;
}
