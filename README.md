# Lampwick

Lampwick is a calm, simple app for reading e-books on your Mac.

- It reads books in the **EPUB** format (files that end in `.epub`).
- Everything stays on your Mac. No account, no sign-up, no internet needed.
- It never changes or moves your book files.
- It is free and open source.

## What you need

- A Mac with an **Apple chip** (M1, M2, M3, M4 or newer).
  To check: click the Apple menu  in the top-left corner, then **About This Mac**. Look at the line that says **Chip**. If it says **Intel**, Lampwick will not work on this Mac.
- **macOS 14 (Sonoma)** or newer. You can see your version in the same **About This Mac** window.
- Some EPUB books in a folder on your Mac.

## Install Lampwick

1. Go to the [download page](https://github.com/abubakarwase/Lampwick/releases/latest).
2. Under **Assets**, click the file that ends in **.dmg** (for example **Lampwick_1.0.1_aarch64.dmg**). The file downloads to your **Downloads** folder.
3. Open your **Downloads** folder and double-click the **Lampwick** `.dmg` file you downloaded. A small window opens.
4. In that window, drag the **Lampwick** icon onto the **Applications** folder icon.
5. Close the window. In Finder's sidebar, click the eject button ⏏ next to **Lampwick** to put the installer away. You can now delete the `.dmg` file from Downloads.
6. Open your **Applications** folder and double-click **Lampwick**.

The first time you open it, your Mac will probably show a warning. This is normal: see [The Mac says it cannot open Lampwick](#the-mac-says-it-cannot-open-lampwick) below. You only have to do this once.

## Start reading

1. When Lampwick opens for the first time, click **Choose folder…**.
2. Pick the folder where your EPUB books are, and click **Open**.
3. Your books appear in the library. Click a cover to start reading.

To add more books later, copy `.epub` files into that folder in Finder. They show up in Lampwick on their own after a few seconds.

To use more than one folder, click **+ Add another folder** in the left sidebar.

## Helpful things to know

- **Your place is saved.** Close a book whenever you like. Lampwick opens it where you stopped.
- **Go back to your books:** click **‹ Library** in the top-left corner.
- **Change the text:** in a book, click the **Aa** button at the top right. You can change the font, the text size, the line spacing, and the colour theme (**Light**, **Sepia** or **Dark**).
- **Highlight a passage:** select some text with your mouse. A small menu appears. Click **Highlight**, or **Add note** to write a note with it.
- **Bookmark a page:** click the bookmark button at the top right.
- **Search:** press **⌘ Command + K** to search all your books, or click the magnifying glass in a book to search inside it.
- **Finished a book?** Click **Mark as finished** in the bar at the bottom of the page. To undo it, right-click the book's cover in the library and choose **Mark as unfinished**.
- **Turn chapters:** use the arrow keys on your keyboard, or the buttons at the bottom of the page.

## Troubleshooting

### The Mac says it cannot open Lampwick

Lampwick is free and is not registered with Apple, so the first time you open it your Mac shows a message like *"Apple could not verify Lampwick"* or *"Lampwick cannot be opened"*. To open it:

1. Click **Done** (or **OK**) to close the message.
2. Click the Apple menu  in the top-left corner, then **System Settings**.
3. In the left list, click **Privacy & Security**.
4. Scroll down. Next to the message about Lampwick, click **Open Anyway**.
5. Type your Mac password if it asks, then click **Open Anyway** again.

Lampwick now opens, and your Mac remembers your choice.

### The Mac says Lampwick "is damaged"

This message can appear when the file came from the internet. The app is not really damaged. To fix it:

1. Make sure Lampwick is in your **Applications** folder.
2. Open the **Terminal** app. (Press **⌘ Command + Space**, type `Terminal`, and press **Return**.)
3. Copy this line, paste it into Terminal, and press **Return**:

   ```sh
   xattr -dr com.apple.quarantine /Applications/Lampwick.app
   ```

4. Close Terminal and open Lampwick again.

### My books do not show up

- Check that the files end in **.epub**. Lampwick does not open PDF, MOBI or Kindle files.
- Check that the books are inside the folder you chose. You can see which folder Lampwick uses in the left sidebar, under **Source folder**. To open it, click **Show in Finder** at the top right of the library.
- Wait a few seconds after copying new books. Lampwick checks the folder on its own.
- If your Mac asks whether Lampwick may access a folder (for example **Desktop** or **Documents**), click **Allow**. If you clicked **Don't Allow** by mistake: open **System Settings → Privacy & Security → Files and Folders**, find **Lampwick**, and turn the folder on.

### A book will not open, or the text looks scrambled

Books bought from stores such as Kindle, Apple Books or Kobo are often locked (this is called DRM). Lampwick can only open books that are not locked. Books from places like [Project Gutenberg](https://www.gutenberg.org) or [Standard Ebooks](https://standardebooks.org) work well.

### A book shows as "Missing"

The book file was moved, renamed or deleted from your folder. Put it back in the folder and it will show up again.

### Lampwick is slow the first time

When you add a lot of books at once, Lampwick needs a moment to prepare them. This happens only once per book. After that, it opens quickly.

### Something else is wrong

Quit Lampwick (press **⌘ Command + Q**) and open it again. If the problem stays, [report it here](https://github.com/abubakarwase/Lampwick/issues). Please say what you did and what you saw.

## Update Lampwick

Download the newest version from the [download page](https://github.com/abubakarwase/Lampwick/releases/latest) and install it the same way. When your Mac asks, click **Replace**. Your books, reading progress and highlights are kept.

## Remove Lampwick

1. Quit Lampwick.
2. Open your **Applications** folder and drag **Lampwick** to the Trash.
3. Your book files are not touched.

To also delete Lampwick's saved progress and highlights: in Finder, click **Go → Go to Folder…** in the menu bar, paste `~/Library/Application Support/com.abubakarwase.lampwick`, press **Return**, and move that folder to the Trash.

## Privacy

Lampwick makes no network requests. It does not collect or send any data. Your books, notes and reading progress stay on your Mac, in `~/Library/Application Support/com.abubakarwase.lampwick/`.

## For developers

Lampwick is built with Tauri 2, React and Rust.

Requirements: macOS 14+, Rust 1.93+, Node.js and pnpm, and ImageMagick (only to regenerate the icon).

```sh
cd app
pnpm install
pnpm tauri dev      # run in development
pnpm tauri build    # release build
```

Release outputs:

- `app/src-tauri/target/release/bundle/macos/Lampwick.app`
- `app/src-tauri/target/release/bundle/dmg/Lampwick_<version>_aarch64.dmg`

Regenerate the app icon from `assets/lampwick-icon.svg`:

```sh
cd app
./scripts/make-icon.sh [path/to/icon.svg]
```

Performance check (quit Lampwick first):

```sh
bash app/scripts/perf.sh --auto   # cold start + library idle
bash app/scripts/perf.sh          # also chapter open + reader idle
```

Budgets: cold start under 500 ms, chapter open under 100 ms, idle CPU under 1%, idle memory (app + WebKit) under 200 MB.

## License

MIT. See [LICENSE](LICENSE). The bundled fonts (Inter, Literata, JetBrains Mono) are under the SIL Open Font License 1.1; see `app/src/assets/fonts/LICENSES.txt`.
