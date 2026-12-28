# RuralCare AI

**An AI-assisted triage and clinical workflow prototype for rural healthcare settings.**

RuralCare AI helps healthcare workers collect patient information, conduct a multilingual symptom interview, identify configured warning signs, and share assessments with clinicians. It combines a conversational AI-assisted interface with deterministic, rule-based triage and a nurse–doctor review workflow.

> **Prototype notice:** This project is intended for demonstration and development. It is not a medical device, a diagnosis tool, or a substitute for clinical judgment. Its rules, translations, and AI outputs require clinical validation before any real-world healthcare use.

## What it does

- **Patient intake:** Records patient details, vital signs, and an initial complaint for a healthcare worker to review.
- **Symptom conversation:** Guides a patient through follow-up questions and records supported symptoms and their details. The system can use an AI provider to help interpret responses; deterministic logic chooses questions and handles fallbacks.
- **Multilingual support:** Includes Gujarati, Hindi, English, and other multilingual handling in parts of the workflow. Coverage and accuracy vary by language, spelling, and provider availability.
- **Safety and triage:** Applies configured rules to reported symptoms and vital signs. Critical findings can pause routine questions and initiate an emergency handoff for clinician review.
- **Nurse and doctor workflows:** Supports nurse assessment, doctor review, care orders, task tracking, and completed-assessment history.
- **Role-based access:** Provides nurse, doctor, and hospital administrator roles, with hospital-scoped access checks for supported records.
- **Optional speech and translation:** Supports optional speech transcription and Google Cloud Translation when configured. Browser speech capabilities depend on the browser and device.

## How it works

1. A staff member signs in and begins an assessment.
2. Patient information and vital signs are collected. The symptom interview records answers and asks relevant follow-up questions.
3. The backend interprets supported symptoms and applies deterministic safety and triage rules. If a critical rule is triggered, the workflow can pause for emergency review.
4. The assessment is saved for the appropriate clinical workflow, including nurse verification and doctor review.

AI-generated interpretations and translations can be wrong. Healthcare workers must verify information and make the final decisions.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React, Vite, Tailwind CSS, React Router |
| Backend | Node.js, Express |
| AI assistance | Groq API; Ollama as a local-provider option |
| Clinical logic | Deterministic symptom, question, safety, and triage rules |
| Optional services | Groq speech transcription and Google Cloud Translation |
| Storage | Local JSON files |
| Testing | Node.js built-in test runner |

The application does not require a dedicated GPU. A locally hosted Ollama model has its own hardware and memory requirements.

## Project structure

```text
Ruralcare-AI/
├── backend/
│   ├── config/          # Configuration and symptom catalog
│   ├── evaluation/      # Evaluation fixtures and scripts
│   ├── middleware/      # Authentication and request handling
│   ├── routes/          # API routes
│   ├── services/        # Conversation, triage, auth, and workflow logic
│   ├── utils/           # Parsing and validation helpers
│   └── server.js        # Express application
├── frontend/
│   └── src/             # React pages, components, and client services
├── datasets/
└── render.yaml          # Render deployment configuration
```

## Run locally

### Prerequisites

- Node.js **20.19+ within Node 20**, or **22.12+**; npm is included with Node.js.
- Git.
- Optional: a Groq API key, or a running local Ollama service and a compatible model. The deterministic fallback can operate without an AI provider, with reduced language understanding.

### 1. Clone the repository

```bash
git clone https://github.com/nityam3305/ruralcare-ai.git
cd ruralcare-ai
```

### 2. Install dependencies

```bash
cd backend
npm install
cd ../frontend
npm install
cd ..
```

### 3. Configure the backend

Create a file named `backend/.env`. This **local development example** creates three demo accounts; change the passwords and secret before use:

```dotenv
PORT=5000
FRONTEND_URL=http://localhost:5173
RURALCARE_AUTH_SECRET=replace-this-with-a-unique-secret-at-least-32-bytes-long
RURALCARE_AUTH_USERS_JSON='[{"username":"demo-nurse","displayName":"Demo Nurse","role":"nurse","hospitalId":"demo-hospital","staffId":"nurse-1","password":"change-nurse-password"},{"username":"demo-doctor","displayName":"Demo Doctor","role":"doctor","hospitalId":"demo-hospital","staffId":"doctor-1","password":"change-doctor-password"},{"username":"demo-admin","displayName":"Demo Admin","role":"hospital-admin","hospitalId":"demo-hospital","staffId":"admin-1","password":"change-admin-password"}]'

# Optional AI provider
GROQ_API_KEY=
GROQ_MODEL=llama-3.3-70b-versatile

# Optional local provider
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=llama3.2:3b

# Optional speech transcription and translation
SPEECH_TRANSCRIPTION_ENABLED=false
GOOGLE_TRANSLATION_ENABLED=false
GOOGLE_TRANSLATE_API_KEY=
```

The plaintext passwords above work only outside production mode. In production, configure each user with a `passwordHash` generated by the application's `createPasswordHash` function instead of `password`, and set a strong, unique `RURALCARE_AUTH_SECRET`. Production configuration is validated at startup. Keep `.env`, API keys, tokens, and patient data out of Git.

Groq and Google Cloud are external services. When enabled, relevant text or audio may be sent to the configured provider. Availability, usage limits, and any costs depend on the provider and account. See [backend/GOOGLE_TRANSLATION.md](backend/GOOGLE_TRANSLATION.md) for the optional translation bridge.

### 4. Start the backend

```bash
cd backend
npm start
```

The default backend address is `http://localhost:5000`. Its public liveness check is `http://localhost:5000/api/health`.

### 5. Start the frontend

Open another terminal:

```bash
cd frontend
npm run dev
```

Open the local URL printed by Vite, usually `http://localhost:5173`, and sign in with one of the development accounts you configured. The frontend defaults to `http://localhost:5000` for API calls. Set `VITE_API_BASE_URL` in `frontend/.env` if the backend is hosted elsewhere.

## Testing and evaluation

Run the backend and frontend service tests from the repository root:

```bash
node --test backend/**/*.test.js backend/server.test.js frontend/src/services/*.test.js
```

Build the frontend:

```bash
cd frontend
npm run build
```

Run the offline multilingual evaluation from the backend directory:

```bash
cd backend
node evaluation/runMultilingualSymptomEvaluation.js
```

These are prototype tests and synthetic evaluation cases; they do not establish clinical safety or real-world performance. AI-provider availability, multilingual understanding, and emergency handling require further end-to-end testing and independent clinical review.

## Data, privacy, and deployment

- The prototype stores application data in local JSON files. This is not a production-grade medical-records system and may not provide durable storage on ephemeral hosting.
- Use synthetic data for demonstrations and testing. Do not upload patient records or secrets to a public repository.
- Before committing, inspect `git status` and review tracked data files. In particular, Git can continue tracking a file even after it is added to `.gitignore`.
- `render.yaml` describes a Render frontend and backend deployment. Configure authentication, provider secrets, CORS, and persistent storage separately before deployment. The blueprint alone is not a production-ready clinical deployment.

## Limitations and future work

- Validate triage rules, escalation behavior, and multilingual phrasing with qualified clinicians and representative users.
- Improve handling of ambiguous responses, multiple symptoms, corrections, and unsupported languages.
- Evaluate the configured AI provider using realistic, consented or synthetic scenarios; measure performance separately from deterministic fallback behavior.
- Improve reliability, privacy controls, monitoring, and durable storage before considering real patient information.
- Review accessibility, speech performance, and behavior across devices and network conditions.

## Disclaimer

RuralCare AI is a prototype for assisting healthcare workers. It does not independently diagnose, prescribe treatment, or replace a qualified professional's assessment.
