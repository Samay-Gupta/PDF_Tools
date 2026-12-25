# PDF Lock

A web app for iPad that adds a password to a PDF, or removes one you know. After the first load it works with no internet connection. PDFs and passwords never leave the device.

## Put it online (once)

iPadOS only lets a web app work offline if it was first loaded over HTTPS. GitHub Pages does this for free.

1. Create an empty public repository on GitHub.
2. Push this folder to its `main` branch.
3. In the repository, open **Settings → Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.
4. After a minute or so the app is at `https://<user>.github.io/<repo>/`.

## Install on the iPad

1. Open that address in **Safari**.
2. Tap **Share → Add to Home Screen**.
3. Open the app from its new icon **while still online**, and wait for **✓ Ready offline**.

## Use

Choose a PDF. The app checks it and offers what applies:

| PDF | Offer |
|---|---|
| Not protected | Add a password (AES-256) |
| Locked | Remove the password, once you enter it |
| Opens freely but limits editing, printing or copying | Remove the restrictions |

Then tap **Save or share → Save to Files**. The result is always a new file.

## Limits

- It can't recover or guess an unknown password. That includes one you set here and forget.
- New passwords can't contain emoji, because Files and Preview wouldn't open the PDF.
- Changing a digitally signed PDF invalidates the signature.
- Very large PDFs can exceed the memory iPadOS gives a web app.
- iPadOS may clear the app's files if storage runs very low. Opening the app online restores them.

## Change the app

No build step. Edit the files, then:

```sh
npm run stamp   # updates the version in sw.js so devices notice the change
npm test        # needs Node 22+, nothing to install
```

Push to publish. An iPad downloads the update the next time the app opens online, and uses it after the app has been closed and reopened.

To preview locally, run `python3 -m http.server` and open `http://localhost:8000`.

PDF work is done by [qpdf](https://qpdf.org), compiled to WebAssembly by `tools/build-qpdf.sh`; see `vendor/qpdf/` for licences.
