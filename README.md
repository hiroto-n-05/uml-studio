# UML Studio

Java のオブジェクト指向プログラミング演習のレポート用に、**クラス図をかんたん・きれいに描く**ための Web アプリです。PC とスマホの両方で動き、オフラインでも使えます（PWA）。

- 公開先：<https://hiroto-n-05.github.io/uml-studio/>
- 要件定義書：[docs/requirements.md](docs/requirements.md)
- Google Drive 連携の設定：[docs/setup-google-drive.md](docs/setup-google-drive.md)

## できること
- クラス・抽象クラス・インターフェース・標準ライブラリのクラス（名前だけの箱）をフォームで入力して作図
- 汎化・実現・依存・関連・集約・コンポジションの矢印を、**直角の線で自動接続**（ドラッグで微調整可）
- 背景透明・高解像度の **PNG 出力**、クリップボードへのコピー（Word に貼り付け）
- ファイル（`○○.uml.json`）または **Google Drive** への保存。Drive に保存した図は自動で同期
- 元に戻す／やり直す、グリッド吸着、整列ガイド、複数選択、複製、ブラウザ内への自動保存

## 開発
```bash
npm install
npm run dev      # http://localhost:5173/uml-studio/
npm test         # 単体テスト
npm run build    # dist/ に出力
```

`main` ブランチに push すると、GitHub Actions で GitHub Pages に公開されます（`.github/workflows/deploy.yml`）。
