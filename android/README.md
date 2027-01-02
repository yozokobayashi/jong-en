# 雀縁 Android アプリ

設計と決めたことは [`docs/DESIGN.md`](docs/DESIGN.md)。ゲーム本体は一つ上の `index.html` で、ビルド時に写して同梱する（ここに複製を置かない）。

```sh
node tools/rules-test.js                                  # 役・点数・フリテン・終局の決まった例と、CPU 4 人の対局の検算
node tools/ui-test.js                                     # 牌の動き・ヒント・鳴きなしなど画面だけの確認（Chromium。サーバーは要らない）
node tools/fix-test.js                                    # 総点検で直したものの確認（河・中断・LAN の問いと代打など）
export LC_ALL=C.UTF-8
./gradlew --no-daemon :core:test :app:assembleDebug     # 試験とビルド（:app は Android SDK があるときだけ）
./gradlew --no-daemon :core:testClasses :core:writeTestClasspath && node tools/e2e.js   # 本物の画面で LAN 対戦まで通す
sh tools/build-apk.sh <フォルダ>                          # 渡す APK。署名の指紋も確かめる
```
