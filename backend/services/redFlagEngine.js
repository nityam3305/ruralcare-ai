const RED_FLAG_LEVELS = {
  none: 0,
  review: 1,
  urgent: 2,
  critical: 3,
};

function isObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function normalizeSeverity(value) {
  return cleanString(value)
    .toLowerCase();
}

function toNumber(value) {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  const numericValue =
    Number(value);

  return Number.isFinite(
    numericValue
  )
    ? numericValue
    : null;
}

function getPresentSymptoms(
  symptoms
) {
  if (!Array.isArray(symptoms)) {
    return [];
  }

  return symptoms.filter(
    (symptom) =>
      isObject(symptom) &&
      symptom.present !== false &&
      cleanString(symptom.id)
  );
}

function findSymptom(
  symptoms,
  symptomId
) {
  return symptoms.find(
    (symptom) =>
      symptom.id === symptomId
  ) || null;
}

function getAttributes(
  symptom
) {
  return isObject(
    symptom?.attributes
  )
    ? symptom.attributes
    : {};
}

function createFlag({
  code,
  level,
  title,
  reason,
  symptomId = null,
  vital = null,
}) {
  return {
    code,
    level,
    title,
    reason,
    symptomId,
    vital,
  };
}

function addFlag(
  flags,
  flag
) {
  const alreadyExists =
    flags.some(
      (existingFlag) =>
        existingFlag.code ===
        flag.code
    );

  if (!alreadyExists) {
    flags.push(flag);
  }
}

function evaluateOxygen(
  vitals,
  flags
) {
  const oxygen =
    toNumber(
      vitals?.oxygen ??
      vitals?.oxygenSaturation ??
      vitals?.spo2 ??
      vitals?.spO2
    );

  if (
    oxygen === null
  ) {
    return;
  }

  if (
    oxygen < 90
  ) {
    addFlag(
      flags,
      createFlag({
        code:
          "oxygen-below-90",

        level:
          "critical",

        title:
          "Critically low oxygen saturation",

        reason:
          `Recorded oxygen saturation is ${oxygen}%. Immediate nurse review is required.`,

        vital: {
          name:
            "oxygenSaturation",

          value:
            oxygen,

          unit:
            "%",
        },
      })
    );
  }
}

function evaluateBreathingDifficulty(
  symptoms,
  flags
) {
  const symptom =
    findSymptom(
      symptoms,
      "breathingDifficulty"
    );

  if (!symptom) {
    return;
  }

  const severity =
    normalizeSeverity(
      symptom.severity
    );

  if (
    severity === "severe"
  ) {
    addFlag(
      flags,
      createFlag({
        code:
          "severe-breathing-difficulty",

        level:
          "critical",

        title:
          "Severe breathing difficulty",

        reason:
          "The patient reported severe difficulty breathing.",

        symptomId:
          symptom.id,
      })
    );

    return;
  }

  addFlag(
    flags,
    createFlag({
      code:
        "breathing-difficulty",

      level:
        "urgent",

      title:
        "Breathing difficulty reported",

      reason:
        "The patient reported breathing difficulty and requires prompt nurse review.",

      symptomId:
        symptom.id,
    })
  );
}

function evaluateChestPain(
  symptoms,
  flags
) {
  const symptom =
    findSymptom(
      symptoms,
      "chestPain"
    );

  if (!symptom) {
    return;
  }

  const severity =
    normalizeSeverity(
      symptom.severity
    );

  addFlag(
    flags,
    createFlag({
      code:
        severity === "severe"
          ? "severe-chest-pain"
          : "chest-pain",

      level:
        severity === "severe"
          ? "critical"
          : "urgent",

      title:
        severity === "severe"
          ? "Severe chest pain"
          : "Chest pain reported",

      reason:
        severity === "severe"
          ? "The patient reported severe chest pain."
          : "The patient reported chest pain and requires prompt nurse review.",

      symptomId:
        symptom.id,
    })
  );
}

function evaluateCoughingBlood(
  symptoms,
  flags
) {
  const symptom =
    findSymptom(
      symptoms,
      "cough"
    );

  if (!symptom) {
    return;
  }

  const attributes =
    getAttributes(
      symptom
    );

  if (
    attributes.blood === true
  ) {
    addFlag(
      flags,
      createFlag({
        code:
          "coughing-blood",

        level:
          "urgent",

        title:
          "Blood reported with cough",

        reason:
          "The patient reported coughing up blood.",

        symptomId:
          symptom.id,
      })
    );
  }
}

function evaluateFainting(
  symptoms,
  flags
) {
  const symptom =
    findSymptom(
      symptoms,
      "dizziness"
    );

  if (!symptom) {
    return;
  }

  const attributes =
    getAttributes(
      symptom
    );

  if (
    attributes.falls === true ||
    attributes.fainted === true ||
    attributes.lossOfConsciousness ===
      true
  ) {
    addFlag(
      flags,
      createFlag({
        code:
          "fainting-or-fall",

        level:
          "urgent",

        title:
          "Fainting or fall reported",

        reason:
          "The patient reported fainting, loss of consciousness, or falling with dizziness.",

        symptomId:
          symptom.id,
      })
    );
  }
}

function evaluateCombinedSymptoms(
  symptoms,
  flags
) {
  const chestPain =
    findSymptom(
      symptoms,
      "chestPain"
    );

  const breathingDifficulty =
    findSymptom(
      symptoms,
      "breathingDifficulty"
    );

  if (
    chestPain &&
    breathingDifficulty
  ) {
    addFlag(
      flags,
      createFlag({
        code:
          "chest-pain-with-breathing-difficulty",

        level:
          "critical",

        title:
          "Chest pain with breathing difficulty",

        reason:
          "Chest pain and breathing difficulty were reported together.",

        symptomId:
          "chestPain",
      })
    );
  }
}

function getHighestLevel(
  flags
) {
  let highestLevel =
    "none";

  for (
    const flag of flags
  ) {
    const currentScore =
      RED_FLAG_LEVELS[
        flag.level
      ] || 0;

    const highestScore =
      RED_FLAG_LEVELS[
        highestLevel
      ] || 0;

    if (
      currentScore >
      highestScore
    ) {
      highestLevel =
        flag.level;
    }
  }

  return highestLevel;
}

function sortFlags(
  flags
) {
  return [
    ...flags,
  ].sort(
    (
      first,
      second
    ) =>
      (
        RED_FLAG_LEVELS[
          second.level
        ] || 0
      ) -
      (
        RED_FLAG_LEVELS[
          first.level
        ] || 0
      )
  );
}

/**
 * Evaluates deterministic safety flags.
 *
 * This is not a diagnosis and does not replace clinical judgement.
 * It only identifies information that should interrupt the normal
 * interview and be surfaced to the nurse.
 */
export function evaluateRedFlags({
  symptoms = [],
  vitals = {},
}) {
  const presentSymptoms =
    getPresentSymptoms(
      symptoms
    );

  const safeVitals =
    isObject(vitals)
      ? vitals
      : {};

  const flags = [];

  // NHS headache guidance treats a sudden, extremely painful headache as an
  // emergency. Escalate conservatively when the structured history records both.
  const headache = findSymptom(presentSymptoms, "headache");
  if (headache && normalizeSeverity(headache.severity) === "severe" &&
      getAttributes(headache).suddenOnset === true) {
    addFlag(flags, createFlag({
      code: "sudden-severe-headache",
      level: "critical",
      title: "Sudden severe headache",
      reason: "The patient reported a severe headache with sudden onset. Immediate clinical review is required.",
      symptomId: "headache",
    }));
  }

  evaluateOxygen(
    safeVitals,
    flags
  );

  evaluateBreathingDifficulty(
    presentSymptoms,
    flags
  );

  evaluateChestPain(
    presentSymptoms,
    flags
  );

  evaluateCoughingBlood(
    presentSymptoms,
    flags
  );

  evaluateFainting(
    presentSymptoms,
    flags
  );

  evaluateCombinedSymptoms(
    presentSymptoms,
    flags
  );

  const sortedFlags =
    sortFlags(flags);

  const highestLevel =
    getHighestLevel(
      sortedFlags
    );

  const hasRedFlag =
    highestLevel ===
      "urgent" ||
    highestLevel ===
      "critical";

  return {
    hasRedFlag,

    highestLevel,

    interruptConversation:
      hasRedFlag,

    requiresImmediateReview:
      highestLevel ===
      "critical",

    flags:
      sortedFlags,

    primaryFlag:
      sortedFlags[0] ||
      null,
  };
}
