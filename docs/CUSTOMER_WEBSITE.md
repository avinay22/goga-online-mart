# Customer website

The customer website lives in `src/app/(market)`, with its shared parts in
`src/components/market`. It uses the Fastify backend through the existing
`/api/nijomart` bridge and the generated client. No backend file was changed for it.

## Pages

| Address | What it does |
| --- | --- |
| `/` | The market street: shops, categories, products |
| `/browse` | Categories, search and sorting |
| `/shops/[id]`, `/products/[id]` | One shop, one product |
| `/basket` | Basket, delivery time, bill, order |
| `/address` | Saved addresses and the map pin |
| `/join`, `/verify` | Register, log in, WhatsApp check |
| `/orders`, `/orders/[id]` | Orders, payment, tracking, delivery code, rating, problem report |
| `/account`, `/saved`, `/help` | Account, saved things, messages to the team |

## Change the season

Open `src/components/market/season.ts` and change `ACTIVE_SEASON`. To add a season, add it
to `SEASONS` there and add its colours to `market.css` under `[data-season="name"]`.

## Launch categories

The backend keeps all its categories. The website shows only the five in
`src/components/market/categories.ts`.

## Settings

- `NEXT_PUBLIC_NIJOMART_WHATSAPP`: the team's WhatsApp Business number with country code
  (digits only). Without it, the WhatsApp button stays hidden.
- The bridge settings are in `docs/PRODUCTION_WEB_BRIDGE.md`.

## Before launch

- Guests share the backend limit `rate_limit.unauth_max_requests` (30 a minute for each
  internet address). Many phones on one mobile network can share an address, so review it.
- The map uses OpenStreetMap's public tiles. Choose a paid or self-hosted tile service
  before traffic grows.
- Payment opens Cashfree in sandbox mode only, the same as the backend.
