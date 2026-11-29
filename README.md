# Chargemap

Chargemap charging sessions and badge spending in [Gladys Assistant](https://gladysassistant.com): the last charging session (energy, cost, duration, station) and the energy, spending and number of sessions of the current month and year.

_Sessions de recharge et dépenses du badge Chargemap dans Gladys Assistant._

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: in development. Follow the progress in the [issues](https://github.com/prohand/gladys-chargemap/issues).

## Install

From Gladys: **Integrations** → external integrations store → **Chargemap** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## How it works

Chargemap publishes no API for drivers. The integration signs in to the Chargemap account like the website does (Keycloak sign-in at `signin.chargemap.com`, see `src/chargemap.js`), reads the charge history of the user area, and sums it up (`src/sessions.js`) on the badge device (`src/devices/badge.js`). The history endpoint (`SESSIONS_PATH`) and the field names are the parts to adapt if Chargemap changes its website.

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-chargemap · Open in a codespace: https://codespaces.new/prohand/gladys-chargemap

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-chargemap:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
