# Specifica

## Scopo

Artifact Server gestisce la revisione, Cartographer la memoria. Senza un ponte, i motivi emersi nei commenti restano nella revisione, e chi legge la KB non sa quali artefatti esistono. Marginalia porta le decisioni nella KB, le pagine in revisione, e collega ogni artefatto interattivo alle pagine da cui nasce.

## Requisiti

1. `review-to-kb` legge tutti i thread, anche quelli inviati a un agente, e li divide in decisioni, vincoli, questioni aperte e ritocchi. Solo i primi due vanno nella KB.
2. Un thread risolto non equivale a una proposta accettata: l'esito si prende dal testo.
3. Ogni Decision riporta ID dell'artifact e della versione, così la stessa revisione non viene registrata due volte.
4. `kb-to-review` pubblica il testo della KB senza farlo riscrivere all'agente.
5. Ogni commento torna alla sua pagina tramite il percorso del file.
6. Pubblicazioni, scritture e risposte ai commenti avvengono solo dopo il consenso dell'utente.
7. `marginalia-setup` installa solo la versione fissata, verifica il checksum prima di estrarre e agisce solo dopo il consenso.
8. `kb-to-artifact` pubblica una pagina interattiva in un solo file. L'HTML interattivo non entra nella KB: l'artefatto vi ha una pagina propria, di tipo `Artifact`, con anteprima, link, ID di artifact e versione. La pagina è collegata a quelle di origine, che non vengono modificate.
9. L'origine (`origin.json`, o `artifacts/<nome>.json` su una pagina esistente: ID e `content_hash` delle pagine, artifact, versione) è un allegato della pagina, scritto da uno script e non dall'agente.
   Se la mappa non ammette il tipo `Artifact`, decide l'utente: la skill non cambia il contratto.
10. `kb-to-review` incorpora le immagini allegate alla pagina stessa. Le altre restano testo, e quelle mancanti vengono segnalate.

## Vincoli verificati

Con Artifact Server 0.2.0 e Cartographer 0.33.0 e 0.33.1, il 2026-12-23:

- Un link verso un altro file, seguito nella finestra di revisione, lascia la pagina vuota. Per questo le pagine non si collegano tra loro.
- `&path=<file>` nell'URL di revisione apre direttamente un file.
- `anchor.originalText` contiene il testo mostrato, senza Markdown. Un commento senza selezione ha `anchor: null`, uno sull'intera versione ha anche `path: null`.
- Un thread risolto rifiuta le risposte (`COMMENT_RESOLVED`).
- `artifactserver connect claude` fallisce con Claude Code 2.1.355, di cui non riconosce il messaggio «No MCP server named». `setup.mjs` usa `claude mcp add`.
- Nell'app desktop `claude` non è nel PATH: la sessione lo indica in `CLAUDE_CODE_EXECPATH`.
- `tar` su Windows non estrae tutto il pacchetto, che supera il limite di hard link di NTFS. `setup.mjs` scrive copie.
- Il server locale avviato da Artifact Server cambia porta a ogni avvio. Il suo ponte però riusa un server già attivo, quindi `setup.mjs bridge` lo avvia prima sulla porta 43117, con lo stesso file di lock e l'opzione nascosta `--managed`: da ricontrollare a ogni cambio di `RELEASE`. Se la porta è occupata si torna a una casuale (`stableLinks: false`).
- Solo Claude Code usa il lanciatore: Codex, Cursor e VS Code sono collegati da `artifactserver connect`, quindi se partono per primi la porta è casuale.
- `links.artifact` risponde `CONTENT_NOT_PUBLIC` in un browser senza sessione. `links.review` senza `version` funziona e apre sempre la versione corrente.
- `artifactserver publish` cerca per default la cartella dati nella directory corrente, non nella home.
- La finestra di revisione consente script e stili inline, ma solo richieste verso lo stesso artifact: niente CDN.
- I file separati di un artifact arrivano da un sottodominio `*.localhost`. Chrome li carica; il browser integrato dell'app desktop di Claude no. Per questo l'artifact è un solo file.
- Un singolo file pubblicato non si rilegge in modo semplice: `artifact_get` dà solo il manifest, e il link di `artifact_open` è usa e getta. Per questo l'origine sta nella KB.
- L'Atlas mostra solo immagini allegate alla pagina stessa, che deve avere una cartella propria (`concept_expand`).
- Cercare l'ID di un artifact trova anche la pagina che lo mostra: `review-to-kb` distingue questo caso da una revisione già registrata.
- `cartographer call --kb <kb>` rifiuta una KB non servita: gli script lo passano sempre.
- Su Windows il cambio di nome della cartella estratta può fallire con `EPERM` se un altro programma la sta leggendo. `setup.mjs` riprova per circa 16 secondi.
- Gli script dei plugin non raggiungono `localhost` né indirizzi IP con `permissions.net`, e una pagina di plugin nell'Atlas può chiamare solo tool in lettura. Per questo il plugin contiene solo skill.

## Da provare

- Le correzioni della 0.4.1 con un Artifact Server e una KB temporanea: `attach --replace`, `remove`, lock di avvio.
- Le skill usate in autonomia da un agente, compreso un commento ostile.
- `marginalia-setup` su macOS e Linux, e con Codex, Cursor e VS Code.
- L'aggiornamento da una versione di Artifact Server alla successiva.
- Un server di team, con accessi e più revisori.

## Prossimo passo

Segnalare gli artefatti non più allineati alle pagine di origine, confrontando i `content_hash` registrati in `origin.json`. Con la pagina propria le origini non cambiano quando si registra l'artefatto; se invece è mostrato su una pagina che è anche un'origine, il confronto va fatto sul contenuto (`concept_history`).
