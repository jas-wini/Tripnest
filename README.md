# Tripnest

Tripnest is a group trip planner. The [architecture](docs/architecture.md) describes the first release and the [PRD](docs/prd.md) defines the product scope.

## Local development

Use Node.js 20.19 or later, as required by the MongoDB driver.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. Run `npm run typecheck` and `npm run build` to verify changes.

The scaffold includes a TypeScript App Router, the Node.js runtime, a public starter page, and a server-only MongoDB connection that is created on first use. For database-backed development, copy `.env.example` to `.env.local` and set the Atlas URI.

Firebase sign-in and session exchange, trip and membership workflows, planning, expenses and PDF reports, R2 photo handling, and Resend invitations are specified in the architecture and remain to be implemented.
