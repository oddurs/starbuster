# Project pull writes empty files for binary images

In OpenTeX CLI 1.4.0 at `95ba416`, `projects pull` returns success after
writing an empty file for each PNG. The affected command can also
truncate a local image and advance the project link revision.

## Reproduce without an account

Run the script with an absolute path to `bin/opentex.mjs` and local PNG
files with unique names. The script runs the CLI in a temporary folder
against in-memory replies. It makes no requests to a service.

```sh
node pull-smoke.mjs /path/to/bin/opentex.mjs /path/to/figures/*.png
```

The mock uses the REST response shape from `server/handler.mjs` at
lines 6807–6823 and 15785–15790. For a binary image, the text field
`content` is empty. The data field `binaryDataUrl` contains the encoded
image. The original pull command forwards only the text field to the
safe file writer.

| Offline run on seven paper figures | CLI result | Bytes written | SHA-256 matches |
| --- | --- | ---: | ---: |
| Original | Success | 0 | 0/7 |
| Patched | Success | 1,064,726 | 7/7 |

The script exits nonzero on byte differences. `before.json` and
`after.json` contain the recorded input and output checksums. The
script accepts other PNGs. The observed byte count applies only to
the seven recorded files. The unit tests in the patch include a
self-contained one-pixel fixture.

## Fix and limits

Decode raster data URLs to a buffer and check the declared byte counts
before opening the destination. Keep the existing path and symlink
checks. Reject malformed binary replies without truncating the affected
file or updating the project link. Preserve valid empty text files.

This check covers pull only. A later error can still leave earlier files
written. The transfer test checks byte equality. It does not validate
image structure, push support or live cloud state.
