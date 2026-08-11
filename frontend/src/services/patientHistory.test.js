import assert from "node:assert/strict";
import test from "node:test";
import { mergeSelectedPatient, patientLookupPath } from "./patientHistory.js";

test("patient lookup bounds and safely encodes plain text", () => {
  assert.equal(patientLookupPath({ query: " Patel [1] ", limit: 999 }), "/api/patients/lookup?query=Patel+%5B1%5D&limit=20");
});

test("returning-patient selection does not silently overwrite entered demographics", () => {
  const merged = mergeSelectedPatient(
    { patientName: "Typed Name", age: "", gender: "", language: "Gujarati", phone: "999" },
    { patientId: "RCP-existing", patientName: "Stored Name", age: 42, gender: "Female", language: "Hindi", phone: "111" },
    ["patientName", "language", "phone"]
  );
  assert.deepEqual(merged, {
    patientId: "RCP-existing", patientName: "Typed Name", age: 42, gender: "Female", language: "Gujarati", phone: "999",
  });
});

test("a later patient selection refreshes fields that the user has not edited", () => {
  const merged = mergeSelectedPatient(
    { patientId: "RCP-old", patientName: "Old Prefill", age: 20, gender: "Male", language: "Gujarati", phone: "111" },
    { patientId: "RCP-new", patientName: "New Patient", age: 55, gender: "Female", language: "Hindi", phone: "222" },
    ["phone"]
  );
  assert.deepEqual(merged, { patientId: "RCP-new", patientName: "New Patient", age: 55, gender: "Female", language: "Hindi", phone: "111" });
});
