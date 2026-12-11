# Crispy Queen POS: AI features added

## 1. Assistive Sales Insights (Admin Dashboard)
Files: `ai-insights.js` (loaded by `admin-dashboard.html`, panel mounts at `<section id="ai-insights">`)
- Auto-written daily brief and insight cards: today's pace vs. yesterday, week-over-week trend,
  best seller, rising/cooling items, slow movers, rush hour, strongest weekday, drink attach rate,
  popular combos, void rate, popular items marked out of stock.
- Tomorrow's forecast and suggested prep quantities (same-weekday average + 10% buffer).
- "Ask your sales assistant" box (English / Tagalog), e.g. "What sold best this week?",
  "Ilan ang nabenta na chicken ngayong linggo?", "What should I prepare for tomorrow?".
- Runs fully on the device from the orders already stored by cq.js. No API key, no data sent anywhere.
- `CQInsights.analyze()` and `CQInsights.answer()` are pure functions, so they can later be swapped for an LLM call on a backend.

## 2. Assistive Voice Ordering (Cashier > New Order)
Files: `voice-order.js` (loaded by `cashier_newOrder.html`)
- Press "Voice order" > Speak, say e.g. "dalawang chicken at isang burger steak, three water".
- Understands English and Tagalog numbers, menu nicknames (manok, tubig, bola-bola, hot dog...),
  "remove chicken", "clear order", "proceed to payment".
- Shows what was heard and the parsed items; the cashier can adjust quantities and must press
  "Add to order". Nothing is added automatically. Out-of-stock items are flagged.
- Uses the browser Web Speech API (Chrome / Edge / Safari; needs https or localhost, and internet,
  because the browser's speech service does the transcription). A typed fallback box works everywhere.

## 3. Shift Assistant (Cashier > Dashboard)
Files: `cashier-insights.js` (uses the same engine as the admin panel, `ai-insights.js`; both loaded by `cashier_dashboard.html`)
The cashier version of the admin AI panel, with cashier-focused content:
- Shift pace vs. yesterday, rush-hour heads-up (now / in X minutes / passed), next-2-hours outlook with likely favorites.
- Out-of-stock alerts with what to offer instead, items to recommend, items that have not sold yet today.
- Drink add-on goal, average-order tip, combo to offer, voids reminder.
- "Ask your shift assistant" box (English / Tagalog): "How am I doing today?", "Kailan ang susunod na rush?",
  "What should I recommend?", "Show my last 5 orders", plus sales questions via the shared engine.
- On-device only; refreshes every minute and when orders or the menu change.

Note: the voice panel button is labelled "Speak". The New Order page has no smart-assistant panel (removed by request); only voice ordering remains there.
