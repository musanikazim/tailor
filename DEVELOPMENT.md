# Tailor Shop development

Requirements source: Tailor Shop Management System BRD v1.1.

| Work package | Scope |
| --- | --- |
| Core | Shop settings, bilingual catalogue, customers, family, measurements, orders, repeats, invoices and advances |
| Production | Tailor access, assignments, trials, alterations and delivery |
| Finance | Receivables, collections, refunds, compensation, expenses, registers and event-dated reports |
| Completion | Notifications, printing, exports, WhatsApp, backups, acceptance testing and Netlify |

Vite, ES modules and a replaceable browser repository. Demo role separation controls application views. Anyone with access to the same browser profile can inspect browser data. No external backend is configured.

## Implementation and acceptance status

| Criteria | Coverage and verification |
| --- | --- |
| AC-001 | Customer registration, generated IDs, duplicate phone warning and directory search. Chromium exercised registration and CNIC lookup. |
| AC-002 | Bilingual form helpers and local Noto Naskh Arabic assets. Full copy audit and tailoring terminology review pending. Native select options display both languages on one line. |
| AC-003 | Men’s and ladies’ catalogues and component templates. Unit checks cover compound, upper and lower templates. Browser smoke exercised ladies’ shalwar kameez. |
| AC-004 | Multi-garment orders, invoice numbering, advances and split methods. Browser smoke exercised two groups and one advance. |
| AC-005–006 | Assigned tailor view and garment readiness. Chromium checked the absence of invoice and finance UI for the demo tailor. The local data model does not provide server-side confidentiality. |
| AC-007–010 | Partial delivery, partial collection, balances, family and repeat measurements, refunds, and cancellation history. Unit and browser checks cover core paths. Cancellation requires recording refunds first. |
| AC-011 | Editable catalogue, bilingual fields, design options, shop details, rates, payment methods and bank details. End-to-end settings coverage pending. |
| AC-012 | Invoice paper sizes and browser PDF printing plus payment and delivery receipts. Physical printer validation pending. |
| AC-013 | Numeric/tabular reporting, filter and sort controls, pagination, CSV, XLSX and browser PDF printing. Unit test separates booked order value, collected cash and delivered revenue. Browser smoke exports XLSX and creates an A4 PDF. |
| AC-014 | Excluded business modules are absent. |
| AC-015 | Browser data persists across reloads. Unit test exercises duplicate order/payment tokens and backup/restore. Daily recovery is local and best effort. |

Additional BRD gaps include configurable counter-staff permissions, full cash/correction workflows, custom workflow stage editing and working days, complete event-driven notifications, garment tags, and capacity warnings. The current implementation supports independent or linked alteration orders and fitting revisions. More detailed correction and rework flows and full reporting and print acceptance remain open.
