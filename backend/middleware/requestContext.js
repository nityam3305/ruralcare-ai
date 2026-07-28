import {
  createAssessmentId,
  createRequestId,
} from "../utils/idGenerator.js";

export function requestContext(
  req,
  res,
  next
) {
  req.context = {
    requestId: createRequestId(),
    assessmentId:
      req.method === "POST" &&
      req.path.includes(
        "clinical-reasoning"
      )
        ? createAssessmentId()
        : null,
    receivedAt: new Date().toISOString(),
  };

  res.setHeader(
    "X-Request-ID",
    req.context.requestId
  );

  next();
}