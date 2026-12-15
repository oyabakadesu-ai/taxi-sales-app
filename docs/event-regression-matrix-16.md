# イベント情報 16項目 回帰テスト対応表

対象: PR #66 / 全9会場の公式イベント取得
方針: 会場の誤登録防止を優先。未確認は合格扱いにしない。

| No. | 回帰観点 | 対応テスト | 検証方法 | 状態 |
|---:|---|---|---|---|
| 1 | 9会場の登録名・公式URLが一致する | `validate_event_venue_scope.py`, `validate_event_live_sources.py` | 登録配列と許可リストの完全一致 | 自動検証 |
| 2 | 会場別パーサーを使い、ページ全文の汎用抽出へ戻らない | `validate_event_venue_scope.py` | 9会場のcaseと汎用fallback不在を確認 | 自動検証 |
| 3 | 会場別の名称別名・キャッシュ正規化 | `validate_priority_venue_aliases.py` | 別名・重複・正規化の回帰 | 自動検証 |
| 4 | 会場根拠と別会場の明示を照合する | `validate_event_venue_scope.py` | Aichi Sky Expo/Port Messe/Zepp/センチュリーの混同拒否 | 自動検証 |
| 5 | Port Messeの外部ページは会場名の明示がある場合だけ候補にする | `validate_event_venue_scope.py` | 他会場・テレビ告知は拒否、ポートメッセ明記は許可 | 自動検証 |
| 6 | 詳細リンクが最小の日付付きカード内に存在する | `validate_event_venue_scope.py` | Javaのカード包含・最小カード選択契約 | ソース契約検証 |
| 7 | 隣接カードの日付・イベント情報を借りない | `validate_event_venue_scope.py` | リンクより前に終わるカードを除外する契約 | ソース契約検証 |
| 8 | クロコくんホールは同じ日付付きテーブル行だけを使う | `validate_event_venue_scope.py` | 行内リンク包含と行の日付根拠を確認 | 自動検証 |
| 9 | 外部詳細ページのイベント名が一致する | `validate_event_venue_scope.py` | 別イベント名の詳細ページを拒否するNode実行fixture | 自動検証 |
| 10 | 外部詳細ページの日付が一致する | `validate_event_venue_scope.py` | 同名イベントでも別日なら拒否、同名・同日を選択 | 自動検証 |
| 11 | ニュース・アクセス等の汎用リンクを詳細候補にしない | `validate_event_venue_scope.py` | navigation hrefのNode実行fixtureとJava候補判定契約 | 自動検証 |
| 12 | 複数日開催を各日へ展開し、日付根拠を保持する | `validate_event_venue_scope.py` | 4種類の日付範囲fixtureで全日展開 | 自動検証 |
| 13 | 詳細候補を根拠スコア順に並べてから取得上限を適用する | `validate_event_venue_scope.py` | Javaの優先順位ソートと上限位置を確認 | ソース契約検証 |
| 14 | リンク走査上限・候補数・取得数・取得失敗数を分離する | `validate_event_venue_scope.py`, `validate_event_diagnostics.js` | 走査300件、候補/取得/失敗の診断契約 | 自動検証 |
| 15 | 開場・開演・終演/終了を区別し、未掲載時刻を推測しない | `validate_event_time_extraction.py`, `validate_event_venue_scope.py` | OPEN/START/END、ダッシュ未掲載、日付違いのfixture | 自動検証 |
| 16 | センチュリーホールを会議場全体と混同せず、会場の休場状態を扱う | `validate_event_venue_scope.py`, `validate_event_live_sources.py` | センチュリーホール明記条件と公式休場表示の確認 | 自動検証（ライブ応答は別判定） |

## ライブ取得の判定範囲

`validate_event_live_sources.py` は公式URLのHTTP応答、HTML形式、登録ホスト、ページ署名、日付表示の有無を確認する診断テスト。イベント一覧全件の正誤や時刻一致を証明するテストではない。アクセス制限・取得失敗は `UNVERIFIED` とし、イベント0件や取得成功とは扱わない。

## 未確認として残す項目

- Port Messe Nagoya、Aichi Sky Expo、COMTEC PORTBASEはCI実行環境から公式ページのアクセス制限を受けた。公式サイトの全件ライブ照合は未確認。
- 実際の9会場すべてのイベント一覧について、公式詳細ページとの全件突合・出演者全件・時刻全件の一致検査は未実施。
- Android実機での取得・表示・キャッシュ復元確認は未実施。
- PR #66はDraft・未マージ。APK作成・Release公開は行わない。
