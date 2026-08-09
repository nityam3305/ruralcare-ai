const GUJARATI_DIGITS = Object.freeze({
  "૦": "0", "૧": "1", "૨": "2", "૩": "3", "૪": "4",
  "૫": "5", "૬": "6", "૭": "7", "૮": "8", "૯": "9",
});

const GENERIC_PHRASES = [
  ["severe", ["ગંભીર", "વધારે", "તીવ્ર", "સખત", "गंभीर", "bahu vadhare"]],
  ["moderate", ["મધ્યમ", "મધ્યમસર", "मध्यम", "madhyam"]],
  ["mild", ["હળવો", "હળવી", "થોડો", "થોડી", "हल्का", "halvo", "thodo"]],
  ["days", ["દિવસ", "દિવસથી", "દિવસો", "दिन", "दिनों", "divas", "divas thi"]],
  ["hours", ["કલાક", "કલાકથી", "घंटे", "kalak", "kalak thi"]],
  ["weeks", ["અઠવાડિયું", "અઠવાડિયા", "અઠવાડિયાથી", "हफ्ते", "athvadiya"]],
  ["months", ["મહિનો", "મહિના", "મહિનાથી", "महीने", "mahina"]],
  ["not", [
    "નથી", "નહિ", "નહીં", "ના", "ન આવે", "ન થાય", "नहीं", "नही", "न",
    "nathi", "nahi", "nahin", "nai", "no", "never", "without",
  ]],
];

const CLAUSE_CONNECTORS = /\b(?:but|and|however|pan|parantu|magar|lekin|aur)\b|(?:પણ|પરંતુ|મગર|અને|लेकिन|मगर|और)/giu;

/* Matching-only Gujarati spacing variants reviewed for the symptom catalog. */
const GUJARATI_SPACING_VARIANTS = [
  [/પેટ\s+માં/gu, "પેટમાં"],
  [/છાતી\s+માં/gu, "છાતીમાં"],
  [/માથા\s+માં/gu, "માથામાં"],
  [/ઉલ્ટી\s+માં/gu, "ઉલ્ટીમાં"],
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replacePhrase(text, phrase, replacement) {
  const pattern = new RegExp(`(^|\\s)${escapeRegExp(phrase)}(?=\\s|$)`, "giu");
  return text.replace(pattern, (_, prefix) => `${prefix}${replacement}`);
}

export function normalizeClinicalText(value) {
  if (typeof value !== "string") return "";

  let text = value
    .normalize("NFKC")
    .replace(/[૦-૯]/g, (digit) => GUJARATI_DIGITS[digit])
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase()
    .replace(CLAUSE_CONNECTORS, " | ")
    .replace(/[।॥,.!?;:…]+/gu, " | ")
    .replace(/[^\p{L}\p{M}\p{N}\s|'/-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (const [canonical, variations] of GENERIC_PHRASES) {
    for (const variation of [...variations].sort((a, b) => b.length - a.length)) {
      text = replacePhrase(text, variation.normalize("NFKC").toLowerCase(), canonical);
    }
  }

  for (const [pattern, replacement] of GUJARATI_SPACING_VARIANTS) {
    text = text.replace(pattern, replacement);
  }

  return text.replace(/\s*\|\s*/g, " | ").replace(/\s+/g, " ").trim();
}

export function splitClinicalClauses(value) {
  return normalizeClinicalText(value).split("|").map((clause) => clause.trim()).filter(Boolean);
}
