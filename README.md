# Text Diff Tool

2つのテキストを入力し差分を表示するWebアプリ。
文字ごと、単語ごと、行ごとの差分表示が可能。
差分ごとに承認・却下を選び、変更後のテキストに反映できる。
削除部分の取り消し線は表示を切り替えられる。
試す: https://v76nl.github.io/text-diff-tool/

## setup

```bash
pnpm install
pnpm dev
pnpm build
```

## ファイル構造

```text
.
├── src/
│   ├── main.ts
│   └── style.css
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── README.md
```
