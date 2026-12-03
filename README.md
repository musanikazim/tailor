# Tailor Shop Management System

A single-shop tailoring demo built from BRD v1.1. It runs on Netlify as a static application and keeps shop records in the browser. Demo records include two customers, an assigned shirt order, an advance and a tailor account.

| Demo account | Password |
| --- | --- |
| Shop Owner | `demo123` |
| Bilal Ahmed | `demo123` |

## Development

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
npm test
npm run build
```

With the development server running on port 3000, run `npm run test:browser`. The browser smoke test uses Chromium at `/usr/bin/chromium` by default. Set `CHROMIUM_PATH` or `TAILOR_TEST_URL` to override the executable or target.

Netlify reads the build command and publish directory from [netlify.toml](netlify.toml). Print invoices and receipts using the browser print dialog. Select **Save as PDF** when a PDF file is needed. Invoices provide A4, A5 and 80 mm paper choices.

Data is scoped to this browser profile and site origin. Moving to another browser or deployment URL requires exporting and restoring a shop backup. The daily recovery copy is created on the first shop data change of the day, when storage capacity permits. Keep exported backups outside the browser. Use fictitious records for demonstrations. The role controls govern the app interface. Anyone with access to the browser profile can inspect its storage.

See [DEVELOPMENT.md](DEVELOPMENT.md) for the BRD implementation and verification status.
