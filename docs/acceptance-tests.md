# Release 1 acceptance tests and where they are checked

Release 1 is accepted when the ten BRD acceptance tests pass in the pilot
shop. Each one is already checked automatically on every change, so the
pilot repeats them with real people, printers and phones rather than finding
logic faults. "API" tests run the real application against the database
(`pnpm test`); "browser" tests drive the screens of the running stack
(`pnpm test:e2e`).

| #   | Test                                                                                              | Checked automatically by                                                                                                                                                                                 | Still to do in the shop                                                                         |
| --- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | Three shirts, three fabrics: 4,000 total, 3,000 outstanding, three pieces                         | API `orders.test.ts` "three shirts give total 4,000, 3,000 outstanding and three pieces"; browser `step3.spec.ts` "three shirts are ordered and printed on A5"; rules `totals.test.ts`                   | Same order at the counter                                                                       |
| 2   | Tailor slip has every measurement and no amount; customer receipt has amounts and no measurements | API `orders.test.ts` "the tailor slip shows every measurement and no amount", "the customer receipt shows the amounts and no measurements"; `packages/receipts` tests; worker PDF tests (A5, more pages) | Print both on the shop's A5 printer, in English and Urdu, and compare with the approved samples |
| 3   | Two tailors on one login record two stitcher names                                                | API `work.test.ts` "two tailors sharing one login record two stitcher names"                                                                                                                             | Two tailors on one phone                                                                        |
| 4   | Failed fitting twice, then finalized; both requests visible                                       | API `work.test.ts` "a piece altered twice at the trial keeps both requests and the original values"; browser `step4.spec.ts`                                                                             | With a real trial                                                                               |
| 5   | Return after delivery, altered for 300; order reopens and closes when paid                        | API `work.test.ts` "a delivered piece altered for 300 reopens the order, which closes once paid"; browser `step4.spec.ts`                                                                                | At the counter                                                                                  |
| 6   | One of three shirts cancelled before stitching: total 2,500, outstanding 1,500                    | API `work.test.ts` "one of three shirts cancelled before stitching: 2,500 total, 1,500 outstanding"                                                                                                      | At the counter                                                                                  |
| 7   | Receipt 004 deleted; next order is 005                                                            | API `orders.test.ts` "refuses until payments are reversed, and never reuses the number"; rules `numbering.test.ts`                                                                                       | With the shop's own number format                                                               |
| 8   | Three people on one phone; the right one picked by name                                           | API `customers.test.ts` "lets several people share one phone number"; browser `step2.spec.ts` "customers share a phone number, and a CNIC is unique"                                                     | At the counter                                                                                  |
| 9   | Last year's order copied in under 2 minutes, new number, old order unchanged                      | Browser `step7.spec.ts` "a repeat order is copied in under two minutes with a new number"; API `copy-history.test.ts`                                                                                    | With a real customer's history                                                                  |
| 10  | Branch staff see shared customers but not the other branch's orders or amounts                    | API `orders.test.ts` "staff of another branch do not see the order"; `copy-history.test.ts` (history has no amounts, other branch's order not found); `access.test.ts`; browser `done-when.spec.ts`      | Two branches, two counters                                                                      |

Both languages: the browser test "switching to Urdu changes the text and
mirrors the layout" and the translation check (every screen word in both
files) run automatically. The Urdu wording itself still needs a native
speaker's review before the pilot.

## Reproduce the A5 checks before the pilot

On a test machine with the workspace built, Chromium and Poppler installed,
run the worker tests from the repository root. Use absolute paths for the
executables and the output directory.

```sh
CHROMIUM_PATH="$(command -v chromium)" \
PDFTOTEXT_PATH="$(command -v pdftotext)" \
PRINT_SAMPLES_DIR="$PWD/tests/test-results/receipts" \
pnpm --filter @tailor/worker test
```

Check that all eight worker tests run. The four long samples are
`customer-en.pdf`, `customer-ur.pdf`, `tailor-en.pdf` and `tailor-ur.pdf`.
Print at actual size on A5 portrait. Check each page for clipped text and
the number MB/001. Check all 48 fractional measurements on the tailor slips
and the balance 58,500.00 on the customer receipts. These are independent
stress samples with different line counts. The QR codes use a local test URL.
Record the printer model, driver, language, reviewer and any differences
from the approved samples before accepting RCP-3 and RCP-4.
