import {
  extractSymptoms,
} from "./services/symptomExtractor.js";

const result =
  extractSymptoms({
    patientMessage:
      "I have had a severe fever for 3 days, weakness, but no cough.",

    existingSymptoms: [],
  });

console.dir(
  result,
  {
    depth: null,
  }
);