# Diachronic

> [🇬🇧 English](https://github.com/johannes-kaindl/diachronic/blob/main/README.md) · 🇩🇪 Deutsch

**Änderungen nachverfolgen für Markdown: Stände je Notiz, Vorschläge auf Wortebene zum Annehmen oder Ablehnen, Kommentare und eine Prüf-Seitenleiste.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/diachronic?label=release)](https://github.com/johannes-kaindl/diachronic/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20Desktop%20und%20Mobil-7c3aed)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/diachronic/main/docs/images/hero-clip.webp" width="800" alt="Eine Notiz namens Robin's party. Der Befehl „Mark changes“ zeigt zwei Vorschläge im Text: Aus Friday wird Saturday, dazu die neue Zeile „Bring a chair.“ Der erste wird behalten, der zweite verworfen."></p>

<p align="center">„Mark changes“ macht aus deinen Änderungen Vorschläge; einen behalten, den anderen verwerfen. Die Knöpfe im Text sind eine Einstellung, ab Werk stehen die Karten in der Seitenleiste. Die Pausen sind zum Lesen geschnitten.</p>

Eine Kollegin schreibt einen Brief in Obsidian und schickt ihn dir als Markdown-Datei. Du überarbeitest ihn frei, Diachronic vergleicht deine Fassung mit dem, was du bekommen hast, und schreibt die Unterschiede als Vorschläge in die Datei. Sie sieht jede Änderung auf einer eigenen Karte, nimmt an oder lehnt ab, kommentiert und schreibt weiter. Die Vorschläge sind schlichtes [CriticMarkup](https://criticmarkup.com/) im Text, die Datei bleibt also ohne das Plugin lesbar.

## Features

- **Stände je Notiz.** Jede Runde beginnt mit einem gespeicherten Stand; du kannst die Stände einer Notiz auflisten, zwei beliebige Wort für Wort vergleichen und einen wiederherstellen. Ältere Stände liegen als kleine Änderungen vor, nicht als Kopien.
- **Eine Notiz je Stand.** Zu jedem gespeicherten Stand entsteht auch eine kleine Notiz mit Nachricht, Autor, Zeit und einem Link auf die Notiz, zu der er gehört, als Eigenschaften für eine Base (zum Beispiel: wer wann welchen Stand festgehalten hat, an welchen Notizen). Die Stand-Datei selbst bleibt, wie sie ist.
- **Vorschläge, die du einzeln entscheidest.** „Änderungen markieren“ macht aus dem Unterschied zum Eingang Einfügungen, Löschungen und Ersetzungen. Geschrieben wird erst, wenn du einen Befehl startest.
- **Prüf-Seitenleiste.** Eine Karte je Änderung mit Annehmen, Ablehnen und Kommentar, Kommentarfäden mit Antworten und „Erledigt“, in Textreihenfolge. Funktioniert auch auf dem Telefon.
- **Kommentare** an Änderungen und an beliebigen Textstellen.
- **Zurückschicken und übernehmen.** „Zurückschicken“ fragt, ob du die Notiz oder ein Redline-PDF schickst, zählt die Runde hoch und öffnet das Teilen-Menü; eine zurückgekommene Datei mit derselben Dokument-Kennung wird als nächste Runde angeboten. Haben beide Seiten geändert, werden die Änderungen zusammengeführt, wo das sicher ist: Was die Gegenseite am Text geändert hat, steht als Vorschlag da; wo es nicht sicher ist, wird nichts geschrieben und du siehst den Unterschied. Siehe [Zurückschicken und die Antwort übernehmen](https://github.com/johannes-kaindl/diachronic/blob/main/docs/how-to/send-and-take-over.md) (auf Englisch).
- **Drei Prüfansichten.** Karten in der Seitenleiste, auf Wunsch auch Knöpfe ✓ und ✕ im Text oder eine Prüffassung, die wie das Redline-PDF aussieht.
- **KI-Korrektur (wahlweise).** „KI-Korrektur“ schickt den Text der Notiz an ein Sprachmodell deiner Wahl und schreibt dessen Korrekturen als Vorschläge, die du wie alle anderen annimmst oder ablehnst.
- **Freigeben.** Sind keine Änderungen mehr offen, speichert „Freigeben“ die Version v1, nimmt die Kommentare aus dem Text und setzt den Status im Frontmatter.
- **Ohne Plugin lesbar.** Die Marken stehen als einfacher CriticMarkup-Text in der Notiz, andere CriticMarkup-Plugins können sie lesen. Mit Diachronic sind Einfügungen unterstrichen und Löschungen durchgestrichen, nie allein über Farbe.

## Voraussetzungen

- **Obsidian 1.16.2+**, Desktop und Mobil (iPhone und iPad).
- Kein weiteres Plugin. Alles außer der KI-Korrektur läuft ohne Netz. Diachronic schreibt die Notizen, an denen du arbeitest, ihre eigenen Ordner der Stände und der Stand-Notizen, ihre Einstellungen und Sicherungskopien in ihrem Plugin-Ordner und beim **Zurückschicken** eine Kopie der Notiz zum Teilen in den Vault-Ordner `.diachronic-export`. Nach der Übernahme einer zurückgekommenen Datei wandert diese in den Papierkorb (wie in Obsidian eingestellt).
- **Netz:** Der Text einer Notiz wird nur gesendet, wenn du **KI-Korrektur** startest (ohne Eigenschaften und verborgenen Block), an den dafür eingestellten Endpunkt: einen aus dem [LLM Endpoint Manager](https://github.com/johannes-kaindl/llm-endpoint-manager), falls installiert, sonst einen aus der Liste in den Einstellungen von Diachronic. Der Endpunkt kann auf deinem Rechner liegen oder auf einem Server anderswo; du entscheidest. Beim Öffnen des Verbindungs-Abschnitts der Einstellungen werden die Endpunkte außerdem gefragt, ob sie erreichbar sind und welche Modelle sie anbieten, ohne Text aus Notizen.

## Installation

### Community-Plugins

**Einstellungen → Community-Plugins → Durchsuchen**, nach **Diachronic** suchen, installieren und aktivieren.

### Manuell

`main.js`, `manifest.json` und `styles.css` aus dem [aktuellen Release](https://github.com/johannes-kaindl/diachronic/releases) nach `<Vault>/.obsidian/plugins/diachronic/` legen (bei abweichendem Konfigurationsordner dort), dann **Diachronic** unter **Einstellungen → Community-Plugins** aktivieren.

### BRAT (Beta)

Das Plugin BRAT installieren, **Add beta plugin** wählen und das Repository `johannes-kaindl/diachronic` eintragen.

### Aus dem Quelltext

```bash
git clone https://github.com/johannes-kaindl/diachronic
cd diachronic
npm install
npm run build   # erzeugt main.js
```

## Quickstart

1. **Einstellungen → Diachronic** öffnen und deinen Namen eintragen. Er steht an jedem Vorschlag und Kommentar von dir.
2. Die erhaltene Notiz öffnen und **Als Eingang festhalten** ausführen (Befehlspalette). Die Notiz bekommt eine Dokument-Kennung in den Eigenschaften und einen ersten Stand.
3. Den Text frei überarbeiten, ohne besonderen Modus.
4. **Änderungen markieren** ausführen. Deine Änderungen erscheinen als Vorschläge im Text.
5. **Seitenleiste öffnen**: die Vorschläge als Karten, annehmen, ablehnen oder kommentieren.
6. **Zurückschicken** fragt nach der Form (die Notiz, oder ein Redline-PDF für jemanden ohne Diachronic), zählt die Runde hoch und öffnet das Teilen-Menü für die Datei.

## Verwendung

<a href="https://raw.githubusercontent.com/johannes-kaindl/diachronic/main/docs/images/review.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/diachronic/main/docs/images/thumbs/review.png" width="380" alt="Die Prüf-Seitenleiste: drei Änderungskarten mit Annehmen, Ablehnen und Kommentar und eine Kommentarkarte mit Antworten und Erledigt"></a><br><sub>Auf die Vorschau klicken für das Bild in voller Größe</sub>

- **Tab „Prüfen“:** eine Karte je Änderung (Autor, Zeit, Art, die Wörter drumherum) und je Kommentarfaden. Ein Klick auf eine Karte springt zur Stelle; ein Klick auf eine Marke im Text öffnet ihre Karte. „Alle annehmen“ und „Alle ablehnen“ speichern vorher einen Stand und fragen nach.
- **Tab „Stände“:** die Stände der Notiz nach Runden. Einen wählen, um ihn mit dem aktuellen Text oder einem anderen Stand zu vergleichen oder ihn wiederherzustellen. Beim Wiederherstellen wird der jetzige Text vorher gespeichert. Darunter listet der Tab die Kopien, die Plugins desselben Baukastens von dieser Datei gesichert haben, bevor sie sie änderten, nach Plugin gruppiert. Die Kopien anderer Plugins lassen sich hier nur ansehen (zurückholen geht in dem Plugin, das sie gesichert hat); die Kopien, die Diachronic vor einer Entscheidung im Lesemodus gesichert hat, lassen sich wiederherstellen. Diese Kopien bleiben auf dem Gerät.

<img src="https://raw.githubusercontent.com/johannes-kaindl/diachronic/main/docs/images/diff.png" width="820" alt="Wortgenauer Vergleich in einer Spalte: das gelöschte Wort durchgestrichen, die eingefügten Wörter unterstrichen">

- **Knöpfe über den Karten:** Änderungen markieren, Auswahl kommentieren, KI-Korrektur, Prüffassung öffnen, Zurückschicken, Freigeben, Diese Datei als nächste Runde übernehmen, Stand festhalten…, Redline-PDF und Saubere Fassung als PDF stehen oben im Tab „Prüfen“, keiner davon braucht die Befehlspalette. Bei einer nicht geführten Notiz steht dort nur das Übernehmen.
- **Prüfansicht** (Einstellung): *Karten in der Seitenleiste*, *Auch Knöpfe im Text* (✓ und ✕ hinter jeder offenen Änderung) oder *Auch eine Prüffassung wie das Redline-PDF* (Kommentare am Rand; in dieser Stellung öffnet ein Klick auf eine Marke die Prüffassung). Die Karten bleiben in jeder Stellung, und der Befehl **Prüffassung öffnen** geht immer, egal was hier gewählt ist.
- **KI-Korrektur:** braucht eine geführte Notiz ohne offene und ohne unmarkierte Änderung mit höchstens 24 000 Zeichen. Der Text davor wird als Stand gesichert, die Korrekturen kommen als Vorschläge an. Eine Antwort, die Code, Links oder vorhandene Marken ändert oder in der Länge weit abweicht, wird abgelehnt, und nichts wird geschrieben.
- **Befehle:** Seitenleiste öffnen, Als Eingang festhalten, Stand festhalten…, Änderungen markieren, Auswahl kommentieren, KI-Korrektur, Prüffassung öffnen, Nächste Änderung annehmen, Nächste Änderung ablehnen, Zurückschicken, Diese Datei als nächste Runde übernehmen, Freigeben, Redline-PDF, Saubere Fassung als PDF. Hotkeys unter Einstellungen → Tastenkombinationen; es sind keine gesetzt.
- **Farbe je Autor:** eine Einstellung, standardmäßig aus. Die Art einer Änderung zeigt immer die Form.

## Kommandozeile

Mit eingeschaltetem Kommandozeilen-Zugang von Obsidian (allgemeine Einstellungen) kennt das Plugin eigene Befehle. Sie brauchen Obsidian ab 1.12.2, laufen als `obsidian <Befehl>` gegen die laufende Desktop-App und antworten auf Englisch. In einem Vault, der nicht der Standard-Vault ist, erreicht sie nur `vault=<name>` an erster Stelle, sonst antwortet das CLI `Error: Command … not found`. Der Exit-Code des CLI ist auch bei Fehlern 0 und stderr leer; für Skripte `format=json` und `ok` lesen (`obsidian-shell run` macht daraus Exit 20).

| Befehl | Parameter | Wirkung |
|---|---|---|
| `diachronic:status` | | Befehle und Einstellungen, nie der Autorname |
| `diachronic:changes` | `path=` oder `file=`; `limit=` | liest offene Vorschläge und Kommentarfäden einer geführten Notiz |
| `diachronic:stands` | `path=` oder `file=`; `limit=` | liest die Stände der Notiz, den jüngsten zuerst |
| `diachronic:diff` | `path=` oder `file=`; `stand=`; `against=`, `limit=` | Wort-Vergleich eines Standes mit dem jetzigen Text oder mit einem zweiten Stand |
| `diachronic:hold-incoming` | `path=` oder `file=`; `dry-run` | schreibt: Notiz als Eingang festhalten |
| `diachronic:mark-changes` | `path=` oder `file=`; `dry-run` | schreibt: Änderungen als Vorschläge markieren |
| `diachronic:save-stand` | `path=` oder `file=`; `name=`, `dry-run` | schreibt: den jetzigen Text als Stand sichern; die Notiz bleibt |
| `diachronic:accept`, `diachronic:reject` | `path=` oder `file=`; `id=`, `dry-run` | schreibt: einen offenen Vorschlag entscheiden (Kennung aus `diachronic:changes`) |
| `diachronic:accept-all`, `diachronic:reject-all` | `path=` oder `file=`; `overwrite`, `dry-run` | schreibt: alle offenen Vorschläge entscheiden, vorher ein Stand |
| `diachronic:comment` | `path=` oder `file=`; `id=` oder `quote=` (mit `occurrence=`), `comment=`, `dry-run` | schreibt: Kommentar an eine Änderung oder an zitierte Wörter der Notiz |
| `diachronic:reply` | `path=` oder `file=`; `id=`, `comment=`, `dry-run` | schreibt: Antwort in einem Kommentarfaden |
| `diachronic:resolve`, `diachronic:reopen` | `path=` oder `file=`; `id=`, `dry-run` | schreibt: Faden erledigen oder wieder öffnen |
| `diachronic:restore` | `path=` oder `file=`; `stand=`, `overwrite`, `dry-run` | schreibt: einen Stand zurückholen; der jetzige Text wird vorher gesichert |
| `diachronic:release` | `path=` oder `file=`; `overwrite`, `dry-run` | schreibt: die Notiz freigeben; abgelehnt, solange Änderungen offen sind |
| `diachronic:send-back` | `path=` oder `file=`; `unmarked=send`, `dry-run` | schreibt: Runde hochzählen, Ausgangs-Stand sichern, Kopie nach `.diachronic-export` legen (ohne Teilen-Menü) |
| `diachronic:take-over` | `path=` oder `file=` (die zurückgekommene Datei); `delete`, `dry-run` | schreibt: die Datei in die Notiz mit derselben Dokument-Kennung übernehmen, die Datei in den Papierkorb |
| `diachronic:adopt` | `path=` oder `file=`; `into=`, `delete`, `dry-run` | schreibt: eine Datei mit unbekannter Kennung in die genannte Notiz übernehmen |
| `diachronic:keep-as-new` | `path=` oder `file=`; `dry-run` | schreibt: eine Datei mit unbekannter Kennung als eigenes Dokument führen |
| `diachronic:mark-returned` | `path=` oder `file=`; `sender=`, `dry-run` | schreibt: nach der Übernahme markieren, was die Gegenseite unmarkiert geändert hat |

- **Die Schalter `overwrite` und `delete`** stehen für die Rückfrage der App: `overwrite` vor `accept-all`, `reject-all`, `restore` und `release`, `delete` vor `take-over` und `adopt`, die die zurückgekommene Datei in den Papierkorb legen.
- **Neben der Notiz** legen die schreibenden Befehle Stand und Stand-Notiz an; ein neuer Stand kann eine ältere Stand-Datei als Unterschied neu schreiben. `paths` nennt alle. Ein Trockenlauf nennt die Notiz und die Stand-Dateien, die neu geschrieben würden; die Namen neuer Dateien sind zufällig und erst danach bekannt.
- **Eine im Bearbeitungsmodus offene Notiz** wird in ihrem Editor geändert, wie bei den Befehlen der App; der Befehl meldet Erfolg erst, wenn die Änderung auf der Platte steht.
- **Schreibende Befehle sind ohne Autorname abgelehnt.** `hold-incoming` ist außerdem abgelehnt, solange es den Stände-Ordner noch nicht gibt und die App noch nicht gefragt hat, ob er aus der Suche ausgenommen werden soll: den ersten Stand in der App speichern.
- **Wo die App nur warnt oder nicht entscheiden kann, lehnt der Befehl ab** und schreibt nichts: unmarkierte Änderungen bei `send-back` (außer mit `unmarked=send`), bei `take-over` mehrere Notizen mit derselben Dokument-Kennung, eine ältere oder unveränderte Datei oder beidseitige Änderungen, die sich nicht zusammenführen lassen.

Die offenen Änderungen einer Notiz lesen:

```text
$ obsidian vault=<vault> diachronic:changes path=Reviewed.md
Reviewed.md: 1 open change, 1 comment thread (round 1).
1. insertion [foreign:4] by Unknown: "The door is open today." -> "The red door is open today."
2. comment [foreign:32] Bo Example: really?
```

Einen Stand mit dem jetzigen Text vergleichen (die Kennungen kommen aus `diachronic:stands`):

```text
$ obsidian vault=<vault> diachronic:diff path=Letter.md stand=r1-incoming-aaaa1111
Letter.md: from "Round 1 – incoming" to the current text: 2 insertions, 2 deletions.
del: would like
ins: want
del: by Friday
ins: soon
```

Ein Trockenlauf des Markierens, dann der Lauf selbst (Antworten auf die Ergebnisfelder gekürzt):

```text
$ obsidian vault=<vault> diachronic:mark-changes path=Letter.md dry-run format=json
{"ok":true,"effect":"none","dry_run":true,"planned":{"effect":"changed","paths":["Letter.md","Diachronic/seedletter/r1-manual-bbbb2222.md"]},"data":{"new_suggestions":2, …}, …}

$ obsidian vault=<vault> diachronic:mark-changes path=Letter.md format=json
{"ok":true,"effect":"changed","paths":["Letter.md","Diachronic/seedletter/r1-marked-….md","Diachronic/seedletter/r1-manual-bbbb2222.md","Stand notes/r1-marked-….md"], …}
```

Eine Ablehnung, ohne dass etwas geschrieben wird:

```text
$ obsidian vault=<vault> diachronic:hold-incoming path=Late.md format=json
{"contract":1,"ok":false,"command":"diachronic:hold-incoming","error":{"code":"refused","message":"this would create the stand folder for the first time, and the app then asks a question","hint":"Hold the first note as incoming in the app; after that the command line can."}}
```

## Koda

Ist [Koda](https://github.com/johannes-kaindl/koda-agent) installiert, bietet Diachronic ihm drei Werkzeuge an: eine Überarbeitung einer geführten Notiz vorschlagen (sie kommt als Vorschläge von „Koda“ an), eine Stelle kommentieren und die Rückmeldung lesen (offene, angenommene und abgelehnte Vorschläge, Kommentarfäden). Koda schreibt nie von selbst in den Text: jedes Schreiben zeigt eine Vorschau und wartet auf deine Bestätigung, vorher wird ein Stand gesichert. Ein in der laufenden Runde abgelehnter Vorschlag wird nicht erneut eingefügt. Modelltext mit Bildern, Links, Adressen oder HTML wird abgelehnt, ebenso Befehle und Abfragen für andere Plugins (etwa Vorlagen-Tags oder Inline-Abfragen); was davon schon in deiner Notiz steht, darf bleiben.

## Konfiguration

**Einstellungen → Community-Plugins → Diachronic:** dein Name, die Prüfansicht, das Modell für die KI-Korrektur, der Ordner der Stände (Standard `Diachronic`), der Ordner der Stand-Notizen (Standard: der Ordner `Stand notes` daneben, mit Absicht außerhalb, weil eine Base Dateien unter Ausgeschlossene Dateien nicht zeigt), Ausblenden des Ordners der Stände im Datei-Explorer (an) und Farbe je Autor (aus). Einzelheiten in der [Referenz](https://github.com/johannes-kaindl/diachronic/blob/main/docs/reference/settings.md).

## Funktionsweise

Ein Vorschlag ist eine CriticMarkup-Marke im Text (`{++neu++}`, `{--alt--}`, `{~~alt~>neu~~}`). Wer sie wann geschrieben hat, steht in einem verborgenen Block am Ende der Notiz, damit die Marken sauber bleiben. Die Stände liegen in einem Ordner deiner Wahl und werden über die Dokument-Kennung in den Eigenschaften gefunden, folgen also einer umbenannten Notiz. Mehr in [Warum CriticMarkup](https://github.com/johannes-kaindl/diachronic/blob/main/docs/explanation/why-criticmarkup.md) und [Stände und Dateiformat](https://github.com/johannes-kaindl/diachronic/blob/main/docs/explanation/stands.md).

## Bekannte Grenzen

- Stände sind Markdown-Dateien, Obsidian führt sie deshalb in Suche, Graph und Schnellwechsler, bis du den Ordner unter „Ausgeschlossene Dateien“ einträgst (Diachronic fragt einmal und öffnet die Einstellung). Die Stand-Notizen liegen in einem eigenen Ordner, ab Werk daneben, und bleiben dort sichtbar; trag auch ihn ein, wenn sie aus Suche und Graph verschwinden sollen. Plugins, die deine Notizen indexieren, etwa die semantische Suche, brauchen den Ordner in ihrer eigenen Ausschlussliste.
- Am Mac öffnet *Zurückschicken* die exportierte Datei mit der Standard-App statt mit einem Teilen-Menü.
- Die Leseansicht zeichnet die Marken wie der Editor, aber ohne Farben je Autor. Eine Marke, die über mehr als einen Absatz, Listenpunkt oder eine Tabellenzelle reicht, bleibt dort als Zeichen stehen.
- Eine zurückgekommene Datei mit neuen Marken der Absenderin neben nicht markierten Änderungen lässt sich nicht automatisch vergleichen.

## Dokumentation

[Dokumentations-Index](https://github.com/johannes-kaindl/diachronic/blob/main/docs/README.md): Erste Schritte, Anleitungen, Referenz und Hintergrund (auf Englisch).

## Lizenz

Code unter [AGPL-3.0-or-later](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSE), Dokumentation unter [CC BY-SA 4.0](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSE-DOCS). Eine kommerzielle Lizenz gibt es auf Anfrage, siehe [LICENSING.md](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSING.md).
