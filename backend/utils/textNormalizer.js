const GUJARATI_DIGITS = Object.freeze({
  "૦": "0", "૧": "1", "૨": "2", "૩": "3", "૪": "4",
  "૫": "5", "૬": "6", "૭": "7", "૮": "8", "૯": "9",
});

const GENERIC_PHRASES = [
  ["severe", ["bahu vadhare", "bau vadhare", "vadhaare", "vadhare"]],
  ["2-3 days", ["બે ત્રણ દિવસથી", "be tran divas thi", "2-3 din se", "2 3 din se"]],
  ["2 days", ["બે દિવસથી", "be divas thi", "दो दिन से", "दोन दिवसांपासून", "do din se"]],
  ["fever", ["ताप", "জ্বর", "காய்ச்சல்", "జ్వరం", "ಜ್ವರ"]],
  ["vomiting", ["उलटी", "বমি", "வாந்தி", "వాంతులు", "ವಾಂತಿ"]],
  ["weakness", ["अशक्तपणा", "দুর্বলতা", "பலவீனம்", "బలహీనంగా", "ದೌರ್ಬಲ್ಯ"]],
  ["headache", ["डोके दुख", "মাথা ব্যথা", "தலை வலி", "తల నొప్పి", "ತಲೆ ನೋವು"]],
  ["abdominal pain", ["pet ma dukhay", "पोट दुख", "வயிற்று வலி"]],
  ["breathing difficulty", ["saans leva ma taklif", "श्वास घ्यायला त्रास"]],
  ["chest pain", ["छातीत दुख"]],
  ["cough", ["खोकला", "কাশি", "இருமல்", "దగ్గు", "ಕೆಮ್ಮು"]],
  ["diarrhea", ["जुलाब", "ডায়রিয়া", "வயிற்றுப்போக்கு", "విరేచనాలు", "ಅತಿಸಾರ"]],
  ["severe", ["ગંભીર", "વધારે", "તીવ્ર", "સખત", "गंभीर", "bahu vadhare"]],
  ["moderate", ["મધ્યમ", "મધ્યમસર", "मध्यम", "madhyam"]],
  ["mild", ["હળવો", "હળવી", "થોડો", "થોડી", "हल्का", "halvo", "thodo"]],
  ["days", ["દિવસ", "દિવસથી", "દિવસો", "दिन", "दिनों", "divas", "divas thi"]],
  ["hours", ["કલાક", "કલાકથી", "घंटे", "kalak", "kalak thi"]],
  ["weeks", ["અઠવાડિયું", "અઠવાડિયા", "અઠવાડિયાથી", "हफ्ते", "athvadiya"]],
  ["months", ["મહિનો", "મહિના", "મહિનાથી", "महीने", "mahina"]],
  ["not", [
    "નથી", "નહિ", "નહીં", "ના", "ન આવે", "ન થાય", "नहीं", "नही", "न",
    "nathi", "nahi", "nahin", "nai", "no", "never", "without", "नहीं", "नाही", "নেই", "இல்லை", "లేవు", "ಇಲ್ಲ",
  ]],
  ["since yesterday", ["ગઈકાલથી", "કાલથી", "gaikale thi", "kal se", "कल से", "কাল থেকে", "நேற்று முதல்", "నిన్నటి నుండి", "ನಿನ್ನೆಯಿಂದ"]],
  ["since this morning", ["આજે સવારથી", "aaje savar thi"]],
  ["now", ["અત્યારે", "હવે", "atyare", "atiyare", "abhi", "अभी", "आता", "এখন", "இப்போது", "ఇప్పుడు", "ಈಗ"]],
  ["maybe", ["કદાચ", "શાયદ", "shayad", "शायद", "exact yaad nahi", "lagbhag", "around", "approximately", "बहुतेक", "হয়তো", "ஒருவேளை", "బహుశా", "ಬಹುಶಃ"]],
  ["breathing difficulty", ["saans ma taklif", "saans ki dikkat", "saans lene me problem", "breathing issue"]],
  ["headache", ["mathu dukhe", "mathu dukh che"]],
  ["severe headache", ["mathu bau dukhe", "mathu bahu dukhe"]],
  ["mild abdominal pain", ["પેટમાં થોડું દુખે", "પેટ મા થોડું દુખે"]],
  ["severe fever", ["mane bau taav che", "mane bahu taav che"]],
  ["mild breathing difficulty", ["saans lene me thodi problem", "saans lene me halki problem"]],
  ["severe dizziness", ["bahut chakkar", "bau chakkar"]],
  ["chest pain", ["છાતીમાં દુખતું", "chest pain start hua"]],
  ["abdominal pain", ["pet dard"]],
  ["days", ["din", "din se"]],
  ["long time", ["ઘણા સમયથી", "ghana samay thi"]],
  ["mild", ["થોડું થોડું", "thodu thodu"]],
  ["severe", ["बहुत तेज", "bahut tez"]],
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
