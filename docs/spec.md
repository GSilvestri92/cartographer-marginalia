# Specifica

## Scopo

Artifact Server gestisce la revisione, Cartographer la memoria. Senza un ponte, i motivi emersi nei commenti restano nella revisione. Marginalia li porta nella KB, e porta le pagine della KB in revisione.

## Requisiti

1. `review-to-kb` legge tutti i thread, anche quelli inviati a un agente, e li divide in decisioni, vincoli, questioni aperte e ritocchi. Solo i primi due vanno nella KB.
2. Un thread risolto non equivale a una proposta accettata: l'esito si prende dal testo.
3. Ogni Decision riporta ID dell'artifact e della versione, così la stessa revisione non viene registrata due volte.
4. `kb-to-review` pubblica il testo della KB senza farlo riscrivere all'agente.
5. Ogni commento torna alla sua pagina tramite il percorso del file.
6. Pubblicazioni, scritture e risposte ai commenti avvengono solo dopo il consenso dell'utente.
7. `marginalia-setup` installa solo la versione fissata, verifica il checksum prima di estrarre e agisce solo dopo il consenso.

## Vincoli verificati

Con Artifact Server 0.2.0 e Cartographer 0.33.0, il 2026-12-23:

- Un link verso un altro file, seguito nella finestra di revisione, lascia la pagina vuota. Per questo le pagine non si collegano tra loro.
- `&path=<file>` nell'URL di revisione apre direttamente un file.
- `anchor.originalText` contiene il testo mostrato, senza Markdown. Un commento senza selezione ha `anchor: null`, uno sull'intera versione ha anche `path: null`.
- Un thread risolto rifiuta le risposte (`COMMENT_RESOLVED`).
- `artifactserver connect claude` fallisce con Claude Code 2.1.355, di cui non riconosce il messaggio «No MCP server named». `setup.mjs` usa `claude mcp add`.
- Nell'app desktop `claude` non è nel PATH: la sessione lo indica in `CLAUDE_CODE_EXECPATH`.
- `tar` su Windows non estrae tutto il pacchetto, che supera il limite di hard link di NTFS. `setup.mjs` scrive copie.
- Il server locale cambia porta a ogni avvio: i link locali valgono fino al riavvio.
- `artifactserver publish` cerca per default la cartella dati nella directory corrente, non nella home.
- Gli script dei plugin non raggiungono `localhost` né indirizzi IP con `permissions.net`, e una pagina di plugin nell'Atlas può chiamare solo tool in lettura. Per questo il plugin contiene solo skill.

## Da provare

- Le skill usate in autonomia da un agente, compreso un commento ostile.
- `marginalia-setup` su macOS e Linux, e con Codex, Cursor e VS Code.
- L'aggiornamento da una versione di Artifact Server alla successiva.
- Un server di team, con accessi e più revisori.
