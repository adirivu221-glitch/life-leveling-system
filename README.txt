LIFE LEVELING SYSTEM v3
========================
起動:
1. ZIPを展開
2. フォルダ内の index.html をChromeで開く
3. iPhoneで使う場合は、PCからHTTPS対応の静的ホスティングへ配置してSafariで開き「ホーム画面に追加」してください。
   ローカルファイルをiPhoneへ送るだけではPWA機能は完全には使えません。

収録:
- index.html / style.css / script.js
- manifest.webmanifest / sw.js
- assets: 森、主人公、歩行シート、宝箱シート

注意:
- 画像は現在の仮素材です。宝箱・主人公のスプライトシートは切り出し前提の素材案で、正確な透過やフレーム切り出しは今後調整します。
- データはブラウザのlocalStorageに保存されます。定期的に「レコード > バックアップ保存」を使ってください。
- この版はローカル動作の初期統合版です。AI連携、OSのスクリーンタイム自動取得、プッシュ通知、完全なランク条件システムなどは未実装です。


V4 home-scene update:
- Replaced the original top-down forest image with a side-view forest campsite scene.
- Added a three-quarter hero sprite, a fixed slightly-open treasure chest, and subtle campfire glow/flicker effects.
- The home scene lighting now follows the device's local time (dawn/day/dusk/night).
- Existing quest, status, achievement, record, exploration, and backup features are retained.


Version 6 updates:
- The campsite background changes automatically with the device local clock (Japan time when the device is set to Japan): dawn 05:00-07:59, day 08:00-15:59, dusk 16:00-18:59, night 19:00-04:59.
- Separate dawn, day, dusk, and night campsite backgrounds.
- The seated transparent hero is shown at night; the standing three-quarter hero is shown during the day periods.
- Existing quests, records, status, and local save data remain in the app.


Version 7 updates:
- Added Calendar tab to the bottom navigation (6 tabs: Home, Quests, Calendar, Status, Achievements, Records).
- Implemented monthly calendar view with JST timezone handling, category markers, quest completion stars, and workout icons.
- Added event management (add, edit, delete, duplicate title prevention, time overlap warning, completion/non-completion tracking).
- Implemented EXP Multiplier system based on non-quest calendar events (1.00x to 1.75x) with user approval and next-day 02:00 JST deadline.
- Added Monthly Adventure Review ("今月の冒険記録") with month-over-month comparison and future AI comment hooks.
- Preserved localStorage compatibility and included calendar data in backup export/import.


Version 8 (Final Release) updates:
- Implemented 10-level cap gating (Lv.10, Lv.20, ...): reaching a cap requires clearing a Main Quest to unlock the next 10 levels.
- Permanently removed 3 default quests ("プログラミングに触れる", "英単語を15分学習する", "自分のメイン目標を進める") and ensured they do not regenerate while keeping past history intact.
- Added Today's Schedule Summary Notification (customizable JST time, ON/OFF toggle, sorted by start time, silent system notification) and Per-Event Advance Notifications (customizable lead time in minutes, ON/OFF per event, duplicate prevention, auto-update/delete on event edits).
- Unified 16-bit pixel-art RPG visual styling (Plan B: crisp pixel frames, bevel borders, DotGothic16 headings, pixel medals, cohesive dark-forest palette) across all 6 screens.

- Updated level cap calculation to 100 * (cleared main quests / total main quests) up to Lv.100.
