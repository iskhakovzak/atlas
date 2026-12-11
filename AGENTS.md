# Atlas: instructions for the next agent

Before any work, read PROJECT_CONTEXT.md, ARCHITECTURE.md and TODO.md, then inspect the relevant code and tests.

Before any UI work, read DESIGN.md: the design system (colours, type, spacing, components, the owner's do and don't). Its values are those of app/tokens.css; new CSS uses those roles, and tests/design-md.test.mjs fails if colour literals outside the tokens grow.

## Rules

- Preserve the current flow: client UI → authenticated API → domain action → D1 state.
- Do not rewrite working modules only for style. Make small, compatible changes.
- Keep old stored orders/carts/accounts compatible. New state fields must remain optional in Zod schemas unless a migration exists.
- Never delete a product feature without an explicit product decision.
- Server code must validate/recompute customer-supplied USD conversion, weight, account identity, role and state.
- Keep importer security: explicit store allowlist; HTTPS only; no credentials/ports; redirect validation; timeout/body limits; safe images.
- Keep writes scoped to authenticated identity and same-origin requests. Only ATLAS_OPERATOR_EMAIL grants operator access.
- Do not present demo FX/tariffs/customs content as live commercial quotes.
- Payments, purchase and delivery are simulated. Never imply a card charge or real shipment exists.

## Product invariants

- Import is editable assistance; it never guarantees stock, price, shipping or customs clearance.
- Quote lines stay separate: item, service, buyout, conversion, merchant shipping, international shipping, delivery margin, international reserve and optional services. Preserve older optional fee fields with zero/default values.
- International shipping weight is boxed weight + 0.3 kg packaging once per parcel (no extra safety allowance), rounded up to 10 g, at least 1 kg per merchant parcel; the warehouse weighs a store parcel once and keeps the 1 kg minimum.
- International freight has a 1 kg minimum per merchant parcel. Cart lines from the same source host and dispatch country share one parcel allowance; the server recomputes and allocates that parcel quote across the lines.
- Store delivery to the warehouse costs $7.99 once per store order (same store host and dispatch country) below `pricing.storeShippingFreeFromUsd` ($100 by default). Orders at or above the threshold have zero store delivery. Old orders keep their stored reserve and settlement rules.
- On older orders with a reserve, manager-confirmed merchant shipping below reserve credits balance; higher amount requires customer approval.
- Warehouse actual/dimensional settlement also refunds or requests approval.
- Warehouse service offers are server-owned in the versioned pricing settings; new cart/order service fields remain optional so old state still parses. Checkout selections are requests, not consent to a future charge or work. Snapshot the configured terms, require operator feasibility/price confirmation and the customer's explicit exact-price approval before any simulated completion, or record an operator unavailable reason; block weighing while requests remain unresolved.
- Do not present warehouse-service rates or the completion flag as live commercial prices or physical fulfilment. Keep insurance disabled until insurer, coverage, exclusions and claims handling are verified; do not enable it through ordinary admin pricing edits.
- Checkout requires customs consent. VAT is 12% of the bill after discounts and before internal balance and customs advances.
- Zara adapter must retain selected colour, available sizes, price, photo and RON support.

## Completion

- Update these handoff documents after meaningful product, architecture, API, persistence, environment or deployment changes.
- Add new known issues to TODO.md.
- Run:

~~~
npm run lint
node --experimental-strip-types --test tests/*.test.mjs
npm run build
~~~

- State any verification that could not be run.
- Never commit local runtime folders, credentials, cookies, build output or D1 state.

## Coordinated work

- For a multi-agent objective, read `ATLAS_AGENT_TEAM.md` before delegating. Use one writer per file family, require a structured handoff, and let the coordinator alone integrate or publish.
