import { apiRequest } from "../services/apiClient";

export async function submitDoctorReview({
  assessmentId,
  doctorReview,
}) {
  const response = await apiRequest(
    "/api/doctor-review",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        assessmentId,
        doctorReview,
      }),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    const validationMessage = Array.isArray(
      data.validationErrors
    )
      ? data.validationErrors.join(" ")
      : "";

    throw new Error(
      validationMessage ||
        data.error ||
        `Doctor review failed with status ${response.status}.`
    );
  }

  return data;
}
