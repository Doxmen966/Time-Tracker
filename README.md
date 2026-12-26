# Time-Tracker

Arbeitszeiten auf Kostenstellen buchen: Tag, Stunden, fertig. Läuft als Web-App in einem einzigen Container, am Handy und am Rechner. Alle Daten bleiben auf deinem Server.

<p>
  <img src="docs/tabelle.png" width="68%" alt="Monatstabelle mit Kostenstellen als Zeilen und Tagen als Spalten">
  <img src="docs/tag.png" width="24%" alt="Tagesansicht am Handy mit Wochenleiste und Vorschlag vom letzten Arbeitstag">
</p>

- **Tag:** den letzten Arbeitstag mit einem Tipp übernehmen oder Stunden, Kostenstelle und Ort antippen. Offene Tage stehen daneben.
- **Tabelle:** Monat oder Woche direkt ausfüllen, mit Pfeiltasten und Einfügen aus Excel. „Zeitraum füllen“ bucht ganze Wochen auf einmal.
- **Vorgaben:** eintragen, wie viel in einem Monat auf welche Kostenstelle soll. „Verteilen“ schlägt Buchungen für die freien Tage vor und speichert erst nach deinem Okay. Vorhandene Buchungen bleiben.
- **Auswertung:** Summen je Kostenstelle, Kunde und Ort, Verlauf nach Projekt, Intern und Abwesenheit, Budget mit Resttagen, durchsuchbare Buchungen.
- **Kundenfarben:** unter **Einstellungen → Kundenfarben** bekommt jeder Kunde auf Wunsch eine eigene Farbe. Sie gilt in Tag, Tabelle und Auswertung.
- **Erinnerung:** täglich zur gewählten Uhrzeit, aber nur, wenn für den Tag noch Stunden fehlen. Der Knopf in der Nachricht bucht wie am letzten Arbeitstag.
- **Feiertage:** nach Bundesland (**Einstellungen → Arbeitstag**). Sie bleiben beim Verteilen frei, lösen keine Erinnerung aus und lassen sich mit einem Tipp auf die Kostenstelle „Feiertag“ buchen.
- **Export:** Excel mit einem Timesheet je Monat, oder CSV.
- **Import:** übernimmt Buchungen und Kostenstellen aus einem Obsidian-Vault.

## Auf Unraid installieren

1. Im Unraid-Terminal die Vorlage laden:

   ```sh
   wget -O /boot/config/plugins/dockerMan/templates-user/my-time-tracker.xml https://raw.githubusercontent.com/Doxmen966/time-tracker/main/unraid/time-tracker.xml
   ```

2. **Docker → Add Container**, bei *Template* **time-tracker** wählen und **Apply**.
3. `http://<IP deines Servers>:8586` öffnen und ein Passwort festlegen.

Alternativ kannst du das Passwort in der Vorlage als `APP_PASSWORD` setzen. Es hat dann immer Vorrang. Das hilft auch, wenn du es vergessen hast.

### HTTPS über Tailscale

Benachrichtigungen und das Installieren als App erlauben Browser nur über HTTPS. Ab Unraid 7 geht das direkt am Container:

1. In der Tailscale-Verwaltung unter **DNS** *MagicDNS* und *HTTPS Certificates* einschalten.
2. Den Container bearbeiten, **Use Tailscale** einschalten, als Hostname `zeiten` eintragen und bei **Tailscale Serve** *Serve* wählen, nicht *Funnel*.
3. **Apply**, danach im Log des Containers dem Link zur Anmeldung folgen.

Die App ist dann in deinem Tailnet unter `https://zeiten.<dein-tailnet>.ts.net` erreichbar. Mehr dazu in der [Anleitung von Unraid](https://docs.unraid.net/unraid-os/system-administration/secure-your-server/tailscale).

### Aufs Handy

- **Android:** die HTTPS-Adresse in Chrome öffnen, im Menü **App installieren**. Danach in der App die Erinnerung einschalten und unter **Einstellungen** eine Testnachricht senden. Das gilt pro Browser und Gerät.
- **Brave** blockiert Nachrichten ab Werk. In den Brave-Einstellungen unter Datenschutz die Google-Dienste für Push-Nachrichten erlauben und Brave neu starten.
- **iPhone:** in Safari **Teilen → Zum Home-Bildschirm**, die App von dort öffnen und dann die Nachrichten einschalten.

Die Nachricht selbst kommt auch ohne Tailscale an. Zum Buchen muss das Gerät verbunden sein.

### Daten aus Obsidian übernehmen

Den Vault bei GitHub über **Code → Download ZIP** laden und in der App unter **Einstellungen** auswählen. Gelesen werden nur `30_Zeiterfassung` und `50_Stammdaten/Kostenstellen`, das Entpacken passiert im Browser. Der Import ergänzt, was fehlt, und ändert nichts Vorhandenes. Er lässt sich also wiederholen.

### Updates

Jede Änderung auf `main` wird getestet und als neues Image nach `ghcr.io/doxmen966/time-tracker` gebaut. Unraid zeigt beim Container dann **apply update** an (oder über **Check for Updates**). Die Daten bleiben dabei erhalten.

### Sichern

Alles liegt in `/mnt/user/appdata/time-tracker`. Die App legt dort unter `backups` jeden Tag eine vollständige Kopie der Datenbank an und behält die letzten 14. Zum Zurückspielen den Container stoppen, `zeiten.db-wal` und `zeiten.db-shm` löschen und die Kopie als `zeiten.db` ablegen.

## Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `APP_PASSWORD` | leer | Festes Passwort. Leer: wird beim ersten Öffnen festgelegt. |
| `TZ` | von Unraid | Zeitzone für Erinnerung und Tageswechsel |
| `PUID` / `PGID` | `99` / `100` | Besitzer der Daten |
| `PORT` | `8080` | Port im Container |

## Entwickeln

Node 22.18 oder neuer.

```sh
npm install
npm run dev        # App auf http://localhost:5173, Server auf 8080
npm test
npm run typecheck
npm run build && npm run demo   # mit erfundenen Beispieldaten, Passwort demo1234
```

`shared/` enthält alles, was Server und Oberfläche teilen (Typen, Berechnungen, Prüfungen, Import), `server/` die API mit SQLite, `src/` die Oberfläche in React. Echte Buchungen und Kostenstellen gehören nicht ins Repo.
