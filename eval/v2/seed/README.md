# Stockroom

Inventory and order service for a small online tea shop. Plain Node.js (ES modules), no dependencies.

- `src/store.js`: in-memory store with JSON load/save; every module takes the store as its first argument.
- `src/catalog.js`, `src/customers.js`: items and customers.
- `src/inventory.js`: stock per item and warehouse (`WH-SZ-01`, `WH-BJ-02`, `WH-CD-03`), reservations.
- `src/orders.js`: order lifecycle (draft → placed → paid → shipped → delivered, or cancelled).
- `src/pricing.js`, `src/money.js`: totals; money is always integer cents.
- `src/report.js`, `src/cli.js`: text reports and a small CLI.
- `logs/`: production logs pulled from the server, for debugging.
- `data/`: data exports (the old shop's catalog).
- `docs/`: vendor documents (PayLane payment API, carrier rate card).

Run the tests with `npm test`.
