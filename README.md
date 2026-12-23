# cartographer-marginalia

Plugin per [Cartographer](https://github.com/BeppeTemp/cartographer): collega la KB alle revisioni su [Artifact Server](https://github.com/plannotator/artifact-server). I *marginalia* sono le note a margine di una mappa.

**Stato: 0.1.0**, provata su un Artifact Server locale e una KB temporanea. Non ancora installata.

| Skill | Cosa fa |
|---|---|
| `review-to-kb` | Trasforma i commenti di una revisione in una Decision, o nella modifica della pagina che possiede l'argomento |
| `kb-to-review` | Pubblica pagine della KB come HTML da commentare e trasforma i commenti in correzioni proposte |

Il plugin non dichiara permessi e non ha hook, script Starlark o tool propri: lavora l'agente, con i due server MCP. Niente viene pubblicato o scritto nella KB prima del consenso dell'utente.

## Requisiti

- Cartographer 0.33.0 o successivo, con il client collegato.
- Artifact Server 0.2.0 o successivo, collegato allo stesso agente (`artifactserver connect claude`).
- Node.js 20 o successivo, solo per `kb-to-review`.

Su Windows `tar` non estrae tutto il pacchetto di Artifact Server 0.2.0, perché alcuni file superano il limite di hard link di NTFS: serve uno strumento che scriva copie.

## Installazione

Il manifest è in `plugin/`, quindi si installa dalla cartella di un clone:

```powershell
cartographer plugin install ./plugin
```

```powershell
cartographer plugin show marginalia --files
```

```powershell
cartographer plugin approve marginalia
```

```powershell
cartographer sync
```

## Documentazione

- [Specifica](docs/spec.md): requisiti, vincoli verificati, cosa resta da provare.
- [AGENTS.md](AGENTS.md): regole e comandi per gli agenti (`CLAUDE.md` lo importa).

## Licenza

[MIT](LICENSE).
