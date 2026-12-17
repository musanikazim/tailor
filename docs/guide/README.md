# Fintizan shop operations guide

[Download the printable PDF](../Fintizan-Shop-Guide.pdf) · [Installation and recovery](../shop-install.md) · [اردو رہنما (PDF)](../Fintizan-Shop-Guide-Urdu.pdf)

Follow Noor Tailors from setup to a paid order, alteration, repeat sale and end-of-day reconciliation. The screenshots show fictional training records. Use your own codes, dates and receipt numbers.

- [First sign-in and shop setup](#chapter-4)
- [People, queues and forms](#chapter-13)
- [Counter sale and receipts](#chapter-19)
- [Stitching and delivery](#chapter-26)
- [Alterations and repeat business](#chapter-33)
- [Corrections and exceptions](#chapter-40)
- [Management and closing the day](#chapter-46)
- [Messages and connected systems](#chapter-50)

## Start here

Hosted users need the portal address, shop code and credentials. Go to [Sign in to a shop](#shop-login). For a new local Docker installation, follow the [shop guide](../shop-install.md). On Windows use Docker Desktop with WSL 2. Bootstrap once only.

<a id="chapter-4"></a>

## First sign-in and shop setup

### 01 · Start with the correct sign-in

**Platform administrator**

1. For a new local installation, complete the installation page first. Open http://localhost:8080 on the counter computer. For hosted access, use the address Fintizan supplies.
2. Tick I am a Fintizan Platform Admin. Leave Shop code empty. Enter platform and the one-time password from the setup terminal.
3. Choose Sign in. Set a permanent password when asked. Keep this account private.

![Start with the correct sign-in](screens/01-platform.png)

> Already have a shop code? Start at “Sign in to a shop” instead.

### 02 · Create a client account

**Platform administrator**

1. Open Shops → New shop. Use a distinct shop code and enter the business name. This example uses NOOR and Noor Tailors.
2. Name the person responsible for the shop and choose their Super Admin username. Select Create once.
3. Copy the temporary password privately before dismissing the dialog. Give the administrator the portal address, code and username. Send the password separately.

![Create a client account](screens/02-shop.png)

> Create a separate shop for each client. A second outlet of the same business can be a branch.

### 03 · Manage clients in one portal

**Platform administrator**

1. Check the code, shop name and Active status in Shops. Here PILOT and NOOR are independent test shops.
2. For lost administrator access, verify the requester and choose Reset Super Admin password on the correct row. Enter the username and reason.
3. Use Block only for an approved suspension. Confirm the code and reason. Use Activate to restore access after approval.

![Manage clients in one portal](screens/03-portal.png)

> Sign out before switching to shop work. Never give the platform password to shop staff.

<a id="shop-login"></a>

### 04 · Sign in to a shop

**All staff**

1. Leave the platform option clear. Enter the shop code, your own username and your password.
2. Choose Sign in. A first-time user continues to the password change screen. Complete the authenticator step if enabled.
3. Check the shop and selected branch before entering any customer information.

![Sign in to a shop](screens/04-signin.png)

> If the menu is different from a screenshot, check the account, branch and role with your administrator.

### 05 · Replace a temporary password

**All staff**

1. Enter a new password of at least eight characters. Avoid your username. Repeat it exactly.
2. Select Save and continue. If asked to set up two-step sign-in, use your authenticator app and enter its current code.
3. Use My account to change your password later. Sign out when you leave a shared counter.

![Replace a temporary password](screens/05-password.png)

> Never photograph a temporary password or an authenticator setup code.

### 06 · Set the shop defaults

**Shop administrator**

1. Open Shop settings. Confirm the name and upload the approved logo if available.
2. Check currency, time zone, date format and units. We use PKR and inches.
3. Choose the screen, customer receipt and tailor slip languages. Scroll down and save.

![Set the shop defaults](screens/06-shop0.png)

> Confirm the unit with the tailor before taking measurements. A value of 42 has very different meanings in inches and centimetres.

### 07 · Set security and customer fields

**Shop administrator**

1. In Shop settings, enter the approved receipt footer. Review the failed-attempt limit and lock duration.
2. Before enabling two-step sign-in, make sure staff have an authenticator and know how to recover access.
3. Use Add customer field only for details your shop needs. Save, then reopen settings to verify them.

![Set security and customer fields](screens/07-defaults.png)

> Apply security changes when staff are available to check their sign-in.

### 08 · Add an outlet

**Shop administrator**

1. Choose Branches → New branch. To maintain an outlet, select Edit beside its name as shown here.
2. Enter the branch name and address. Add the correct email and telephone numbers. Separate multiple numbers with commas.
3. Enter approved bank details if needed. Enable printing only if those details belong on the customer receipt. Save.

![Add an outlet](screens/08-branch.png)

> Edit the saved branch to reach Receipt numbers. Verify the outlet before changing its series.

### 09 · Set the receipt series

**Shop administrator**

1. On the branch edit screen scroll to Receipt numbers. Enter NT for the prefix, / as separator, three digits and start number 1.
2. Leave the suffix empty and yearly restart off for this example. For a yearly restart use a supported changing suffix and check the preview.
3. Choose Save in Receipt numbers. The first submission receives NT/001. The pictured series has already issued that number.

![Set the receipt series](screens/09-number.png)

> A changed series affects future receipts. Previously issued numbers stay with their orders.

<a id="chapter-13"></a>

## People, queues and forms

### 10 · Choose access by responsibility

**Shop administrator**

1. Open Roles. Check the existing Super Admin, IT Admin, Owner, Counter staff, Tailor and Delivery staff roles.
2. Open Edit to review a role before assigning it. Choose New role for a different combination of duties.
3. Keep refunds, reversals, price changes, exports and staff administration restricted to approved users.

![Choose access by responsibility](screens/10-roles0.png)

> A new Super Admin manages setup. Operational access such as New order requires additional permission.

### 11 · Create named staff accounts

**Shop administrator**

1. Open Users → New user. Enter the staff member’s display name and unique username.
2. Tick the role and select the correct branch. Use All branches only when the person should also see future branches.
3. Save. Deliver the temporary password privately. Have each person sign in and confirm their menu.

![Create named staff accounts](screens/11-user.png)

> For this exercise Ayesha runs the counter, Bilal stitches and Zara approves exceptions and reviews reports.

### 12 · Connect the tailor to the queue

**Shop administrator**

1. Open Users → Edit beside Bilal. Check that the account is Active, Tailor is selected and Main Branch is included.
2. Save. Sign in as the tailor and open My work. Check both Mine and Unassigned.
3. If the queue is unexpectedly empty, check the branch, assigned person and default role in Work stages.

![Connect the tailor to the queue](screens/12-tailorrole.png)

> The role routes work. Giving an individual permission to update status alone can leave the role queue empty.

### 13 · Route each stage

**Shop administrator**

1. Open Work stages. For Stitching choose the Tailor queue, or choose a named default person for direct assignment.
2. Review Trial, Checking and finishing, and Delivery. Set the person or queue responsible for each stage.
3. Enable Trial when fittings are offered. Save. Test the route using one sample piece before assigning a batch.

![Route each stage](screens/13-stages0.png)

> The example order has no trial date. A scheduled fitting requires an additional check before finalizing.

### 14 · Define a measurement

**Form manager**

1. Open Field library → New field. Search existing fields before adding another. Select Measurement and enter a permanent key such as kurti_chest.
2. Enter the English and Urdu labels. Choose the unit for limits and whether the measurement describes the body or finished garment.
3. Set usual limits with a working tailor, then Save. The key cannot be changed later.

![Define a measurement](screens/14-field.png)

> Adding a library field makes it available to forms. Add it to the relevant garment before staff use it.

### 15 · Publish and test a garment form

**Form manager**

1. From Forms open Shirt, or enter a new garment name and choose Create. Set both names and review Offered in New order.
2. Choose Add group, enter group labels and use Add field. Mark only essential measurements Required. Save draft.
3. Use Preview in both languages. Try missing and quarter-inch values with Check as on Submit. Publish and confirm the version.

![Publish and test a garment form](screens/15-builder.png)

> Starter forms are editable drafts for business review. Confirm fields, units and choices with a working tailor.

<a id="chapter-19"></a>

## Counter sale and receipts

### 16 · Find the right customer

**Counter staff**

1. Choose the branch and open Customers. Search by name, telephone number or CNIC. Open the matching person and confirm their identity.
2. A family may share one number. Check the name and guardian before opening measurements. Add a separate person if necessary.
3. If a genuine duplicate exists, an authorized manager opens the record to keep, selects Merge a duplicate, checks the other record and enters a reason before confirming.

![Find the right customer](screens/16-list.png)

> Do not merge people solely because their phone numbers match.

### 17 · Register a new customer

**Counter staff**

1. Choose New order → New customer. Enter the phone and full name. The exercise uses Ali Khan.
2. Add guardian and contact details where relevant. Record a CNIC only when needed and authorized.
3. Tick Agrees to receive messages only with permission. Choose Save and verify the selected customer on the order.

![Register a new customer](screens/17-customer.png)

> The example leaves consent off. No customer message is expected for this order.

### 18 · Enter the shirt measurements

**Counter staff**

1. Choose Shirt under Garment. Set Quantity to 1 and Charge per piece to PKR 1,500.
2. Enter Length 29½ and Chest 42 in inches. Read the values back and complete style choices. Add the instruction “Double stitch on shoulders”.
3. Use Add a garment for another style on the same receipt. Increase quantity only for identical pieces that share the same details.

![Enter the shirt measurements](screens/18-entry.png)

> One line of three identical shirts creates three individually tracked pieces. This example follows one piece.

### 19 · Agree dates and payment

**Counter staff**

1. Set Delivery date to 10 March 2027 for this exercise, or use a future date. Leave Trial date empty for this order. If needed, set it on or before delivery.
2. Enter Discount 100 and Advance 400. Select Cash. For bank transfer enter the required reference.
3. Check the amount with Ali. Save draft to pause without issuing a number. When details and cash agree, select Submit once.

![Agree dates and payment](screens/19-totals.png)

> PKR 1,500 less 100 gives 1,400. After the 400 advance, Ali owes 1,000.

### 20 · Confirm the submitted order

**Counter staff**

1. Look for Order submitted and the receipt number. Check Ali Khan, Main Branch, shirt quantity and delivery date.
2. Record NT/001 on the garment bag. Give the customer their receipt and send the tailor slip with the fabric.
3. If the screen stops responding after submission, search Orders before trying again. A submitted order needs an authorized revision to change details.

![Confirm the submitted order](screens/20-submitted.png)

> Use your actual receipt number throughout. NT/001 is the number from this example.

### 21 · Issue the customer receipt

**Counter staff**

1. Choose Customer receipt. Select Receipt language and compare the shop, date, receipt number and garment quantity with the order.
2. Verify the total, paid and outstanding amounts. The customer copy omits the detailed measurement sheet.
3. Choose Print for the customer or Share PDF using the approved destination. Use Back to return to the order.

![Issue the customer receipt](screens/21-customerprint.png)

> Treat a second print as a reprint. Never create a second order to replace a lost receipt.

### 22 · Send the tailor slip

**Counter staff**

1. Choose Tailor slip and set Receipt language to Urdu or English. The selection here is Urdu.
2. Check the receipt number, garment, measurements, instructions and due date. Verify the copy has no prices or payment figures.
3. Print or share the slip with the assigned tailor only. Match the number to the fabric before release.

![Send the tailor slip](screens/22-slipur.png)

> The QR code leads to an order requiring access. The printed measurements are still private.

<a id="chapter-26"></a>

## Stitching and delivery

### 23 · Start a piece

**Tailor**

1. Open My work. Check Mine for direct assignments. Choose Unassigned for the role queue and search NT/001 or Ali Khan.
2. Check the garment, piece number, due date and measurements. Choose Move to In stitching for the piece you are taking.
3. Verify Stitched by shows the actual stitcher. Choose Start and open Mine.

![Start a piece](screens/23-workstart.png)

> If someone else has already taken the piece, refresh and confirm the current assignment before sewing.

### 24 · Finish stitching

**Tailor**

1. In Mine, check the receipt and piece number against the physical garment. Review measurements and special instructions.
2. After stitching, inspect the work and select Move to Stitched on that piece.
3. Check that it has left your active queue. Return the matching garment and slip to the next person.

![Finish stitching](screens/24-workmine.png)

> For a multi-piece order update each piece separately. Completing one shirt does not complete the other shirts.

### 25 · Check fit and mark ready

**Counter or finishing staff**

1. Open Orders and find NT/001. Confirm the piece is Stitched. For a scheduled trial, look for Awaiting trial and check the fit.
2. For a poor fit choose Alteration and record the changes. For an accepted fit or the no-trial example, inspect the finish and select Finalize.
3. After pressing, packing and confirming the pickup location, choose Ready for delivery. Check Delivery for the ready piece.

![Check fit and mark ready](screens/25-final.png)

> Ready means available for pickup. Record the handover only when the customer takes the garment.

### 26 · Find an order at pickup

**Counter staff**

1. Choose Scan receipt and use a supported camera, or open the QR link from a phone that can reach the shop portal.
2. If camera reading is unavailable, type the complete number including the separator and choose Find.
3. Confirm the customer and piece before payment. Without a slip, search Orders by name or phone and verify identity.

![Find an order at pickup](screens/26-scan.png)

> A localhost installation works on its own computer. For a separate phone, use the shop’s configured HTTPS portal.

### 27 · Prepare the handover

**Delivery staff**

1. Open Delivery. Search by receipt number or customer name. Check the name and count of ready pieces.
2. Choose Hand over on the correct row. Match each bag to the piece list, including its position in the quantity.
3. Tick only the pieces leaving the shop. For a partial pickup, leave the remaining pieces unticked.

![Prepare the handover](screens/27-delivery.png)

> A piece missing from Delivery may still need stitching, fitting, finishing or the ready action.

### 28 · Collect the outstanding balance

**Authorized cashier**

1. Read Outstanding. Here the system requires the full balance before release. Collect PKR 1,000 from Ali.
2. In Take a payment enter 1000 and choose Cash. Check the method and amount, then choose Record payment once.
3. Wait for the balance to refresh. If unsure whether it saved, review the payment history before entering anything again.

![Collect the outstanding balance](screens/28-payment.png)

> For a customer requesting credit, refer to an authorized manager. Never record a fictitious cash payment.

### 29 · Release the garment

**Delivery staff**

1. Verify the outstanding figure is 0.00. Recheck the selection after payment. Tick Shirt · 1 of 1.
2. Choose Hand over ticked pieces as you release the shirt. Reopen NT/001 in Orders.
3. Confirm Closed and review the handover in History. For a partial delivery, check the remaining pieces and their dates.

![Release the garment](screens/29-tick.png)

> The first sale now has two payments, 400 and 1,000. Together they cover the discounted price of PKR 1,400.

<a id="chapter-33"></a>

## Alterations and repeat business

### 30 · Reopen a returned shirt

**Owner or authorized staff**

1. Find NT/001, confirm the delivered piece and choose Alteration. Enter the customer’s request, “Chest one inch wider”.
2. Agree a new delivery date. Include a new trial only if required. Enter the agreed alteration charge of PKR 300.
3. Change Chest to 43. Leave unchanged values alone. Review the request and choose Send back to the tailor.

![Reopen a returned shirt](screens/30-alter.png)

> A returned garment is an alteration. Keep the first sale and its measurements on record.

### 31 · Check the new balance

**Owner or cashier**

1. Confirm that the order is In progress again. Review the alteration under the affected piece.
2. The first sale was PKR 1,400. The alteration adds 300, so the new total is 1,700. The first two payments remain recorded.
3. Check that 1,400 is paid and 300 remains. Give the tailor the updated instructions.

![Check the new balance](screens/31-ledger.png)

> If the figures differ, inspect the alteration and payment rows before accepting more money.

### 32 · Restitch the changed measurement

**Tailor**

1. Find NT/001 in My work. Check Unassigned if it was returned to the stage queue. Read the customer request and new due date.
2. Look for the highlighted change. The chest was 42 inches and must now be 43. Confirm before cutting or stitching.
3. Choose Move to In stitching, verify the stitcher and select Start. Once complete, move the piece to Stitched from Mine.

![Restitch the changed measurement](screens/32-again.png)

> Use the changed measurement for this alteration. Retain the original for comparison.

### 33 · Complete the second pickup

**Counter and delivery staff**

1. Open NT/001, check the corrected fit and complete any new trial. Select Finalize and then Ready for delivery.
2. In Delivery choose Hand over. Collect only the remaining PKR 300 and record the payment with the correct method.
3. Confirm zero outstanding, select the shirt and choose Hand over ticked pieces. Check that the order closes again.

![Complete the second pickup](screens/33-payment2.png)

> The original advance and first pickup payment are still valid. Do not collect PKR 1,700 again.

### 34 · Verify the full history

**Owner**

1. Open the order and scroll to History. Find the first stitching, ready and handover entries.
2. Locate the alteration request, the second stitching cycle and the second handover. Compare dates and staff names.
3. Check Payments for three entries of 400, 1,000 and 300. Confirm total paid 1,700 and balance 0.

![Verify the full history](screens/34-timeline.png)

> Two genuine handovers belong to one order when an already delivered garment comes back for alteration.

### 35 · Start a repeat order

**Counter staff**

1. Open Customers and find Ali Khan. Under Orders and measurements, locate the correct receipt and garment.
2. Read the earlier changes with Ali. Confirm which shirt fits best. Choose the desired form under Copy as.
3. Select Copy to new order. Review the new draft before giving a delivery commitment.

![Start a repeat order](screens/35-history.png)

> The previous order stays closed. Use this path when the customer wants a new garment.

### 36 · Confirm copied values

**Counter staff**

1. Compare the highlighted fields with the customer’s current measurements. Use altered measurements for chest 43 or original measurements for 42.
2. Complete empty fields and select Values checked. Enter a fresh delivery date and verify quantity, price, discount and advance independently.
3. Submit after confirmation. The example repeat is NT/002, one shirt at PKR 1,500 with no advance.

![Confirm copied values](screens/36-copy.png)

> This repeat order is separate from NT/001. The cancellation example below uses NT/002 only.

<a id="chapter-40"></a>

## Corrections and exceptions

### 37 · Revise a submitted order

**Authorized manager**

1. For an eligible order choose Edit order. Check the number before changing dates, instructions, measurements or charges.
2. Enter a clear Reason. Review the changes and select Save changes. Check the revision and the updated tailor slip.
3. Tell the person holding the old slip to replace it. For delivered garments use Alteration when correcting fit.

![Revise a submitted order](screens/37-reason.png)

> If another person changed the order, reload and review their change before reapplying yours.

### 38 · Pause work safely

**Supervisor**

1. On the correct piece choose Put on hold. Enter the reason, such as waiting for fabric approval, and confirm.
2. Tell the person responsible for resolving the hold. Review the promised date with the customer if necessary.
3. Use Resume when work can continue. If the last stage was marked incorrectly, an authorized user can use Undo last step where offered and give a reason.

![Pause work safely](screens/38-hold.png)

> A hold is temporary. It preserves the piece for later work.

### 39 · Cancel remaining work

**Authorized manager**

1. Open NT/002. Confirm which pieces are still in work. Use Cancel piece for one item or Cancel order for all remaining pieces.
2. Enter a reason. Tick Fabric returned to the customer only after return. For started work enter the amount the shop keeps for each affected piece.
3. Review the financial effect before confirming Cancel order. Already handed-over pieces stay delivered.

![Cancel remaining work](screens/39-cancel.png)

> In this exercise Ali withdrew before cutting and paid no advance on NT/002. There is no money to return.

### 40 · Check a cancellation

**Manager or cashier**

1. Reopen the order. Check Cancelled, the affected shirt and the reason. Verify the other receipt, NT/001, remains closed.
2. Review the new totals and any refund due. Return money through the payment section when appropriate.
3. For an order entered entirely by mistake, use Delete order only with permission and after reversing its payments. Keep the reason on record.

![Check a cancellation](screens/40-cancelled.png)

> Deleting an erroneous entry hides it. Its issued number is never reused.

### 41 · Find an earlier transaction

**Counter staff**

1. Open Orders and search by receipt number, customer name or phone. For a shared phone, verify the name and delivery date.
2. Select the receipt number to inspect the order, payments and piece history. Confirm its status before making changes.
3. For a saved draft, reopen the draft to continue the same sale. For a submitted order, open the existing record to reprint.

![Find an earlier transaction](screens/41-orders.png)

> The two orders for Ali show different outcomes. NT/001 closed after delivery. NT/002 was cancelled before stitching.

### 42 · Refund or correct a payment

**Authorized cashier**

1. For money actually returned, open the order’s Refund section. Enter the amount within the allowed limit, method and reason.
2. Choose Refund once. Verify the payment record and balance. A refund can change the amount still owed.
3. For an incorrect entry instead, select Reverse beside the exact payment and provide the reason. Verify the reversing entry before recording the correct one.

![Refund or correct a payment](screens/42-refund.png)

> The screen illustrates available actions. No refund or reversal was made against the completed training sale.

<a id="chapter-46"></a>

## Management and closing the day

### 43 · Review daily operations

**Owner**

1. Open Dashboard. Select Today for closing or choose a date range. Check branch and garment filters before comparing totals.
2. Review pending orders, stitching, trials, ready items and overdue pieces. Assign follow-up to a named employee.
3. Compare order value, advances, payments received and outstanding balances. Open a figure to see supporting records.

![Review daily operations](screens/43-dashboard.png)

> This snapshot precedes cancellation of NT/002. It shows 1,700 received and 1,500 still outstanding on the repeat order.

### 44 · Reconcile cash and export

**Owner or cashier**

1. Open Payments received from Dashboard or Payment collections in Reports. Match dates and branch to your shift.
2. Compare each row to receipts and cash or bank records. The three cash payments on NT/001 total PKR 1,700. Count the advance only once.
3. Check Outstanding payments for balances still due. Use Print, Save as Excel or Save as PDF if authorized. Store exports securely.

![Reconcile cash and export](screens/44-report.png)

> Payment collections measure money received. Order value includes sales that may still be unpaid.

### 45 · Investigate a discrepancy

**Owner or auditor**

1. Start with the order’s History and Payments. Note the receipt number, time and staff member.
2. Open Audit log. Compare When, Who, Action, Reason and Change with the transaction. Review sensitive changes with the responsible manager.
3. Correct mistakes through the appropriate revision, refund or reversal action. Record any unresolved discrepancy before closing.

![Investigate a discrepancy](screens/45-audit.png)

> Use a named login for each employee so actions can be traced to the right person.

### 46 · Switch between Urdu and English

**All staff**

1. Choose اردو in the top bar. The page changes language and the menu moves to the right.
2. Confirm that the selected branch and customer are still correct. Use English in the top bar to switch back.
3. Choose the document language separately on the receipt page. Changing the screen language does not translate customer-entered names or notes.

![Switch between Urdu and English](screens/46-urdu.png)

> The example shows the same owner dashboard in Urdu. Staff can keep their preferred language for later visits.

<a id="chapter-50"></a>

## Messages and connected systems

### 47 · Choose message channels

**Shop administrator**

1. Open Message settings. Check the selected provider for each channel. Leave unapproved channels off.
2. Verify consent on the customer record. Select the channel and trial reminder time, then save.
3. Check delivery in Messages. Investigate failures there. Never resubmit a sale to retry a message.

![Choose message channels](screens/47-messages0.png)

> This release uses a test provider for SMS and WhatsApp. A test result does not establish that a real phone received a message.

### 48 · Check message wording

**Shop administrator**

1. Under Wording choose the channel and language. Review order, trial, ready, payment, date-change and cancellation wording.
2. Use the supported placeholders exactly as displayed. Check both languages and save.
3. In Send test choose the message type, enter an approved test destination and select Send test. Review the result before enabling channels.

![Check message wording](screens/48-wording.png)

> Keep unnecessary customer details out of reminders. Respect opt-outs.

### 49 · Grant external access

**Integration administrator**

1. Open Integrations → New API access only for an approved connection, such as an accounting system.
2. Enter a descriptive name. Limit addresses and set an expiry where appropriate. Select only the access needed by that system.
3. Choose Create. Transfer the one-time secret securely to the authorized integrator. Verify access with test records and revoke it when retired.

![Grant external access](screens/49-client.png)

> Normal counter work requires no API credentials. Never put a secret in a screenshot or staff handout.

### 50 · Monitor webhook delivery

**Integration administrator**

1. Choose New webhook. Enter the approved HTTPS address and tick only the events the receiving service needs.
2. Select Create. Give the signing secret privately to the integrator and have them verify signatures before accepting events.
3. Trigger a test event and review Recent webhook deliveries for status and attempts. Investigate failures with the receiver.

![Monitor webhook delivery](screens/50-hook.png)

> Finish the shift by resolving open exceptions, confirming the day’s totals and signing out of shared devices.

## Daily checklist

- **Opening** — Sign in with your own account. Verify the branch, date and units. Check overdue work, trials and pickups. Confirm backup health with the administrator.
- **At the counter** — Match the person, garment and measurements. Confirm price, dates and payment. Match both slips and the bag to one receipt number.
- **On the work floor** — Check Mine and Unassigned. Review altered values. Update only the pieces you handled. Escalate delays before the promised date.
- **At delivery** — Match the bag, settle the balance and tick only released pieces. Confirm the handover in History. Record any authorized exception.
- **Closing** — Compare collections by method with cash and bank records. Review refunds, reversals and outstanding balances. Follow up on failed messages, secure exports and sign out.
