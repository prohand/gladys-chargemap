# Chargemap

Holt Ihren Chargemap-Ladeverlauf in Gladys: den letzten Ladevorgang und die Ausgaben Ihres Chargemap-Ladeausweises im laufenden Monat und Jahr.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Chargemap** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration:

- **E-Mail** und **Passwort**: die Ihres Chargemap-Kontos, das Sie auf chargemap.com oder in der Chargemap-App verwenden. Das Passwort wird in Gladys als Geheimnis gespeichert und nur an die Anmeldeseite von Chargemap gesendet.
- **Aktualisierungsintervall**: wie oft der Ladeverlauf gelesen wird, in Sekunden (standardmäßig eine Stunde, mindestens 15 Minuten).

Speichern Sie: Die Integration meldet sich an und zeigt ihren Status. Die Schaltfläche **Verbindung testen und aktualisieren** meldet sich an, liest den Verlauf sofort und fasst das Ergebnis zusammen.

Wird die Anmeldung abgelehnt, prüfen Sie E-Mail und Passwort und melden Sie sich einmal auf chargemap.com an: Eventuell müssen neue Bedingungen akzeptiert werden. Die Integration versucht es erst wieder, wenn Sie die Zugangsdaten ändern oder die Testschaltfläche drücken, damit ein falsches Passwort Ihr Konto nie sperrt.

## Verwendung

Fügen Sie unter **Erkennung** das Gerät **Chargemap badge** hinzu. Es liefert:

| Funktion                         | Einheit |
| -------------------------------- | ------- |
| Energie des letzten Ladevorgangs | kWh     |
| Kosten des letzten Ladevorgangs  | €       |
| Dauer des letzten Ladevorgangs   | Minuten |
| Ladestation des letzten Vorgangs | Text    |
| Energie dieses Monats            | kWh     |
| Ausgaben dieses Monats           | €       |
| Ladevorgänge dieses Monats       | Anzahl  |
| Energie dieses Jahres            | kWh     |
| Ausgaben dieses Jahres           | €       |
| Ladevorgänge dieses Jahres       | Anzahl  |

Ein Ladevorgang zählt in dem Monat und Jahr, in dem er begonnen hat. Zeigen Sie die Werte auf einem Dashboard an oder nutzen Sie sie in einer Szene, etwa für eine Nachricht, wenn die Monatsausgaben ein Budget überschreiten.

## Einschränkungen

- Chargemap bietet keine öffentliche API für Fahrer: Die Integration liest den Verlauf Ihres Benutzerbereichs wie die Website. Eine Änderung bei Chargemap kann sie bis zu einem Update unterbrechen.
- Beträge werden in Euro angezeigt.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Gladys-Community-Forum](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-chargemap/issues).
