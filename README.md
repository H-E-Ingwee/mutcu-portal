<div align="center">

# ✨ MUTCU Portal

### One fellowship. One connected digital home.

**A unified digital management platform for membership, ministry, leadership, governance, finance, and community engagement.**

![React](https://<scrubbed-url-domain>/badge/React-18-149eca) ![Vite](https://<scrubbed-url-domain>/badge/Vite-5-646cff) ![Express](https://<scrubbed-url-domain>/badge/Express-4-222222) ![Prisma](https://<scrubbed-url-domain>/badge/Prisma-5-2d3748) ![Status](https://<scrubbed-url-domain>/badge/Status-Active%20Development-f59e0b)

[Overview](#overview) · [Features](#platform-capabilities) · [Architecture](#architecture) · [Get Started](#getting-started) · [Deployment](#deployment) · [Contributing](#contributing)

</div>

---

## 🌱 Overview

MUTCU Portal brings the operational life of a Christian Union into one coherent digital workspace. Instead of scattering records, leadership processes, communication, and ministry resources across disconnected tools, the platform provides dedicated experiences for members, ministry teams, secretaries, treasurers, nomination committees, and administrators.

> **Built for service. Designed for stewardship. Connected for community.**

The repository is a JavaScript monorepo with a React frontend and an Express API. Its modules cover both everyday member experiences and specialized administrative workflows.

## 🚀 Platform capabilities

| Area | What the codebase provides |
| --- | --- |
| **Membership & identity** | Registration, authentication, profile completion and editing, membership records, approvals, imports, member cards, and public member profiles. |
| **Leadership & governance** | Leadership views, role administration, leadership cycles, positions, nominations, nominee views, and nomination committee workflows including objections and suggestions. |
| **Ministry coordination** | Ministry membership views, ministry content updates, and specialized experiences for coordinators and secretaries. |
| **Financial stewardship** | Treasurer dashboard, budgets, income ledger, general ledger, financial reports, financial-year management, and requisitions. |
| **Community & engagement** | Announcements, messages, bulk email, notifications, events calendar, attendance, and engagement analytics. |
| **Learning & resources** | Digital library, book discovery, previews, bookmarks, and role-restricted library analytics. |
| **Administration & oversight** | Administrative dashboard, audit-log interface, system settings, disciplinary workflows, analytics, and an AI administration interface. |

**Feature availability depends on account role, backend authorization, configuration, and deployed services.** A listed module does not by itself establish production readiness.

## 🧭 Experiences by role

- **Members:** manage profiles and access member-facing information, events, announcements, and library resources.
- **Secretaries and ministry coordinators:** work with member records, ministry membership, and updates, according to assigned permissions.
- **Treasurers and authorized officers:** access financial dashboards, ledgers, budgets, reports, and requisition workflows.
- **Nomination committee:** work with nomination cycles, positions, objections, and suggestions.
- **Executive and system administrators:** manage roles, oversight tools, settings, analytics, and selected governance workflows.

The frontend supports primary and secondary roles. **Authorization must also be enforced server-side**; frontend route guards are not a security boundary.

## 🧱 Architecture

```text
                         MUTCU PORTAL
                              |
                +-------------+-------------+
                |                           |
       React 18 + Vite 5              Express 4 API
       Tailwind CSS                   Node.js >= 18
       React Router                   JWT / bcryptjs
       Axios client                   API route modules
                |                           |
                +---------- HTTP ----------+
                                            |
                                    Prisma / Supabase
                                            |
                                  PostgreSQL data layer
```

Additional integrations in the dependency tree include Cloudinary, Google APIs, Nodemailer, and Supabase JS. Configure only those used by your deployment.

### Technology stack

| Layer | Technologies |
| --- | --- |
| Web application | React 18, Vite 5, React Router 6, Tailwind CSS 3 |
| Data visualization & UX | Chart.js, react-chartjs-2, Lucide React, React Hot Toast |
| API | Node.js, Express 4, Axios |
| Authentication & API protections | JSON Web Tokens, bcryptjs, Helmet, CORS, express-rate-limit |
| Database | Prisma 5, Supabase integration |
| Documents & uploads | jsPDF, html2canvas, Multer, Cloudinary |
| Communications | Nodemailer, Google APIs |
| Deployment configuration | Vercel frontend, Render backend |

## 🗂 Repository layout

```text
mutcu-portal/
├── frontend/
│   ├── public/                 # Static assets
│   ├── src/
│   │   ├── components/         # Shared UI components
│   │   ├── context/            # React context and auth state
│   │   ├── lib/api.js          # Axios API client
│   │   ├── pages/              # Member, admin, secretary, NC,
│   │   │                       # treasurer, nominations, VP views
│   │   └── App.jsx             # Routes and frontend role guards
│   ├── vite.config.js
│   ├── tailwind.config.js
│   └── vercel.json
├── backend/
│   ├── prisma/                 # Prisma schema / database assets
│   ├── src/
│   │   ├── db/                 # Database scripts and SQL
│   │   ├── lib/                # Shared backend services
│   │   ├── middleware/         # Request middleware
│   │   ├── routes/             # REST API modules
│   │   └── index.js            # Express entry point
│   ├── prisma.config.ts
│   └── render.yaml
├── PRISMA_SETUP.md
└── package.json               # Root convenience scripts
```

## ⚡ Getting started

### Prerequisites

- Node.js **18 or newer** and npm.
- A configured database and credentials appropriate to your environment.
- Access to any external services required by the workflows you intend to run.

### 1. Clone the repository

```bash
git clone https://<scrubbed-url-domain>/H-E-Ingwee/mutcu-portal.git
cd mutcu-portal
```

### 2. Install both applications

```bash
npm run install:all
```

### 3. Configure environment variables

Create local environment files, keeping real secrets out of Git.

**Frontend: `frontend/.env.local`**

```dotenv
VITE_API_URL=http://<scrubbed-url-domain>/api
```

**Backend: `backend/.env`**

```dotenv
PORT=5000
# Configure database connection, JWT secret, and integration credentials
# according to the backend source and PRISMA_SETUP.md.
```

The frontend API client defaults to `http://<scrubbed-url-domain>/api%60 when `VITE_API_URL` is absent. The backend defaults to port `5000`.

> **Configuration note:** This is a starter example, not a complete backend environment-variable inventory. Inspect the backend modules and Prisma setup instructions before launching. Never commit `.env` files or credentials.

### 4. Prepare the database

Review [`PRISMA_SETUP.md`](./PRISMA_SETUP.md) and [`backend/PRISMA_SETUP.md`](./backend/PRISMA_SETUP.md) before changing a shared database. Prisma scripts are available from the backend:

```bash
cd backend
npm run prisma:generate
# Apply database changes only after reviewing the schema and target DB.
cd ..
```

Some library data is documented as requiring a one-time SQL setup. Avoid rerunning seed or migration scripts blindly against production data.

### 5. Start the applications

Open two terminals in the repository root:

```bash
npm run dev:backend
```

```bash
npm run dev:frontend
```

The default Vite development address is typically `<scrubbed-url-domain>. The API uses port `5000` unless `PORT` is set.

### 6. Check API health

```bash
curl http://<scrubbed-url-domain>/api/health
```

A successful response confirms that the Express health route is responding; it does **not** verify database connectivity or all features.

## 🔐 Security & permissions

The codebase includes JWT-based API requests, password hashing dependencies, role-aware frontend routing, CORS configuration, Helmet, and request rate limiting.

Before public launch, verify:

- Every sensitive API endpoint enforces authorization independently of the UI.
- Role and secondary-role permissions match the intended governance model.
- Password reset, verification, and token-expiry paths are tested.
- Secrets and personal member information are protected.
- Audit logs, financial workflows, and nomination operations have appropriate access controls.
- CORS origins and rate limits are suitable for the deployed environment.

**Do not interpret the presence of security libraries as proof of a completed security audit.**

## ☁️ Deployment

The repository contains configuration for a **Vercel frontend** and **Render backend**. The project documentation also describes a Supabase-backed data setup.

### Frontend on Vercel

- Connect this GitHub repository.
- Set the project root directory to `frontend`.
- Use the frontend build script: `npm run build`.
- Configure `VITE_API_URL` to point to the deployed backend's `/api` base URL.
- Verify that client-side routes work after refresh.

### Backend on Render

- Connect the repository and configure the backend service using `backend/render.yaml` as the starting point.
- Set the working directory/build settings to match the Render service configuration.
- Supply database, authentication, and integration secrets through Render environment settings.
- Validate Prisma generation, startup logs, API health, and database access.

### Production checklist

- [ ] Frontend and backend builds succeed.
- [ ] Environment variables are configured without exposing secrets.
- [ ] Database schema and seed strategy are verified.
- [ ] Allowed frontend origins match the deployed domains.
- [ ] Authentication and role permissions pass end-to-end tests.
- [ ] Email, uploads, and external integrations are tested.
- [ ] Financial, nomination, and member data workflows are reviewed.
- [ ] Monitoring, backups, and rollback procedures are established.

## 🧪 Quality and project status

**Status: Under active development / operational readiness not independently verified.**

This README documents modules and configuration identified in the repository. It does not claim that the full system has passed automated tests, security review, or production deployment checks.

The current package scripts provide development and build commands. Add documented linting, unit tests, API integration tests, and end-to-end tests as the project matures.

## 🤝 Contributing

Contributions that improve reliability, accessibility, documentation, performance, security, or user experience are welcome through the normal GitHub workflow:

1. Create a branch from the repository's default branch.
2. Make a focused change with a descriptive commit.
3. Test the affected workflows locally.
4. Open a pull request explaining the change, impact, and verification performed.
5. Avoid including real member data, credentials, or private records in issues and pull requests.

## 📚 Additional documentation

- [Prisma setup](./PRISMA_SETUP.md)
- [Backend Prisma setup](./backend/PRISMA_SETUP.md)
- [Frontend package manifest](./frontend/package.json)
- [Backend package manifest](./backend/package.json)

## 📄 License

No license terms are asserted in this README. Consult the repository owner before copying, redistributing, or reusing the code outside the project.

---

<div align="center">

### Built to strengthen connection, accountability, and service.

**MUTCU Portal** · [GitHub repository](https://<scrubbed-url-domain>/H-E-Ingwee/mutcu-portal)

</div>