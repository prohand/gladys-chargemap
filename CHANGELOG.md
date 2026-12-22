# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.3.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.3.0] - 2026-11-30

### Added

- Scene triggers: new Chargemap charging session (filter on the station), monthly spending reached (10 to 500 €), Chargemap connection lost (filter on the reason) and restored, with their scene variables.
- Scene action "Refresh the Chargemap history": reads the history at once and hands the totals of the month or year and the last session over to the following actions.
- "Chargemap badge" dashboard widget: spending, energy and sessions of the month or year, connection state, last session, refresh button and link to chargemap.com.
- German and Spanish texts in the whole manifest (configuration, action, triggers, scene action, widget) and in the messages of the integration (connection status, action results).
- "Scenes and dashboards" section in the four documentation files.

### Changed

- `SECURITY.md` names the Chargemap integration and links to the Security tab of its repository.

### Fixed

- A poll skipped during the 5-minute retry delay no longer reports the connection to Chargemap as restored.

## [1.2.0] - 2026-11-29

- Maintenance release, no functional change.

## [1.1.0] - 2026-11-29

### Added

- First version of the Chargemap integration, created from the Gladys JavaScript template.
- Chargemap account sign-in (e-mail and password) and reading of the charge history.
- "Chargemap badge" device: energy, cost, duration and station of the last charging session, energy, spending and number of sessions of the current month and year.
- "Test the connection and refresh" button in the Configuration screen.
- User documentation in English, French, German and Spanish, and a cover drawn for the integration.

### Changed

- Catalog descriptions written in English, French, German and Spanish.
- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).

### Removed

- Demonstration code of the template: demo devices, Open-Meteo weather station, example scenes and widget.

[Unreleased]: https://github.com/prohand/gladys-chargemap/compare/v1.3.1...HEAD
[1.3.1]: https://github.com/prohand/gladys-chargemap/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/prohand/gladys-chargemap/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/prohand/gladys-chargemap/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/prohand/gladys-chargemap/releases/tag/v1.1.0
