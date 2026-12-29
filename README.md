# keiyoushi-hoshi-extensions

Converted [Keiyoushi](https://github.com/keiyoushi/extensions) extension index (`index.pb`) restructured into the [Hoshi](https://github.com/Abenezer-Fekadu/hoshi-extensions) repository format (`extensions/index.json`) for learning purposes.

## Important: metadata stubs vs. working scrapers

Keiyoushi extensions are **compiled Android APKs/JARs** written in Kotlin/JVM. The `index.pb` file only contains metadata (name, package ID, version, languages, content warning, home/mirror URLs, and download links) — it does **not** contain JavaScript scraping code.

Because of that:
- All **1,838** extensions from Keiyoushi `index.pb` are converted into schema-valid Hoshi manifests, source folders, built JS scripts, and `extensions/index.json` entries with verified SHA-256 digests.
- **2** extensions are implemented:
  - `all_mangadex` — JSON REST API scraper ported from Keiyoushi's `MangaDex.kt` (`api.mangadex.org`, `uploads.mangadex.org`, `*.mangadex.network`), supporting multi-language selection via `settings.language`.
  - `en_mangahere` — HTML scraper embedded from [`Abenezer-Fekadu/hoshi-extensions`](https://github.com/Abenezer-Fekadu/hoshi-extensions) (with its required CDN hosts merged into `manifest.hosts`).
- **1,836** extensions are runnable **metadata stubs**: they register `browse`, `search`, `details`, and `pages` with `registerSource(...)` and throw a clear message explaining where to implement the site scraper (`extensions/sources/<id>/main.js` or `site.json`).

## Repository structure

```text
.
├── .gitignore
├── README.md
├── tools/
│   ├── convert_keiyoushi.py   # Pure-Python index.pb -> Hoshi repo generator
│   └── validate_index.py      # Schema, parity, and SHA-256 validator
└── extensions/
    ├── hoshi.d.ts             # Hoshi JS runtime type definitions
    ├── repository.json        # Repository display name
    ├── index.json             # Generated Hoshi index (1,838 entries)
    ├── schema/
    │   └── manifest.schema.json
    ├── built/
    │   └── <id>.js            # Built JS scripts referenced by index.json
    └── sources/
        └── <id>/
            ├── manifest.json  # Source manifest (includes $schema)
            └── main.js        # Source script
```

## Field mapping (`index.pb` → Hoshi `manifest`)

Keiyoushi `index.pb` is a gzip-compressed protobuf containing repository metadata (fields `1`–`5`) and the extension list (field `101`). Each extension maps as follows:

| Keiyoushi (`index.pb`) | Hoshi (`manifest`) | Notes |
| --- | --- | --- |
| `packageName` (`eu.kanade.tachiyomi.extension.<lang>.<slug>`) | `id` | Normalized to `<lang>_<slug>` matching `^[a-z][a-z0-9_]*$` (collision-safe) |
| `name` | `name` | Copied directly |
| `versionCode` | `version` | Positive integer (`106000`–`106112`) |
| — | `apiVersion` | Constant `1` |
| Package lang + `sources[].language` | `language`, optional `languages` | Lowercased to match `^[a-z]{2,3}(-[a-z0-9]+)?$`; `"other"` mapped to `"all"` / omitted from `languages` |
| — | `types` | `["manga"]` |
| `sources[].homeUrl`, `sources[].mirrorUrls` | `hosts` | Deduplicated bare hostnames |
| `contentWarning` (`3` = `CONTENT_WARNING_NSFW`) | `adult` | Set to `true` for NSFW entries (`508` extensions) |
| `name` (first alphanumeric char) | `icon` | Fallback single-character icon |
| — | `minRequestIntervalMs` | `500` |
| `packageName`, `versionName`, primary `homeUrl` | `description` | Documents original Keiyoushi metadata and stub/implementation status |

Each entry in `extensions/index.json` has the exact Hoshi shape:

```json
{
  "manifest": { "...": "..." },
  "script": "built/<id>.js",
  "sha256": "<hex sha256 of extensions/built/<id>.js>"
}
```

## Regenerating & validating

Requires only Python 3 (zero third-party packages):

```bash
# Re-download Keiyoushi index.pb and regenerate everything
python3 tools/convert_keiyoushi.py --clean

# Or convert a local index.pb and plug in a working JS implementation
python3 tools/convert_keiyoushi.py \
  --input /path/to/index.pb \
  --impl en_mangahere=/path/to/mangahere.js \
  --clean

# Validate every manifest, source/built parity, and all SHA-256 hashes
python3 tools/validate_index.py
```

## Using in Hoshi

1. Push this repository to a **public** GitHub repository (branch `main`).
2. In Hoshi, go to **Extensions → Add repository**.
3. Enter:
   ```text
   https://raw.githubusercontent.com/<your-username>/<your-repo>/main/extensions/index.json
   ```
4. `en_mangahere` works out of the box; any other entry can be replaced by writing its scraper in `extensions/sources/<id>/main.js` (or `site.json`) and re-running the generator/validator (or Hoshi's `dart run extension_cli:build_index`).
