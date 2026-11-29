# Chargemap

Brings your Chargemap charge history into Gladys: the last charging session and the spending of your Chargemap badge over the current month and year.

## Installation

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **Chargemap** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

Open the **Configuration** tab of the integration:

- **E-mail** and **Password**: those of your Chargemap account, the one you use on chargemap.com or in the Chargemap app. The password is stored as a secret in Gladys and only sent to Chargemap's own sign-in page.
- **Refresh interval**: how often the charge history is read, in seconds (default one hour, 15 minutes minimum).

Save: the integration signs in and shows its status. The **Test the connection and refresh** button signs in, reads the history at once and sums up what it found.

If the status says the sign-in was refused, check the e-mail and password, then sign in once on chargemap.com: Chargemap may be waiting for you to accept new terms. The integration stops trying until you change the credentials or press the test button, so a wrong password never locks your account.

## Usage

In **Discovery**, add the **Chargemap badge** device. It provides:

| Feature               | Unit    |
| --------------------- | ------- |
| Last session energy   | kWh     |
| Last session cost     | €       |
| Last session duration | minutes |
| Last session station  | text    |
| Energy this month     | kWh     |
| Spending this month   | €       |
| Sessions this month   | number  |
| Energy this year      | kWh     |
| Spending this year    | €       |
| Sessions this year    | number  |

A session counts in the month and year it started in. Show the values on a dashboard, or use them in a scene, for instance to send a message when the monthly spending goes over a budget.

## Limits

- Chargemap offers no public API for drivers: the integration reads the history of your user area like the website does. A change on Chargemap's side may break it until an update.
- Amounts are shown in euros.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-chargemap/issues).
