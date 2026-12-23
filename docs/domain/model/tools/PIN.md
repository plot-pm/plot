# Pinned tools for the model

The jar is not in git (`../.gitignore`). Fetch it with the command below and compare the checksum; `check.sh`
refuses to run on a jar with another checksum.

| Tool | Version | From | SHA-256 | Size |
|---|---|---|---|---|
| `tla2tools.jar` ([TLA+ tools](https://github.com/tlaplus/tlaplus): SANY, TLC) | v1.7.4 | `https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar` | `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88` | 2 274 532 bytes |

The checksum is that of the file as downloaded on 2026-12-19. GitHub publishes no digest for this release asset, so
the pin is trust on first use. Java: 11 or newer; the stored runs used Temurin 21.0.13.

```bash
curl -fsSL -o docs/domain/model/tools/tla2tools.jar https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar
shasum -a 256 docs/domain/model/tools/tla2tools.jar
```
