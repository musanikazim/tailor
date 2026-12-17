# Connecting other software to the Tailor Shop API

This guide is for developers who connect a website, an accounts program or
another system to one shop. The full reference, with every route, field and
example, is the live API page at `https://<your-shop-address>/api/docs`. A
Postman collection is in [tailor.postman_collection.json](tailor.postman_collection.json)
(regenerate it with `pnpm --filter @tailor/contract run postman`).

All addresses below start with `https://<your-shop-address>/api/v1`.

## 1. Getting access

A shop user with **Manage API access** opens **Settings > Integrations** and
creates an access entry. They choose:

- **Type**
  - _API key_: one value sent in the `X-Api-Key` header. Simplest; good for a
    server that talks to one shop.
  - _Client ID and secret_: the OAuth 2.0 client credentials flow. Use it
    when your platform already handles OAuth tokens.
- **Access (scopes)**: only what the software needs.
- Optionally the **addresses** it may call from and an **end date**.

The key or secret is shown **once**. Store it in your own secret store. If it
leaks, press **New secret** (the old one stops at once) or **Revoke**.

| Scope               | Allows                                                   |
| ------------------- | -------------------------------------------------------- |
| `customers:read`    | Read customers                                           |
| `customers:write`   | Read, create and edit customers                          |
| `orders:read`       | Read orders and the forms they use                       |
| `orders:write`      | Read, create, edit and submit orders                     |
| `measurements:read` | See measurement values (without it they come back empty) |
| `workflow:write`    | Read the work list and move pieces through the stages    |
| `payments:read`     | See amounts, payments and balances                       |
| `payments:write`    | Record payments together with `payments:read`            |
| `forms:read`        | Read garment forms                                       |
| `forms:write`       | Change garment forms                                     |
| `reports:read`      | Read the dashboard and reports                           |
| `webhooks:manage`   | Set up webhooks and replay deliveries                    |

Without `payments:read`, orders come back as the _work view_, which has no
amount fields at all. API access cannot manage users, roles or other API
access; those stay with shop staff.

## 2. Signing each request

**API key**

```http
GET /api/v1/orders?limit=20
X-Api-Key: key_3f9a2b7c1d4e5f60.Zm9vYmFy...
```

**Client ID and secret**

```http
POST /oidc/token
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&scope=orders:write%20customers:write
```

The answer has `access_token` (valid 15 minutes). Send it as
`Authorization: Bearer <token>`. Ask for a new one when it runs out. A token
can carry fewer scopes than the client holds, never more.

## 3. Rules every call follows

- **Changes need an `Idempotency-Key` header** where the reference says so
  (creating customers, orders, payments, submitting). Use a new UUID for each
  intended change and the same one when you retry it. A repeat gets the first
  answer and changes nothing.
- **Edits carry `version`**. If someone changed the record first you get
  `409 VERSION_CONFLICT`; read it again and redo your change.
- **Amounts are strings** with two decimals, such as `"1500.00"`. Never send
  floating-point numbers.
- **Errors** are `application/problem+json` with a stable `code`, such as
  `VALIDATION_FAILED` (with an `errors` list), `PERMISSION_DENIED` or
  `RATE_LIMITED`. Show `requestId` when you ask the shop for help.
- **Rate limit**: 120 requests per minute per access entry by default
  (`API_CLIENT_RATE_LIMIT`). Over it you get `429`; wait for the next minute.
- **Lists** are paged: pass `limit`, then the `nextCursor` you got as
  `cursor`, until `nextCursor` is `null`.

## 4. Common tasks

**Take an order from the shop website** (scopes `customers:write`,
`orders:write`, and `measurements:read` if you send measurements):

1. `GET /forms?usable=true`: find the garment and its `published.id`, and the
   field keys it asks for.
2. `GET /customers?q=<phone>`, or `POST /customers` to add the customer.
3. `POST /orders` with `branchId`, `customerId`, dates and `lines` (each with
   `formVersionId`, `quantity`, `chargePerPiece` and `values`). This saves a
   draft.
4. `POST /orders/{id}/submit` with the draft's `version`. The answer has the
   receipt number.

**Send payments to an accounts program** (scope `payments:read`): subscribe
to `payment.received` and `payment.reversed`, then read
`GET /orders/{orderId}` for the amounts.

**Tell a customer app the order is ready** (scope `orders:read`): subscribe
to `piece.ready`, then read `GET /orders/{orderId}`; its `status` is `ready`
once every piece is.

## 5. Webhooks

Set up in **Settings > Integrations** or with `POST /webhook-subscriptions`
(scope `webhooks:manage`). The address must be public `https`. The signing
secret (`whsec_...`) is shown once.

Each event is a `POST` with a JSON body:

```json
{
  "id": "0193b5a4-2a00-7000-8000-00000000000a",
  "type": "piece.ready",
  "apiVersion": "v1",
  "occurredAt": "2027-01-14T11:20:00.000Z",
  "data": { "orderId": "...", "pieceId": "...", "from": "finalized", "to": "ready_for_delivery" }
}
```

`data` holds record IDs and a few plain facts, never names, phone numbers or
amounts. Read the record with your own access to get the rest.

Headers: `X-Event-Id` (same as `id`; the same event may arrive twice, so skip
IDs you have seen), `X-Timestamp` (Unix seconds) and `X-Signature`.

**Check the signature before trusting the body:**

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function isGenuine(secret, headers, rawBody) {
  const timestamp = Number(headers['x-timestamp']);
  if (Math.abs(Date.now() / 1000 - timestamp) > 300) return false; // older than 5 minutes
  const expected = `sha256=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
  const given = String(headers['x-signature'] ?? '');
  return (
    given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  );
}
```

Use the body exactly as received (not re-encoded JSON). Answer `2xx` within 10
seconds; do slow work afterwards. Anything else counts as a failure and is
tried again after 1, 5, 30, 120, 360 and 900 minutes, then marked failed. The
shop can send a failed or delivered event again from the deliveries list or
with `POST /webhook-deliveries/{id}/replay`.

Events: `customer.created`, `customer.updated`, `order.submitted`,
`order.revised`, `order.cancelled`, `order.deleted`, `order.closed`,
`piece.assigned`, `piece.stitched`, `piece.alteration_requested`,
`piece.ready`, `piece.delivered`, `piece.cancelled`, `payment.received`,
`payment.refunded`, `payment.reversed`.

## 6. Trying it safely

The sample data (`pnpm db:seed`) creates a sandbox API key for shop `DEMO1`,
written to `sample-credentials.txt`. Point Postman at
`http://localhost:8080/api/v1` with that key. On a test machine only,
`WEBHOOK_ALLOW_PRIVATE=true` in `.env.custom` lets webhooks reach local
addresses such as `http://localhost:4000/hook`. Never set it on a real
installation.
