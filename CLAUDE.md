# Lampwick

A lightweight local EPUB reader for macOS: Tauri 2, React + TypeScript in `app/src`, Rust in `app/src-tauri/src`.

## Rules

- No comments in source code. Do not add code comments of any kind (line, block, JSX, doc comments) to TypeScript, CSS, Rust or SQL. Tool directives that change behaviour (`/// <reference>`, `eslint-disable-*`) are the only exception.
- Keep the app light on the hardware: near-zero idle CPU and wakeups, idle memory under 200 MB, no timers or polling while idle.
